import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adjustStock } from "@/modules/inventory";
import { adminWalletCredit, ensureAccount, post, systemAccount, trialBalance, verifyIntegrity, walletAccount } from "@/modules/ledger";
import {
  approveRefund,
  checkout,
  confirmGatewayPayment,
  decideRefundThresholdChange,
  executeRefund,
  getRefundThresholds,
  payOrderWithWallet,
  recordGatewayRefundInvestigation,
  requestRefund,
  requestRefundThresholdChange,
} from "@/modules/orders";
import type { OrderSettingsAdmin, RefundAdmin } from "@/modules/orders";
import { TestBookingPolicy } from "@/modules/orders/testing/booking-policy";
import {
  decideAdjustment,
  decideAdjustmentThresholdChange,
  getAdjustmentThresholds,
  getWalletBalance,
  requestAdjustment,
  requestAdjustmentThresholdChange,
} from "@/modules/wallet";
import { withTransaction } from "@/platform/db";
import { sellableVariant } from "../helpers/inventory";
import { adminOf, orderFixture, ordersDeps, uniqKey, userId } from "../helpers/orders";
import type { OrderFixture } from "../helpers/orders";
import { payFixture, uid, walletCtx } from "../helpers/payments";
import type { PayFixture } from "../helpers/payments";

const settle = async (ps: Promise<unknown>[]) => Promise.allSettled(ps);
const codeOf = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? ((r.reason as { code?: string }).code ?? "OTHER") : "OK");

describe("P1-C concurrency — B10 wallet adjustment thresholds & tier-2 approvals", () => {
  let f: PayFixture;
  beforeAll(async () => { f = await payFixture(); });
  afterAll(async () => { await f?.app.close(); await f?.t.drop(); });
  const q = async <T = Record<string, unknown>>(s: string, p: unknown[] = []) => (await f.t.pool.query(s, p)).rows as T[];

  it("two competing threshold changes approved concurrently against v1: exactly ONE wins (v2), the other fails SETTINGS_STALE", async () => {
    const a = await requestAdjustmentThresholdChange(walletCtx(f, "req-a"), { requiresTier2AboveRial: 1_000_000, reason: "competing wallet threshold A" });
    const b = await requestAdjustmentThresholdChange(walletCtx(f, "req-b"), { requiresTier2AboveRial: 2_000_000, reason: "competing wallet threshold B" });
    const res = await settle([
      decideAdjustmentThresholdChange(walletCtx(f, "app-1"), a.requestId, { approve: true, reason: "approve threshold A" }),
      decideAdjustmentThresholdChange(walletCtx(f, "app-2"), b.requestId, { approve: true, reason: "approve threshold B" }),
    ]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(res.map(codeOf).sort()).toEqual(["OK", "SETTINGS_STALE"]);
    expect((await getAdjustmentThresholds(f.app.db)).version).toBe(2);
    expect((await q("select count(*)::int c from wallet_adjustment_threshold_versions where approved_seq is not null"))[0]!.c).toBe(2);
  });

  it("15 concurrent Tier-2 approvals of one wallet adjustment: applied exactly ONCE, single ledger posting", async () => {
    const user = uid();
    const { adjustmentId, tier } = await requestAdjustment(walletCtx(f, "req-t2"), { userId: user, direction: "CREDIT", amount: 5_000_000, reason: "high value tier-2 concurrent test" });
    expect(tier).toBe("TIER_2");
    const res = await settle(Array.from({ length: 15 }, (_, i) => decideAdjustment(walletCtx(f, `approver-${i}`), adjustmentId, { approve: true, reason: "concurrent tier-2 approval" })));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await getWalletBalance(f.app.db, user)).toBe(5_000_000);
    expect((await q("select count(*)::int c from ledger_transactions where idempotency_key = $1", [`walletadj:${adjustmentId}`]))[0]!.c).toBe(1);
    expect(await verifyIntegrity(f.app.db)).toEqual([]);
    expect((await trialBalance(f.app.db)).balanced).toBe(true);
  });
});

describe("P1-C concurrency — B10 refund thresholds & B13 manual investigation races", () => {
  let f: OrderFixture;
  const booking = new TestBookingPolicy();
  beforeAll(async () => { f = await orderFixture(); });
  afterAll(async () => { await f?.app.close(); await f?.t.drop(); });

  const q = async <T = Record<string, unknown>>(s: string, p: unknown[] = []) => (await f.t.pool.query(s, p)).rows as T[];
  const bd = () => ordersDeps(f, { policy: booking });
  const adm = (id: string): RefundAdmin => adminOf(f, id);
  const sAdm = (id: string): OrderSettingsAdmin => ({ db: f.app.db, clock: f.clock, ...adminOf(f, id) });
  const ledgerCount = async () => Number((await q("select count(*)::int c from ledger_transactions"))[0]!.c);

  async function manualVariant(): Promise<string> {
    const v = await sellableVariant(f, "MANUAL");
    await adjustStock({ db: f.app.db, clock: f.clock, keys: f.keys, actor: { type: "ADMIN", id: "a" }, authorize: async () => undefined }, v, 50, "opening manual stock");
    return v;
  }

  async function paidGateway() {
    const o = await checkout(bd(), { userId: userId(), paymentMethod: "GATEWAY", idempotencyKey: uniqKey(), lines: [{ variantId: await manualVariant(), quantity: 1 }] });
    const ref = (await q<{ gateway_ref: string }>("select gateway_ref from payments where id = $1", [o.paymentId]))[0]!.gateway_ref;
    f.gateway.script(ref, { status: "PAID", amount: 1_000_000 });
    await confirmGatewayPayment(bd(), { gatewayRef: ref, eventKey: `ev-${Math.random()}` });
    return o.orderId;
  }

  it("two competing refund threshold changes approved concurrently against v1: exactly ONE wins (v2), the other fails SETTINGS_STALE", async () => {
    const a = await requestRefundThresholdChange(sAdm("req-ra"), { requiresTier2AboveRial: 1_000_000, reason: "competing refund threshold A" });
    const b = await requestRefundThresholdChange(sAdm("req-rb"), { requiresTier2AboveRial: 3_000_000, reason: "competing refund threshold B" });
    const res = await settle([
      decideRefundThresholdChange(sAdm("app-r1"), a.requestId, { approve: true, reason: "approve refund threshold A" }),
      decideRefundThresholdChange(sAdm("app-r2"), b.requestId, { approve: true, reason: "approve refund threshold B" }),
    ]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(res.map(codeOf).sort()).toEqual(["OK", "SETTINGS_STALE"]);
    expect((await getRefundThresholds(f.app.db)).version).toBe(2);
    expect((await q("select count(*)::int c from refund_threshold_versions where approved_seq is not null"))[0]!.c).toBe(2);
  });

  it("10 parallel approvals of a Tier-2 manual-review refund: approved ONCE", async () => {
    const user = userId();
    const actor = { type: "SYSTEM" as const, id: "system:test" };
    await withTransaction(f.app.db, async (tx) => {
      await ensureAccount(tx, walletAccount(user), actor);
      await ensureAccount(tx, systemAccount("ADJUSTMENT_EXPENSE"), actor);
      await post(tx, { kind: "ADMIN_ADJUSTMENT", idempotencyKey: `fund:${user}`, reference: { type: "user", id: user }, entries: adminWalletCredit({ userId: user, amount: 10_000_000 }), reason: "test funding", actor });
    });
    const v = await manualVariant();
    const o = await checkout(bd(), { userId: user, paymentMethod: "WALLET", idempotencyKey: uniqKey(), lines: [{ variantId: v, quantity: 5 }] });
    await payOrderWithWallet(bd(), { userId: user, orderId: o.orderId });
    const r = await requestRefund(bd(), { type: "ADMIN", ...adm("req-r") }, { orderId: o.orderId, destination: "WALLET", reasonCode: "DISPUTE", reviewReason: "DEFECTIVE_PRODUCT", evidenceReferences: ["CASE-101"] });
    expect(r.refund.tier).toBe("TIER_2");

    const res = await settle(Array.from({ length: 10 }, (_, i) => approveRefund(bd(), adm(`app-${i}`), r.refund.id, { note: "concurrent tier-2 review approval" })));
    expect(res.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect((await q("select count(*)::int c from refund_status_history where entity_id = $1 and to_status = 'APPROVED'", [r.refund.id]))[0]!.c).toBe(1);
  });

  it("10 parallel manual investigations of an UNKNOWN gateway refund: ZERO extra gateway sends, ONE ledger reversal, COMPLETED once", async () => {
    f.gateway.refundMode = "throw";
    f.gateway.refundVerify = "UNKNOWN";
    f.gateway.capabilities = { refund: true, refundIdempotent: false };

    const orderId = await paidGateway();
    const r = await requestRefund(bd(), { type: "ADMIN", ...adm("req-inv") }, { orderId, destination: "GATEWAY", reasonCode: "CUSTOMER_REQUEST" });
    await approveRefund(bd(), adm("app-inv"), r.refund.id, { note: "approved for investigation race" });
    expect(await executeRefund(bd(), adm("exec-inv"), r.refund.id)).toEqual({ status: "PROCESSING", outcome: "UNKNOWN", replay: false });

    const sent0 = f.gateway.refundCalls.filter((c) => c.refundId === r.refund.id).length;
    expect(sent0).toBe(1);
    const l0 = await ledgerCount();

    const res = await settle(
      Array.from({ length: 10 }, (_, i) =>
        recordGatewayRefundInvestigation(bd(), adm(`inv-${i}`), r.refund.id, {
          outcome: "CONFIRMED",
          gatewayRefundRef: "gw_race_confirmed_1",
          verifiedAmount: 1_000_000,
          verifiedCurrency: "IRR",
          note: "verified settled on gateway portal during race",
        }),
      ),
    );
    expect(res.filter((x) => x.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    expect(f.gateway.refundCalls.filter((c) => c.refundId === r.refund.id).length).toBe(1); // ZERO extra gateway sends
    expect(await ledgerCount()).toBe(l0 + 1); // exactly ONE ledger reversal
    expect((await q("select status, external_outcome from refunds where id = $1", [r.refund.id]))[0]).toEqual({ status: "COMPLETED", external_outcome: "CONFIRMED" });
    expect(await verifyIntegrity(f.app.db)).toEqual([]);
  });
});
