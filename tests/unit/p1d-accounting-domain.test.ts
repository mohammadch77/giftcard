import { describe, expect, it } from "vitest";
import { ACCOUNT_STRATEGIES, FULFILLMENT_COMPATIBILITY, METHOD_STRATEGY, STRATEGY_METHOD, resolveAccountStrategy } from "@/modules/catalog";
import { deliveryRevenueEntries, orderPrepaymentEntries, supplierCogsEntries, supplierPayableAccount, supplierPrepaidAccount } from "@/modules/ledger";

describe("B2-STOCK: game-account strategy rules", () => {
  it("maps every game-account fulfillment method bijectively to an explicit strategy", () => {
    expect(FULFILLMENT_COMPATIBILITY.GAME_ACCOUNT).toEqual(["AUTO_CODE", "MANUAL", "SUPPLIER_API"]);
    expect(ACCOUNT_STRATEGIES).toEqual(["PRELOADED_INVENTORY", "PER_ORDER_CREATION", "SUPPLIER_PROVISIONING"]);
    expect(METHOD_STRATEGY).toEqual({
      AUTO_CODE: "PRELOADED_INVENTORY",
      MANUAL: "PER_ORDER_CREATION",
      SUPPLIER_API: "SUPPLIER_PROVISIONING",
    });
    expect(STRATEGY_METHOD).toEqual({
      PRELOADED_INVENTORY: "AUTO_CODE",
      PER_ORDER_CREATION: "MANUAL",
      SUPPLIER_PROVISIONING: "SUPPLIER_API",
    });
  });

  it("derives or validates accountStrategy for GAME_ACCOUNT and rejects it on non-GAME_ACCOUNT products", () => {
    expect(resolveAccountStrategy("GAME_ACCOUNT", "AUTO_CODE", undefined)).toBe("PRELOADED_INVENTORY");
    expect(resolveAccountStrategy("GAME_ACCOUNT", "MANUAL", undefined)).toBe("PER_ORDER_CREATION");
    expect(resolveAccountStrategy("GAME_ACCOUNT", "SUPPLIER_API", undefined)).toBe("SUPPLIER_PROVISIONING");
    expect(resolveAccountStrategy("GAME_ACCOUNT", "AUTO_CODE", "PRELOADED_INVENTORY")).toBe("PRELOADED_INVENTORY");
    expect(resolveAccountStrategy("GAME_ACCOUNT", "MANUAL", "PER_ORDER_CREATION")).toBe("PER_ORDER_CREATION");
    expect(resolveAccountStrategy("GAME_ACCOUNT", "SUPPLIER_API", "SUPPLIER_PROVISIONING")).toBe("SUPPLIER_PROVISIONING");
    expect(() => resolveAccountStrategy("GAME_ACCOUNT", "AUTO_CODE", "PER_ORDER_CREATION")).toThrow(/requires fulfilment method/);
    expect(() => resolveAccountStrategy("GAME_ACCOUNT", "MANUAL", "SUPPLIER_PROVISIONING")).toThrow(/requires fulfilment method/);

    expect(resolveAccountStrategy("GIFT_CARD", "AUTO_CODE", undefined)).toBeNull();
    expect(resolveAccountStrategy("DIGITAL_SERVICE", "MANUAL", undefined)).toBeNull();
    expect(() => resolveAccountStrategy("GIFT_CARD", "AUTO_CODE", "PRELOADED_INVENTORY")).toThrow(/game-account variants only/);
  });
});

describe("P1-D (D10): Mode-B accounting posting builders", () => {
  it("books wallet, gateway, and late-suspense order payments to CUSTOMER_PREPAYMENTS (liability), never immediate SALES_REVENUE", () => {
    const wallet = orderPrepaymentEntries({ method: "WALLET", userId: "u-1", amount: 500_000, fromSuspense: false });
    expect(wallet).toEqual([
      { account: { code: "CUSTOMER_WALLET", ownerType: "user", ownerId: "u-1" }, side: "DEBIT", amount: 500_000 },
      { account: { code: "CUSTOMER_PREPAYMENTS" }, side: "CREDIT", amount: 500_000 },
    ]);

    const gateway = orderPrepaymentEntries({ method: "GATEWAY", userId: "u-1", gatewayKey: "zarinpal", amount: 750_000, fromSuspense: false });
    expect(gateway).toEqual([
      { account: { code: "GATEWAY_RECEIVABLE", ownerType: "gateway", ownerId: "zarinpal" }, side: "DEBIT", amount: 750_000 },
      { account: { code: "CUSTOMER_PREPAYMENTS" }, side: "CREDIT", amount: 750_000 },
    ]);

    const suspense = orderPrepaymentEntries({ method: "GATEWAY", userId: "u-1", gatewayKey: "zarinpal", amount: 750_000, fromSuspense: true });
    expect(suspense).toEqual([
      { account: { code: "SUSPENSE_UNRESOLVED_RECEIPTS" }, side: "DEBIT", amount: 750_000 },
      { account: { code: "CUSTOMER_PREPAYMENTS" }, side: "CREDIT", amount: 750_000 },
    ]);

    for (const entries of [wallet, gateway, suspense]) {
      expect(entries.some((e) => e.account.code === "SALES_REVENUE")).toBe(false);
    }
    expect(() => orderPrepaymentEntries({ method: "GATEWAY", userId: "u-1", amount: 1000, fromSuspense: false })).toThrow(/gatewayKey/);
    expect(() => orderPrepaymentEntries({ method: "WALLET", userId: "u-1", amount: 0, fromSuspense: false })).toThrow();
  });

  it("recognizes revenue on delivery: DR CUSTOMER_PREPAYMENTS / CR SALES_REVENUE", () => {
    expect(deliveryRevenueEntries({ amount: 500_000 })).toEqual([
      { account: { code: "CUSTOMER_PREPAYMENTS" }, side: "DEBIT", amount: 500_000 },
      { account: { code: "SALES_REVENUE" }, side: "CREDIT", amount: 500_000 },
    ]);
    expect(() => deliveryRevenueEntries({ amount: -100 })).toThrow();
  });

  it("records supplier COGS separately for PREPAID and PAYABLE supplier settlement models", () => {
    expect(supplierPrepaidAccount("sup-1")).toEqual({ code: "SUPPLIER_PREPAID", ownerType: "supplier", ownerId: "sup-1" });
    expect(supplierPayableAccount("sup-1")).toEqual({ code: "SUPPLIER_PAYABLE", ownerType: "supplier", ownerId: "sup-1" });

    expect(supplierCogsEntries({ supplierId: "sup-1", amount: 400_000, settlementModel: "PREPAID" })).toEqual([
      { account: { code: "COGS" }, side: "DEBIT", amount: 400_000 },
      { account: { code: "SUPPLIER_PREPAID", ownerType: "supplier", ownerId: "sup-1" }, side: "CREDIT", amount: 400_000 },
    ]);
    expect(supplierCogsEntries({ supplierId: "sup-1", amount: 400_000, settlementModel: "PAYABLE" })).toEqual([
      { account: { code: "COGS" }, side: "DEBIT", amount: 400_000 },
      { account: { code: "SUPPLIER_PAYABLE", ownerType: "supplier", ownerId: "sup-1" }, side: "CREDIT", amount: 400_000 },
    ]);
    expect(() => supplierCogsEntries({ supplierId: "  ", amount: 1000, settlementModel: "PREPAID" })).toThrow();
  });
});
