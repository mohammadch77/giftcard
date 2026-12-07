import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deliveryStatus, withRevealedSecret } from "@/modules/fulfillment";
import { adjustStock } from "@/modules/inventory";
import { adminWalletCredit, ensureAccount, getBalance, post, systemAccount, trialBalance, verifyIntegrity, walletAccount } from "@/modules/ledger";
import {
  REFUND_REVIEW_REASONS,
  approveRefund,
  checkout,
  confirmGatewayPayment,
  executeRefund,
  getRefund,
  payOrderWithWallet,
  recordGatewayRefundInvestigation,
  requestRefund,
} from "@/modules/orders";
import type { RefundAdmin } from "@/modules/orders";
import { TestBookingPolicy } from "@/modules/orders/testing/booking-policy";
import { withTransaction } from "@/platform/db";
import type { GatewayRefundVerifyReply } from "@/platform/payment-gateway";
import { TestPaymentGateway } from "@/platform/payment-gateway/testing/test-gateway";
import { pgCode } from "../helpers/db";
import { sellableVariant } from "../helpers/inventory";
import { adminOf, orderFixture, ordersDeps, stockedVariant, uniqKey, userId } from "../helpers/orders";
import type { OrderFixture } from "../helpers/orders";

let f: OrderFixture;
const booking = new TestBookingPolicy();
beforeAll(async () => { f = await orderFixture(); });
afterAll(async () => { await f?.app.close(); await f?.t.drop(); });

const code = async (p: Promise<unknown>) => { try { await p; } catch (e) { return (e as { code?: string }).code ?? "OTHER"; } return "NO_ERROR"; };
const sqlCode = (s: string, p: unknown[] = []) => f.t.pool.query(s, p).then(() => "ok", (e: unknown) => pgCode(e));
const q = async <T = Record<string, unknown>>(s: string, p: unknown[] = []) => (await f.t.pool.query(s, p)).rows as T[];
const bd = () => ordersDeps(f, { policy: booking });
const adm = (id: string, allowed: "all" | string[] = "all"): RefundAdmin => adminOf(f, id, allowed);
const ledgerCount = async () => Number((await q("select count(*)::int c from ledger_transactions"))[0]!.c);
const healthy = async () => { expect(await verifyIntegrity(f.app.db)).toEqual([]); expect((await trialBalance(f.app.db)).balanced).toBe(true); };

async function manualVariant(): Promise<string> {
  const v = await sellableVariant(f, "MANUAL");
  await adjustStock({ db: f.app.db, clock: f.clock, keys: f.keys, actor: { type: "ADMIN", id: "a" }, authorize: async () => undefined }, v, 50, "opening manual stock");
  return v;
}

async function paidWalletOrder(variantId?: string) {
  const user = userId();
  const actor = { type: "SYSTEM" as const, id: "system:test" };
  await withTransaction(f.app.db, async (tx) => {
    await ensureAccount(tx, walletAccount(user), actor);
    await ensureAccount(tx, systemAccount("ADJUSTMENT_EXPENSE"), actor);
    await post(tx, { kind: "ADMIN_ADJUSTMENT", idempotencyKey: `fund:${user}`, reference: { type: "user", id: user }, entries: adminWalletCredit({ userId: user, amount: 5_000_000 }), reason: "test funding", actor });
  });
  const v = variantId ?? (await manualVariant());
  const o = await checkout(bd(), { userId: user, paymentMethod: "WALLET", idempotencyKey: uniqKey(), lines: [{ variantId: v, quantity: 1 }] });
  await payOrderWithWallet(bd(), { userId: user, orderId: o.orderId });
  return { user, orderId: o.orderId };
}

async function paidGatewayOrder(deps = bd()) {
  const user = userId();
  const v = await manualVariant();
  const o = await checkout(deps, { userId: user, paymentMethod: "GATEWAY", idempotencyKey: uniqKey(), lines: [{ variantId: v, quantity: 1 }] });
  const ref = (await q<{ gateway_ref: string }>("select gateway_ref from payments where id = $1", [o.paymentId]))[0]!.gateway_ref;
  f.gateway.script(ref, { status: "PAID", amount: 1_000_000 });
  await confirmGatewayPayment(deps, { gatewayRef: ref, eventKey: `ev-${Math.random()}` });
  return { user, orderId: o.orderId, paymentId: o.paymentId!, ref };
}

async function placeOrderOnHold(orderId: string, reason: "FRAUD_REVIEW" | "FULFILLMENT_FAILED" | "SUPPLIER_UNKNOWN"): Promise<string> {
  const holdId = crypto.randomUUID();
  const c = await f.t.pool.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('app.actor_id', 'ops-hold', true), set_config('app.reason', 'manual hold for test', true)");
    await c.query("update orders set status = 'ON_HOLD', updated_at = now() where id = $1", [orderId]);
    await c.query("insert into order_holds (id, order_id, reason, opened_at, opened_by) values ($1, $2, $3, now(), 'ops-hold')", [holdId, orderId, reason]);
    await c.query("commit");
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
  return holdId;
}

describe("B12: manual review workflows, classification, holds, evidence references, and snapshots", () => {
  it("supports every documented manual-review reason with correct classification, evidence references, immutability, and audit trail", async () => {
    for (const reviewReason of REFUND_REVIEW_REASONS) {
      const { orderId } = await paidWalletOrder();
      const refs = [`TICKET-${reviewReason.slice(0, 8)}`, "SUPP-AUDIT:2026-01"];
      const res = await requestRefund(
        bd(),
        { type: "ADMIN", ...adm("req-review") },
        { orderId, destination: "WALLET", reasonCode: "MANUAL_REVIEW", reviewReason, evidenceReferences: refs },
      );
      expect(res.refund.reviewReason, reviewReason).toBe(reviewReason);
      expect(res.refund.evidenceReferences, reviewReason).toEqual(refs);
      expect(res.refund.status, reviewReason).toBe("REQUESTED"); // never auto-approved
      expect(res.refund.decision, reviewReason).toBe(reviewReason === "REVEALED_DISPUTE" ? "OVERRIDE_REQUIRED" : "REVIEW_REQUIRED");

      // Evidence references and review_reason are immutable in DB
      expect(await sqlCode("update refunds set review_reason = null where id = $1", [res.refund.id])).toBe("PI001");
      expect(await sqlCode("update refunds set evidence_references = '[]'::jsonb where id = $1", [res.refund.id])).toBe("PI001");

      const aud = (await q<{ metadata: Record<string, unknown> }>("select metadata from audit_logs where action = 'orders.refund.requested' and entity_id = $1", [res.refund.id]))[0]!;
      expect(aud.metadata).toMatchObject({ reviewReason, evidenceReferences: refs });
    }
  });

  it("rejects credentials, tokens, PANs, and unsafe strings in evidence references without writing anything", async () => {
    const { orderId } = await paidWalletOrder();
    for (const bad of [["secret-code-123"], ["password_leak"], ["bearer-xyz123"], ["card-5022291012345678"], ["has spaces inside"]]) {
      expect(await code(requestRefund(bd(), { type: "ADMIN", ...adm("req-bad") }, { orderId, destination: "WALLET", reasonCode: "DISPUTE", reviewReason: "CUSTOMER_DISPUTE", evidenceReferences: bad })), JSON.stringify(bad)).toBe("REFUND_INVALID");
    }
    expect((await q("select 1 from refunds where order_id = $1", [orderId]))).toEqual([]);
  });

  it("operational holds (FRAUD_REVIEW, FULFILLMENT_FAILED, SUPPLIER_UNKNOWN) on settled orders route through manual review, never auto-approve, and complete cleanly on approval", async () => {
    for (const [holdReason, expectedReview] of [
      ["FRAUD_REVIEW", "FRAUD_REVIEW"],
      ["FULFILLMENT_FAILED", "FULFILLMENT_FAILURE"],
      ["SUPPLIER_UNKNOWN", "SUPPLIER_UNKNOWN"],
    ] as const) {
      const { user, orderId } = await paidWalletOrder();
      const holdId = await placeOrderOnHold(orderId, holdReason);

      const req = await requestRefund(
        bd(),
        { type: "ADMIN", ...adm("req-hold") },
        { orderId, holdId, destination: "WALLET", reasonCode: "HOLD_REFUND", evidenceReferences: [`HOLD-${holdReason}`] },
      );
      expect(req.refund).toMatchObject({
        source: "ORDER_PAYMENT",
        holdId,
        status: "REQUESTED",
        decision: "REVIEW_REQUIRED",
        reviewReason: expectedReview,
      });
      // refund_items were populated for the ORDER_PAYMENT hold refund
      expect((await q("select count(*)::int c from refund_items where refund_id = $1", [req.refund.id]))[0]!.c).toBe(1);

      await approveRefund(bd(), adm("approver-hold"), req.refund.id, { note: `verified ${holdReason} hold refund` });
      expect(await executeRefund(bd(), adm("exec-hold"), req.refund.id)).toEqual({ status: "COMPLETED", outcome: "NONE", replay: false });
      expect(await getBalance(f.app.db, walletAccount(user))).toBe(5_000_000);
      expect((await q("select resolution from order_holds where id = $1", [holdId]))[0]).toEqual({ resolution: "REFUND_WALLET" });
      expect((await q("select status from orders where id = $1", [orderId]))[0]).toEqual({ status: "CANCELLED" });
    }
    await healthy();
  });

  it("order-time policy snapshot: a DENIED policy stays DENIED even with a manual reviewReason or revealed item", async () => {
    await f.t.pool.query("update refund_policy_versions set active = false where active");
    await f.t.pool.query("insert into refund_policy_versions (version, status, legal_review_required, active, description, created_at) values ('deny-test-v1', 'FINAL', false, true, 'test deny policy', now())");
    await f.t.pool.query(`insert into refund_policy_rules (version, disclosure_state, decision) values
      ('deny-test-v1', 'NOT_DELIVERED', 'DENIED'), ('deny-test-v1', 'DELIVERED_UNREVEALED', 'DENIED'),
      ('deny-test-v1', 'REVEALED_BY_CUSTOMER', 'DENIED'), ('deny-test-v1', 'REVEALED_BY_ADMIN_ONLY', 'DENIED')`);
    try {
      const { variantId } = await stockedVariant(f, 1);
      const { user, orderId } = await paidWalletOrder(variantId);
      const ref = `${(await q<{ id: string }>("select id from order_items where order_id = $1", [orderId]))[0]!.id}#1`;
      const d = await deliveryStatus(f.app.db, ref);
      await withRevealedSecret({ db: f.app.db, clock: f.clock, keys: f.keys }, { deliveryId: d.deliveryId!, actor: { type: "CUSTOMER", id: user } }, () => 1);

      const r = await requestRefund(
        bd(),
        { type: "ADMIN", ...adm("req-deny") },
        { orderId, destination: "WALLET", reasonCode: "DISPUTE", reviewReason: "REVEALED_DISPUTE", evidenceReferences: ["CASE-999"] },
      );
      expect(r.refund).toMatchObject({ policyVersion: "deny-test-v1", decision: "DENIED" });
      expect(await code(approveRefund(bd(), adm("app-deny"), r.refund.id, { note: "cannot approve denied refund", overrideReason: "even with override text" }))).toBe("REFUND_INVALID");
    } finally {
      await f.t.pool.query("update refund_policy_versions set active = false where active");
      await f.t.pool.query("update refund_policy_versions set active = true where version = 'temporary-0'");
    }
  });
});

describe("B13: refund execution safety — no tx during gateway call, currency/ref verification, manual investigation", () => {
  const reset = () => {
    f.gateway.refundMode = "accept";
    f.gateway.refundVerify = "REFUNDED";
    f.gateway.refundVerifyAmount = undefined;
    f.gateway.refundVerifyCurrency = undefined;
    f.gateway.refundVerifyRef = undefined;
    f.gateway.capabilities = { refund: true, refundIdempotent: false };
  };

  it("gateway calls execute with ZERO open DB transactions and intent is persisted before the external call", async () => {
    let idleInTx = -1;
    let persistedOutcomeDuringCall = "";
    class ProbeGateway extends TestPaymentGateway {
      override async verifyRefund(req: { refundId: string; gatewayRef: string; refundRef?: string }): Promise<GatewayRefundVerifyReply> {
        idleInTx = Number((await f.t.pool.query("select count(*)::int c from pg_stat_activity where datname = current_database() and state like 'idle in transaction%'")).rows[0].c);
        persistedOutcomeDuringCall = (await f.t.pool.query("select external_outcome from refunds where id = $1", [req.refundId])).rows[0].external_outcome as string;
        return super.verifyRefund(req);
      }
    }
    const probe = new ProbeGateway();
    const deps = ordersDeps(f, { gateway: probe, policy: booking });
    const v = await manualVariant();
    const o = await checkout(deps, { userId: userId(), paymentMethod: "GATEWAY", idempotencyKey: uniqKey(), lines: [{ variantId: v, quantity: 1 }] });
    const payRef = (await q<{ gateway_ref: string }>("select gateway_ref from payments where id = $1", [o.paymentId]))[0]!.gateway_ref;
    probe.script(payRef, { status: "PAID", amount: 1_000_000 });
    await confirmGatewayPayment(deps, { gatewayRef: payRef, eventKey: `probe-${Math.random()}` });

    const r = await requestRefund(deps, { type: "ADMIN", ...adm("req-probe") }, { orderId: o.orderId, destination: "GATEWAY", reasonCode: "CUSTOMER_REQUEST" });
    await approveRefund(deps, adm("app-probe"), r.refund.id, { note: "approved for gateway probe" });
    const res = await executeRefund(deps, adm("exec-probe"), r.refund.id);
    expect(res).toEqual({ status: "COMPLETED", outcome: "CONFIRMED", replay: false });
    expect(idleInTx).toBe(0);
    expect(persistedOutcomeDuringCall).toBe("UNKNOWN"); // intent was committed BEFORE Phase 2
    await healthy();
  });

  it("currency mismatch and refundRef mismatch block completion and record audit evidence", async () => {
    reset();
    const g = await paidGatewayOrder();
    const r = await requestRefund(bd(), { type: "ADMIN", ...adm("req-mm") }, { orderId: g.orderId, destination: "GATEWAY", reasonCode: "CUSTOMER_REQUEST" });
    await approveRefund(bd(), adm("app-mm"), r.refund.id, { note: "approved for mismatch check" });
    const l0 = await ledgerCount();

    // Currency mismatch (USD instead of IRR) -> stays unresolved, no ledger reversal
    f.gateway.refundVerifyCurrency = "USD";
    expect(await executeRefund(bd(), adm("exec-mm"), r.refund.id)).toMatchObject({ status: "PROCESSING" });
    expect(await ledgerCount()).toBe(l0);

    // Reference mismatch -> stays unresolved, no ledger reversal
    f.gateway.refundVerifyCurrency = "IRR";
    f.gateway.refundVerifyRef = "wrong-ref-999";
    expect(await executeRefund(bd(), adm("exec-mm"), r.refund.id)).toMatchObject({ status: "PROCESSING" });
    expect(await ledgerCount()).toBe(l0);

    // Exact match -> completes cleanly
    f.gateway.refundVerifyRef = undefined;
    expect(await executeRefund(bd(), adm("exec-mm"), r.refund.id)).toEqual({ status: "COMPLETED", outcome: "CONFIRMED", replay: false });
    expect(await ledgerCount()).toBe(l0 + 1);
    reset();
    await healthy();
  });

  it("manual investigation (recordGatewayRefundInvestigation): REJECTED marks FAILED without re-sending; CONFIRMED verifies exact amount/currency and completes without re-sending", async () => {
    reset();
    // Case 1: Ambiguous timeout -> investigated as REJECTED -> moves to FAILED without calling refundPayment again
    const g1 = await paidGatewayOrder();
    const r1 = await requestRefund(bd(), { type: "ADMIN", ...adm("req-i1") }, { orderId: g1.orderId, destination: "GATEWAY", reasonCode: "CUSTOMER_REQUEST" });
    await approveRefund(bd(), adm("app-i1"), r1.refund.id, { note: "approved before timeout" });
    f.gateway.refundMode = "throw";
    f.gateway.refundVerify = "UNKNOWN";
    const callsBefore1 = f.gateway.refundCalls.length;
    expect(await executeRefund(bd(), adm("exec-i1"), r1.refund.id)).toEqual({ status: "PROCESSING", outcome: "UNKNOWN", replay: false });
    expect(f.gateway.refundCalls.length).toBe(callsBefore1 + 1);

    const invRej = await recordGatewayRefundInvestigation(bd(), adm("inv-1"), r1.refund.id, {
      outcome: "REJECTED",
      gatewayRefundRef: "gw_inv_rej_01",
      verifiedAmount: 0,
      note: "confirmed with gateway portal that refund never settled",
    });
    expect(invRej).toEqual({ status: "FAILED", outcome: "REJECTED", replay: false });
    expect(f.gateway.refundCalls.length).toBe(callsBefore1 + 1); // MUST NOT blindly re-send!
    expect((await getRefund({ db: f.app.db, authorize: async () => undefined }, r1.refund.id))).toMatchObject({ status: "FAILED", externalOutcome: "REJECTED" });

    // Case 2: Ambiguous timeout -> investigated as CONFIRMED -> validates exact amount/currency and completes with ZERO extra gateway calls
    const g2 = await paidGatewayOrder();
    const r2 = await requestRefund(bd(), { type: "ADMIN", ...adm("req-i2") }, { orderId: g2.orderId, destination: "GATEWAY", reasonCode: "CUSTOMER_REQUEST" });
    await approveRefund(bd(), adm("app-i2"), r2.refund.id, { note: "approved before timeout 2" });
    const callsBefore2 = f.gateway.refundCalls.length;
    const l0 = await ledgerCount();
    expect(await executeRefund(bd(), adm("exec-i2"), r2.refund.id)).toEqual({ status: "PROCESSING", outcome: "UNKNOWN", replay: false });
    expect(f.gateway.refundCalls.length).toBe(callsBefore2 + 1);

    // Wrong amount or wrong currency rejected
    expect(await code(recordGatewayRefundInvestigation(bd(), adm("inv-2"), r2.refund.id, { outcome: "CONFIRMED", gatewayRefundRef: "gw_inv_ok_02", verifiedAmount: 999_990, note: "mismatch amount test" }))).toBe("REFUND_INVALID");
    expect(await code(recordGatewayRefundInvestigation(bd(), adm("inv-2"), r2.refund.id, { outcome: "CONFIRMED", gatewayRefundRef: "gw_inv_ok_02", verifiedAmount: 1_000_000, verifiedCurrency: "USD", note: "mismatch currency test" }))).toBe("REFUND_INVALID");

    const invOk = await recordGatewayRefundInvestigation(bd(), adm("inv-2"), r2.refund.id, {
      outcome: "CONFIRMED",
      gatewayRefundRef: "gw_inv_ok_02",
      verifiedAmount: 1_000_000,
      verifiedCurrency: "IRR",
      note: "verified settled in gateway dashboard receipt 02",
    });
    expect(invOk).toEqual({ status: "COMPLETED", outcome: "CONFIRMED", replay: false });
    expect(f.gateway.refundCalls.length).toBe(callsBefore2 + 1); // ZERO extra gateway sends
    expect(await ledgerCount()).toBe(l0 + 1); // exactly ONE ledger reversal

    // Replaying investigation or execution after COMPLETED is an idempotent no-op
    expect(await recordGatewayRefundInvestigation(bd(), adm("inv-2"), r2.refund.id, {
      outcome: "CONFIRMED",
      gatewayRefundRef: "gw_inv_ok_02",
      verifiedAmount: 1_000_000,
      note: "replay after completion check",
    })).toEqual({ status: "COMPLETED", outcome: "CONFIRMED", replay: true });
    expect(await ledgerCount()).toBe(l0 + 1);
    expect((await q("select 1 from audit_logs where action = 'orders.refund.investigation_recorded' and entity_id = $1", [r2.refund.id]))).toHaveLength(1);
    reset();
    await healthy();
  });
});
