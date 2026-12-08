import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adjustStock } from "@/modules/inventory";
import {
  ensureAccount,
  getActiveAccountingPolicy,
  getBalance,
  post,
  postDeliveryRevenueRecognition,
  postOrderPrepayment,
  postSupplierCogs,
  reverse,
  supplierPayableAccount,
  supplierPrepaidAccount,
  systemAccount,
  trialBalance,
  verifyIntegrity,
  walletTopUp,
} from "@/modules/ledger";
import { approveRefund, checkout, confirmGatewayPayment, executeRefund, loadOrderPostingPolicy, payOrderWithWallet, requestRefund } from "@/modules/orders";
import { withTransaction } from "@/platform/db";
import { rial } from "@/platform/money";
import { pgCode } from "../helpers/db";
import { invCtx, sellableVariant } from "../helpers/inventory";
import { adminOf, gatewayCheckout, orderFixture, ordersDeps, stockedVariant, uniqKey, userId } from "../helpers/orders";
import type { OrderFixture } from "../helpers/orders";

let f: OrderFixture;
beforeAll(async () => {
  f = await orderFixture();
});
afterAll(async () => {
  await f?.app.close();
  await f?.t.drop();
});

const err = async (p: Promise<unknown>) => {
  try {
    await p;
    return "NO_ERROR";
  } catch (e) {
    return (e as { code?: string }).code ?? "OTHER";
  }
};

async function fundWallet(u: string, amount: number): Promise<void> {
  const entries = walletTopUp({ userId: u, gatewayKey: f.gateway.key, amount: rial(amount) });
  await withTransaction(f.app.db, async (tx) => {
    for (const e of entries) await ensureAccount(tx, e.account, { type: "SYSTEM", id: "system:test" }, { clock: f.clock });
    await post(
      tx,
      {
        kind: "WALLET_TOPUP",
        idempotencyKey: `topup:test:${crypto.randomUUID()}`,
        reference: { type: "wallet_topup", id: crypto.randomUUID() },
        entries,
        description: "test wallet funding",
        actor: { type: "SYSTEM", id: "system:test" },
      },
      { clock: f.clock },
    );
  });
}

describe("P1-D (D10): fail-closed accounting policy gate & Mode-B lifecycle", () => {
  it("ships with d10-provisional-0 active and unapproved: checkout and all D10 postings fail closed", async () => {
    const active = await getActiveAccountingPolicy(f.app.db);
    expect(active).toMatchObject({
      version: "d10-provisional-0",
      status: "PROVISIONAL",
      accountantApproved: false,
      accountantReference: null,
      revenueRecognitionMode: "ON_DELIVERY",
    });

    const loaded = await loadOrderPostingPolicy(f.app.db);
    expect(loaded.configured).toBe(false);

    const { variantId } = await stockedVariant(f, 2);
    const u = userId();
    // Checkout with loaded (provisional) D10 policy fails closed
    expect(await err(checkout(ordersDeps(f, { policy: loaded }), { userId: u, paymentMethod: "GATEWAY", idempotencyKey: uniqKey(), lines: [{ variantId, quantity: 1 }] }))).toBe(
      "ORDER_ACCOUNTING_NOT_CONFIGURED",
    );

    // Direct ledger D10 postings also fail closed while provisional
    expect(
      await err(withTransaction(f.app.db, (tx) => postOrderPrepayment(tx, { orderId: crypto.randomUUID(), userId: u, amount: 100_000, method: "WALLET", fromSuspense: false }))),
    ).toBe("ORDER_ACCOUNTING_NOT_CONFIGURED");
    expect(
      await err(withTransaction(f.app.db, (tx) => postDeliveryRevenueRecognition(tx, { orderId: crypto.randomUUID(), orderItemRef: "item-1#1", amount: 100_000 }))),
    ).toBe("ORDER_ACCOUNTING_NOT_CONFIGURED");
    expect(
      await err(withTransaction(f.app.db, (tx) => postSupplierCogs(tx, { supplierOrderId: crypto.randomUUID(), supplierId: "sup-1", amount: 80_000, settlementModel: "PREPAID" }))),
    ).toBe("ORDER_ACCOUNTING_NOT_CONFIGURED");

    // app_rw cannot mutate accounting_policy_versions (read_only grant)
    const appWrite = await f.app.pool
      .query("insert into accounting_policy_versions (version, status, accountant_approved, accountant_reference, active, description, created_at) values ('hack', 'APPROVED', true, 'fake-ref', false, 'hack', now())")
      .then(() => "ok", (e: unknown) => pgCode(e));
    expect(appWrite).toBe("42501");

    // DB CHECK refuses APPROVED without accountant_reference
    const badCheck = await f.t.pool
      .query("insert into accounting_policy_versions (version, status, accountant_approved, accountant_reference, active, description, created_at) values ('bad-1', 'APPROVED', true, '', false, 'bad', now())")
      .then(() => "ok", (e: unknown) => pgCode(e));
    expect(badCheck).toBe("23514");
  });

  it("after activating an accountant-approved policy, books prepayment liability -> delivery revenue -> separate COGS -> exact refund reversal, with balanced trial balance", async () => {
    // Activate an explicit test-only accountant-approved version using owner pool
    const c = await f.t.pool.connect();
    try {
      await c.query("begin");
      await c.query("update accounting_policy_versions set active = false where active = true");
      await c.query(
        `insert into accounting_policy_versions (version, status, accountant_approved, accountant_reference, revenue_recognition_mode, active, description, created_at)
         values ('d10-approved-test-1', 'APPROVED', true, 'ACCT-TEST-SIGNOFF-2026', 'ON_DELIVERY', true, 'Test accountant-approved D10 Mode-B policy', now())`,
      );
      await c.query("commit");
    } finally {
      c.release();
    }

    const policy = await loadOrderPostingPolicy(f.app.db);
    expect(policy.configured).toBe(true);
    expect(policy.policyVersion).toBe("d10-approved-test-1");

    const { variantId } = await stockedVariant(f, 3);
    const u = userId();
    await fundWallet(u, 5_000_000);

    const bal = async (spec: Parameters<typeof getBalance>[1]) => {
      try {
        return await getBalance(f.app.db, spec);
      } catch (e) {
        if ((e as { code?: string }).code === "LEDGER_ACCOUNT_NOT_FOUND") return 0;
        throw e;
      }
    };

    const prepayBefore = await bal(systemAccount("CUSTOMER_PREPAYMENTS"));
    const revBefore = await bal(systemAccount("SALES_REVENUE"));
    const cogsBefore = await bal(systemAccount("COGS"));

    // 1. Wallet checkout + pay -> books CUSTOMER_PREPAYMENTS liability, NOT SALES_REVENUE
    const wOrder = await checkout(ordersDeps(f, { policy }), { userId: u, paymentMethod: "WALLET", idempotencyKey: uniqKey(), lines: [{ variantId, quantity: 1 }] });
    await payOrderWithWallet(ordersDeps(f, { policy }), { userId: u, orderId: wOrder.orderId });
    expect((await f.t.pool.query("select status from orders where id = $1", [wOrder.orderId])).rows[0].status).toBe("COMPLETED");
    expect(await bal(systemAccount("CUSTOMER_PREPAYMENTS"))).toBe(prepayBefore + wOrder.total);
    expect(await bal(systemAccount("SALES_REVENUE"))).toBe(revBefore);

    // 2. Delivery revenue recognition -> moves CUSTOMER_PREPAYMENTS to SALES_REVENUE (idempotent)
    const wItemRef = `${(await f.t.pool.query("select id from order_items where order_id = $1", [wOrder.orderId])).rows[0].id}#1`;
    const rev1 = await withTransaction(f.app.db, (tx) => policy.recognizeDeliveryRevenue(tx, { orderId: wOrder.orderId, orderItemRef: wItemRef, amount: wOrder.total }));
    const rev2 = await withTransaction(f.app.db, (tx) => policy.recognizeDeliveryRevenue(tx, { orderId: wOrder.orderId, orderItemRef: wItemRef, amount: wOrder.total }));
    expect(rev2.ledgerTransactionId).toBe(rev1.ledgerTransactionId);
    expect(await getBalance(f.app.db, systemAccount("CUSTOMER_PREPAYMENTS"))).toBe(prepayBefore);
    expect(await getBalance(f.app.db, systemAccount("SALES_REVENUE"))).toBe(revBefore + wOrder.total);

    // 3. Supplier COGS posted separately for both PREPAID and PAYABLE models (idempotent)
    const supOrder1 = crypto.randomUUID();
    const supOrder2 = crypto.randomUUID();
    const cogs1 = await withTransaction(f.app.db, (tx) => postSupplierCogs(tx, { supplierOrderId: supOrder1, supplierId: "sup-prepaid", amount: 400_000, settlementModel: "PREPAID" }));
    const cogs1Replay = await withTransaction(f.app.db, (tx) => postSupplierCogs(tx, { supplierOrderId: supOrder1, supplierId: "sup-prepaid", amount: 400_000, settlementModel: "PREPAID" }));
    expect(cogs1Replay.transactionId).toBe(cogs1.transactionId);
    expect(cogs1Replay.replayed).toBe(true);
    await withTransaction(f.app.db, (tx) => postSupplierCogs(tx, { supplierOrderId: supOrder2, supplierId: "sup-payable", amount: 300_000, settlementModel: "PAYABLE" }));
    expect(await getBalance(f.app.db, systemAccount("COGS"))).toBe(cogsBefore + 700_000);
    expect(await getBalance(f.app.db, supplierPrepaidAccount("sup-prepaid"))).toBe(-400_000);
    expect(await getBalance(f.app.db, supplierPayableAccount("sup-payable"))).toBe(300_000);

    // 4. Gateway order payment -> prepayment liability
    const gOrder = await gatewayCheckout(f, u, [{ variantId, quantity: 1 }], { policy });
    f.gateway.script(gOrder.gatewayRef, { status: "PAID", amount: gOrder.total });
    await confirmGatewayPayment(ordersDeps(f, { policy }), { gatewayRef: gOrder.gatewayRef, eventKey: "ev-d10-gw" });
    expect(await getBalance(f.app.db, systemAccount("CUSTOMER_PREPAYMENTS"))).toBe(prepayBefore + gOrder.total);

    // 5. Wallet-paid undelivered MANUAL order -> prepayment -> exact reversal on two-person approved refund
    const manualVar = await sellableVariant(f, "MANUAL");
    await adjustStock(invCtx(f), manualVar, 2, "manual stock for D10 refund test");
    const mOrder = await checkout(ordersDeps(f, { policy }), { userId: u, paymentMethod: "WALLET", idempotencyKey: uniqKey(), lines: [{ variantId: manualVar, quantity: 1 }] });
    await payOrderWithWallet(ordersDeps(f, { policy }), { userId: u, orderId: mOrder.orderId });
    expect(await getBalance(f.app.db, systemAccount("CUSTOMER_PREPAYMENTS"))).toBe(prepayBefore + gOrder.total + mOrder.total);

    const reqAdmin = adminOf(f, "admin-req");
    const appAdmin = adminOf(f, "admin-app");
    const { refund } = await requestRefund(
      ordersDeps(f, { policy }),
      { type: "ADMIN", actor: reqAdmin.actor, authorize: reqAdmin.authorize },
      { orderId: mOrder.orderId, destination: "WALLET", reasonCode: "CUSTOMER_REQUEST" },
    );
    await approveRefund(ordersDeps(f, { policy }), appAdmin, refund.id, { note: "Tier 2 approval for D10 refund test" });
    const exec = await executeRefund(ordersDeps(f, { policy }), appAdmin, refund.id);
    expect(exec.status).toBe("COMPLETED");
    expect(await getBalance(f.app.db, systemAccount("CUSTOMER_PREPAYMENTS"))).toBe(prepayBefore + gOrder.total);

    // 6. Exact reversal of a revenue recognition posting via ledger.reverse()
    expect(rev1.ledgerTransactionId).not.toBeNull();
    await withTransaction(f.app.db, (tx) =>
      reverse(tx, {
        originalTransactionId: rev1.ledgerTransactionId!,
        idempotencyKey: `rev:test:${rev1.ledgerTransactionId}`,
        reason: "post-delivery credit reversal",
        actor: { type: "SYSTEM", id: "system:test" },
      }),
    );
    expect(await getBalance(f.app.db, systemAccount("SALES_REVENUE"))).toBe(revBefore);

    // 7. Trial balance and ledger integrity hold 100%
    const tb = await trialBalance(f.app.db);
    expect(tb.balanced).toBe(true);
    expect(await verifyIntegrity(f.app.db)).toEqual([]);
  });
});
