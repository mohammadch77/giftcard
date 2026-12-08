import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, createVariant } from "@/modules/catalog";
import { expireDueCodes, importCodes, replaceCode } from "@/modules/inventory";
import { ensureAccount, getBalance, post, postDeliveryRevenueRecognition, postOrderPrepayment, postSupplierCogs, systemAccount, trialBalance, verifyIntegrity, walletTopUp } from "@/modules/ledger";
import { withTransaction } from "@/platform/db";
import { rial } from "@/platform/money";
import { adminCtx, uniq } from "../helpers/catalog";
import { invCtx } from "../helpers/inventory";
import { orderFixture, userId } from "../helpers/orders";
import type { OrderFixture } from "../helpers/orders";

let f: OrderFixture;
beforeAll(async () => {
  f = await orderFixture();
  // Activate an explicit test-only accountant-approved D10 version so concurrency of idempotent postings can be exercised.
  const c = await f.t.pool.connect();
  try {
    await c.query("begin");
    await c.query("update accounting_policy_versions set active = false where active = true");
    await c.query(
      `insert into accounting_policy_versions (version, status, accountant_approved, accountant_reference, revenue_recognition_mode, active, description, created_at)
       values ('d10-conc-test-1', 'APPROVED', true, 'ACCT-CONC-2026', 'ON_DELIVERY', true, 'Concurrency test D10 policy', now())`,
    );
    await c.query("commit");
  } finally {
    c.release();
  }
});
afterAll(async () => {
  await f?.app.close();
  await f?.t.drop();
});

async function fundWallet(u: string, amount: number): Promise<void> {
  const entries = walletTopUp({ userId: u, gatewayKey: f.gateway.key, amount: rial(amount) });
  await withTransaction(f.app.db, async (tx) => {
    for (const e of entries) await ensureAccount(tx, e.account, { type: "SYSTEM", id: "system:test" }, { clock: f.clock });
    await post(
      tx,
      {
        kind: "WALLET_TOPUP",
        idempotencyKey: `topup:conc:${crypto.randomUUID()}`,
        reference: { type: "wallet_topup", id: crypto.randomUUID() },
        entries,
        description: "concurrency test wallet funding",
        actor: { type: "SYSTEM", id: "system:test" },
      },
      { clock: f.clock },
    );
  });
}

describe("P1-D concurrency: idempotent D10 postings & single-replacement OPS-2b guard", () => {
  it("racing identical postOrderPrepayment, postDeliveryRevenueRecognition, and postSupplierCogs calls post each exactly once", async () => {
    const u = userId();
    await fundWallet(u, 5_000_000);

    const orderId = crypto.randomUUID();
    const orderItemRef = `${crypto.randomUUID()}#1`;
    const supplierOrderId = crypto.randomUUID();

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

    const prepays = await Promise.all(
      Array.from({ length: 8 }, () =>
        withTransaction(f.app.db, (tx) => postOrderPrepayment(tx, { orderId, userId: u, amount: 1_000_000, method: "WALLET", fromSuspense: false })),
      ),
    );
    expect(new Set(prepays.map((r) => r.transactionId)).size).toBe(1);
    expect(await getBalance(f.app.db, systemAccount("CUSTOMER_PREPAYMENTS"))).toBe(prepayBefore + 1_000_000);

    const revs = await Promise.all(
      Array.from({ length: 8 }, () =>
        withTransaction(f.app.db, (tx) => postDeliveryRevenueRecognition(tx, { orderId, orderItemRef, amount: 1_000_000 })),
      ),
    );
    expect(new Set(revs.map((r) => r.transactionId)).size).toBe(1);
    expect(await getBalance(f.app.db, systemAccount("CUSTOMER_PREPAYMENTS"))).toBe(prepayBefore);
    expect(await getBalance(f.app.db, systemAccount("SALES_REVENUE"))).toBe(revBefore + 1_000_000);

    const cogs = await Promise.all(
      Array.from({ length: 8 }, () =>
        withTransaction(f.app.db, (tx) => postSupplierCogs(tx, { supplierOrderId, supplierId: "sup-conc", amount: 750_000, settlementModel: "PAYABLE" })),
      ),
    );
    expect(new Set(cogs.map((r) => r.transactionId)).size).toBe(1);
    expect(await getBalance(f.app.db, systemAccount("COGS"))).toBe(cogsBefore + 750_000);

    expect((await trialBalance(f.app.db)).balanced).toBe(true);
    expect(await verifyIntegrity(f.app.db)).toEqual([]);
  });

  it("OPS-2b: racing replacement attempts for the same expired code succeed at most once", async () => {
    const p = await createProduct(adminCtx(f), { type: "GIFT_CARD", brandId: f.base.brand, categoryId: f.base.category, slug: uniq("crep"), name: "Conc Rep" });
    const v = await createVariant(adminCtx(f), p.id, { sku: uniq("CR"), name: "CR", fulfillmentMethod: "AUTO_CODE", price: 500_000 });
    const soon = new Date(f.clock.now().getTime() + 30_000);
    await importCodes(invCtx(f), v.id, { payloadKind: "CODE", codes: [{ code: "CONC-ORIG-0001", expiresAt: soon }] });
    const origId = (await f.t.pool.query("select id from digital_codes where variant_id = $1", [v.id])).rows[0].id as string;

    f.clock.advance(60_000);
    await expireDueCodes(f.app.db, f.clock);

    const settled = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) =>
        replaceCode(invCtx(f), origId, { code: `CONC-REPL-${i}-XYZ`, reason: "concurrent replacement attempt" }),
      ),
    );
    const ok = settled.filter((s) => s.status === "fulfilled");
    const failed = settled.filter((s) => s.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(5);

    const rows = (await f.t.pool.query("select id from digital_codes where replaces_code_id = $1", [origId])).rows;
    expect(rows).toHaveLength(1);
  });
});
