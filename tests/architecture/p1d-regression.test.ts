import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CATALOG_PERMISSIONS } from "@/modules/catalog";
import { INVENTORY_PERMISSIONS } from "@/modules/inventory";

const ROOT = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");

describe("P1-D + P1-B follow-ups: architectural & fail-closed regression invariants", () => {
  it("new sensitive permissions (catalog.legal.record, inventory.codes.replace) exist and are step-up protected", () => {
    expect(CATALOG_PERMISSIONS.find((p) => p.key === "catalog.legal.record")?.sensitive).toBe(true);
    expect(INVENTORY_PERMISSIONS.find((p) => p.key === "inventory.codes.replace")?.sensitive).toBe(true);
  });

  it("0031 seeds D10 accounting policy strictly as PROVISIONAL / accountant_approved = false and read-only for app_rw", () => {
    const sql = read("db/migrations/0031_p1d_followups_accounting_guards.sql");
    expect(sql).toContain("'d10-provisional-0'");
    expect(sql).toContain("'PROVISIONAL'");
    expect(sql).toContain("platform_register_grants('accounting_policy_versions', 'read_only')");
    expect(sql).toContain("platform_register_grants('catalog_legal_clearances', 'append_only')");
    expect(sql).not.toMatch(/INSERT INTO accounting_policy_versions[\s\S]*'APPROVED'/i);
  });

  it("D10 order posting policy lives in orders without leaking chart-of-accounts literals outside ledger", () => {
    const policy = read("src/modules/orders/application/d10-posting-policy.ts");
    expect(policy).not.toMatch(/SALES_REVENUE|CUSTOMER_PREPAYMENTS|CUSTOMER_WALLET|COGS|REFUNDS_PAYABLE/);
    expect(policy).toContain("postOrderPrepayment");
    expect(policy).toContain("postDeliveryRevenueRecognition");
  });

  it("OPS-2a: fulfillment exposes expiresAt strictly from inventory digital_codes without inventing dates", () => {
    const ful = read("src/modules/fulfillment/application/fulfillment.ts");
    expect(ful).toContain("getSoldCodeExpiry");
    expect(ful).toContain("listDeliveriesForUser");
  });

  it("B2-LEGAL: catalog queries and triggers both enforce GAME_ACCOUNT_PUBLICATION legal clearance", () => {
    const queries = read("src/modules/catalog/application/queries.ts");
    const guards = read("db/migrations/0031_p1d_followups_accounting_guards.sql");
    expect(queries).toContain("catalog_legal_clearances");
    expect(queries).toContain("GAME_ACCOUNT_PUBLICATION");
    expect(guards).toContain("catalog_game_account_legally_cleared()");
  });
});
