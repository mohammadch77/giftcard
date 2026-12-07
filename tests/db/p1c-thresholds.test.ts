import { drizzle } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adjustStock } from "@/modules/inventory";
import { adminWalletCredit, ensureAccount, post, systemAccount, trialBalance, verifyIntegrity, walletAccount } from "@/modules/ledger";
import {
  approveRefund,
  checkout,
  decideRefundThresholdChange,
  getRefundThresholds,
  getRefundThresholdsAdmin,
  payOrderWithWallet,
  requestRefund,
  requestRefundThresholdChange,
} from "@/modules/orders";
import type { OrderSettingsAdmin, RefundAdmin } from "@/modules/orders";
import { TestBookingPolicy } from "@/modules/orders/testing/booking-policy";
import {
  decideAdjustment,
  decideAdjustmentThresholdChange,
  getAdjustmentThresholds,
  getAdjustmentThresholdsAdmin,
  requestAdjustment,
  requestAdjustmentThresholdChange,
} from "@/modules/wallet";
import { withTransaction } from "@/platform/db";
import { pgCode } from "../helpers/db";
import { sellableVariant } from "../helpers/inventory";
import { adminOf, orderFixture, ordersDeps, uniqKey, userId } from "../helpers/orders";
import type { OrderFixture } from "../helpers/orders";
import { payFixture, uid, walletCtx } from "../helpers/payments";
import type { PayFixture } from "../helpers/payments";

const code = async (p: Promise<unknown>) => { try { await p; } catch (e) { return (e as { code?: string }).code ?? "OTHER"; } return "NO_ERROR"; };

describe("B10: wallet adjustment approval thresholds — settings, bounds, two-person floor, tier-1/tier-2", () => {
  let f: PayFixture;
  beforeAll(async () => { f = await payFixture(); });
  afterAll(async () => { await f?.app.close(); await f?.t.drop(); });

  const q = async <T = Record<string, unknown>>(s: string, p: unknown[] = []) => (await f.t.pool.query(s, p)).rows as T[];
  const ownerSql = (s: string, p: unknown[] = []) => f.t.pool.query(s, p).then(() => "ok", (e: unknown) => pgCode(e));
  const appSql = (s: string, p: unknown[] = []) => f.app.pool.query(s, p).then(() => "ok", (e: unknown) => pgCode(e));

  it("seed v1 is fail-closed (requiresTier2AboveRial = 0, autoApprovalAllowed = false); no arbitrary production amounts invented", async () => {
    expect(await getAdjustmentThresholds(f.app.db)).toEqual({
      version: 1,
      values: { requiresTier2AboveRial: 0, autoApprovalAllowed: false },
      source: "SEED",
    });
    expect((await q("select status, approved_seq, auto_approval_allowed from wallet_adjustment_threshold_versions"))[0]).toEqual({
      status: "APPROVED",
      approved_seq: 1,
      auto_approval_allowed: false,
    });
  });

  it("permissions, validation, protection against weakening floor, two-person approval, stale guard, and audit integrity", async () => {
    const reqCtx = walletCtx(f, "req-1", ["wallet.settings.thresholds.request"]);
    const appCtx = walletCtx(f, "app-1", ["wallet.settings.thresholds.approve"]);
    const readCtx = walletCtx(f, "rdr-1", ["wallet.settings.thresholds.read"]);

    // Permission checks
    expect(await code(getAdjustmentThresholdsAdmin({ db: f.app.db, authorize: walletCtx(f, "x", []).authorize }))).toBe("AUTH_FORBIDDEN");
    expect((await getAdjustmentThresholdsAdmin({ db: f.app.db, authorize: readCtx.authorize })).version).toBe(1);
    expect(await code(requestAdjustmentThresholdChange(appCtx, { requiresTier2AboveRial: 500_000, reason: "wrong permission for request" }))).toBe("AUTH_FORBIDDEN");

    // Validation & anti-weakening checks
    for (const bad of [
      { requiresTier2AboveRial: -10, reason: "negative threshold amount" },
      { requiresTier2AboveRial: 15, reason: "not a multiple of ten rial" },
      { requiresTier2AboveRial: 100.5, reason: "fractional rial amount" },
      { requiresTier2AboveRial: 1_000_000_000_010, reason: "exceeds technical ceiling" },
      { requiresTier2AboveRial: 500_000, reason: "short" },
      { requiresTier2AboveRial: 0, reason: "equals currently active threshold" },
      { requiresTier2AboveRial: 500_000, autoApprovalAllowed: true as unknown as false, reason: "attempt to disable two-person floor" },
      { requiresTier2AboveRial: 500_000, extra: 1, reason: "unexpected unknown field" } as never,
    ]) {
      expect(await code(requestAdjustmentThresholdChange(reqCtx, bad)), JSON.stringify(bad)).toBe("SETTINGS_INVALID");
    }

    // Request does not take effect until second admin approves
    const r1 = await requestAdjustmentThresholdChange(reqCtx, { requiresTier2AboveRial: 1_000_000, reason: "raise tier-1 boundary for pilot" });
    expect(r1.baseVersion).toBe(1);
    expect((await getAdjustmentThresholds(f.app.db)).version).toBe(1);

    // Wrong permission or self-approval refused
    expect(await code(decideAdjustmentThresholdChange(reqCtx, r1.requestId, { approve: true, reason: "no approve perm" }))).toBe("AUTH_FORBIDDEN");
    expect(await code(decideAdjustmentThresholdChange(walletCtx(f, "req-1"), r1.requestId, { approve: true, reason: "self approval attempt" }))).toBe("SETTINGS_INVALID");

    // Competing request against v1 becomes stale after r1 is approved
    const r2 = await requestAdjustmentThresholdChange(walletCtx(f, "req-2"), { requiresTier2AboveRial: 2_000_000, reason: "competing threshold request" });
    expect(await decideAdjustmentThresholdChange(appCtx, r1.requestId, { approve: true, reason: "approved by second admin" })).toEqual({ status: "APPROVED", version: 2 });
    expect(await getAdjustmentThresholds(f.app.db)).toEqual({ version: 2, values: { requiresTier2AboveRial: 1_000_000, autoApprovalAllowed: false }, source: "ADMIN" });

    // Decided row cannot be re-decided; competing request is STALE
    expect(await code(decideAdjustmentThresholdChange(appCtx, r1.requestId, { approve: true, reason: "double decision" }))).toBe("SETTINGS_INVALID");
    expect(await code(decideAdjustmentThresholdChange(appCtx, r2.requestId, { approve: true, reason: "approve stale request" }))).toBe("SETTINGS_STALE");
    expect(await decideAdjustmentThresholdChange(appCtx, r2.requestId, { approve: false, reason: "superseded by version 2" })).toEqual({ status: "REJECTED" });

    // Audit trail records actor, reason, before, after
    const audits = await q("select action, actor_id, before, after, metadata from audit_logs where entity_id = $1 order by id", [r1.requestId]);
    expect(audits.map((a) => [a.action, a.actor_id])).toEqual([
      ["wallet.settings.thresholds_requested", "req-1"],
      ["wallet.settings.thresholds_approved", "app-1"],
    ]);
    expect(audits[1]!.before).toMatchObject({ version: 1, requiresTier2AboveRial: 0, autoApprovalAllowed: false });
    expect(audits[1]!.after).toMatchObject({ version: 2, requiresTier2AboveRial: 1_000_000, autoApprovalAllowed: false });
    expect(audits[0]!.metadata).toMatchObject({ reason: "raise tier-1 boundary for pilot", baseVersion: 1 });
  });

  it("enforces Tier-1 vs Tier-2 boundaries, preserves historical threshold_version/tier, and never allows self-approval", async () => {
    // Active threshold is now v2 (1,000,000 IRR) from the previous test
    const user = uid();
    const requester = walletCtx(f, "adj-req", ["wallet.adjust.request"]);
    const tier1Approver = walletCtx(f, "adj-t1", ["wallet.adjust.approve"]);
    const tier2Approver = walletCtx(f, "adj-t2", ["wallet.adjust.approve", "wallet.adjust.approve_tier2"]);

    // Exact boundary (1,000,000) -> TIER_1 (still requires second person, does NOT need approve_tier2)
    const eq = await requestAdjustment(requester, { userId: user, direction: "CREDIT", amount: 1_000_000, reason: "exact boundary adjustment test" });
    expect(eq).toMatchObject({ thresholdVersion: 2, tier: "TIER_1" });
    expect(await code(decideAdjustment(walletCtx(f, "adj-req"), eq.adjustmentId, { approve: true, reason: "self approval on tier 1" }))).toBe("WALLET_INVALID");
    expect(await decideAdjustment(tier1Approver, eq.adjustmentId, { approve: true, reason: "tier-1 second admin ok" })).toMatchObject({ status: "COMPLETED" });

    // Above boundary (1,000,010) -> TIER_2 (tier-1 approver refused; tier-2 approver succeeds)
    const above = await requestAdjustment(requester, { userId: user, direction: "CREDIT", amount: 1_000_010, reason: "above boundary adjustment test" });
    expect(above).toMatchObject({ thresholdVersion: 2, tier: "TIER_2" });
    expect(await code(decideAdjustment(tier1Approver, above.adjustmentId, { approve: true, reason: "tier-1 trying tier-2" }))).toBe("AUTH_FORBIDDEN");

    // Raise threshold to 5,000,000 AFTER `above` was requested -> historical request MUST KEEP tier = TIER_2 and threshold_version = 2!
    const raise = await requestAdjustmentThresholdChange(walletCtx(f, "req-3"), { requiresTier2AboveRial: 5_000_000, reason: "raise threshold after request" });
    await decideAdjustmentThresholdChange(walletCtx(f, "app-3"), raise.requestId, { approve: true, reason: "approve v3 threshold" });
    expect(await code(decideAdjustment(tier1Approver, above.adjustmentId, { approve: true, reason: "still tier-2 from v2" }))).toBe("AUTH_FORBIDDEN");
    expect(await decideAdjustment(tier2Approver, above.adjustmentId, { approve: true, reason: "tier-2 approves historical v2" })).toMatchObject({ status: "COMPLETED" });

    // Immutable columns on wallet_adjustments
    expect(await ownerSql("update wallet_adjustments set tier = 'TIER_1' where id = $1", [above.adjustmentId])).toBe("PI001");
    expect(await ownerSql("update wallet_adjustments set threshold_version = 3 where id = $1", [above.adjustmentId])).toBe("PI001");
    expect(await verifyIntegrity(f.app.db)).toEqual([]);
    expect((await trialBalance(f.app.db)).balanced).toBe(true);
  });

  it("DB constraints enforce auto_approval_allowed = false, two-person CHECK, immutability, stale guard, grants, and fail-closed on empty table", async () => {
    // Cannot insert auto_approval_allowed = true even as DB owner
    expect(
      await ownerSql(
        "insert into wallet_adjustment_threshold_versions (id, requires_tier2_above_rial, auto_approval_allowed, source, status, requested_by, reason, created_at) values (gen_random_uuid(), 1000, true, 'ADMIN', 'REQUESTED', 'x', 'try weaken floor', now())",
      ),
    ).toBe("23514");

    const { requestId } = await requestAdjustmentThresholdChange(walletCtx(f, "req-db"), { requiresTier2AboveRial: 2_500_000, reason: "database invariant probe" });
    const cur = (await getAdjustmentThresholds(f.app.db)).version;
    expect(await ownerSql("update wallet_adjustment_threshold_versions set status = 'APPROVED', approved_seq = $2, decided_by = requested_by, decided_at = now(), decision_reason = 'self approval' where id = $1", [requestId, cur + 1])).toBe("23514");
    expect(await ownerSql("update wallet_adjustment_threshold_versions set status = 'APPROVED', approved_seq = $2, decided_by = 'other', decided_at = now(), decision_reason = 'wrong seq' where id = $1", [requestId, cur + 5])).toBe("PO003");
    expect(await ownerSql("update wallet_adjustment_threshold_versions set requires_tier2_above_rial = 10 where id = $1", [requestId])).toBe("PI001");
    expect(await appSql("update wallet_adjustment_threshold_versions set requires_tier2_above_rial = 10 where id = $1", [requestId])).toBe("42501");
    expect(await appSql("delete from wallet_adjustment_threshold_versions")).toBe("42501");
    expect(await ownerSql("delete from wallet_adjustment_threshold_versions where id = $1", [requestId])).not.toBe("ok");

    await decideAdjustmentThresholdChange(walletCtx(f, "app-db"), requestId, { approve: false, reason: "cleanup probe" });
    expect(await appSql("update wallet_adjustment_threshold_versions set status = 'APPROVED' where id = $1", [requestId])).toBe("PO003");

    // Fail closed when no approved version can be read
    const c = await f.t.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      await c.query("delete from wallet_adjustment_threshold_versions");
      expect(await code(getAdjustmentThresholds(drizzle(c) as never))).toBe("WALLET_ADJUSTMENT_THRESHOLDS_NOT_CONFIGURED");
    } finally {
      await c.query("rollback");
      c.release();
    }
  });
});

describe("B10: refund approval thresholds — settings, bounds, two-person floor, tier-1/tier-2", () => {
  let f: OrderFixture;
  const booking = new TestBookingPolicy();
  beforeAll(async () => { f = await orderFixture(); });
  afterAll(async () => { await f?.app.close(); await f?.t.drop(); });

  const q = async <T = Record<string, unknown>>(s: string, p: unknown[] = []) => (await f.t.pool.query(s, p)).rows as T[];
  const ownerSql = (s: string, p: unknown[] = []) => f.t.pool.query(s, p).then(() => "ok", (e: unknown) => pgCode(e));
  const appSql = (s: string, p: unknown[] = []) => f.app.pool.query(s, p).then(() => "ok", (e: unknown) => pgCode(e));
  const bd = () => ordersDeps(f, { policy: booking });
  const adm = (id: string, allowed: "all" | string[] = "all"): RefundAdmin => adminOf(f, id, allowed);
  const sAdm = (id: string, allowed: "all" | string[] = "all"): OrderSettingsAdmin => ({ db: f.app.db, clock: f.clock, ...adminOf(f, id, allowed) });

  async function paidWalletOrder(qty = 1) {
    const user = userId();
    const actor = { type: "SYSTEM" as const, id: "system:test" };
    await withTransaction(f.app.db, async (tx) => {
      await ensureAccount(tx, walletAccount(user), actor);
      await ensureAccount(tx, systemAccount("ADJUSTMENT_EXPENSE"), actor);
      await post(tx, { kind: "ADMIN_ADJUSTMENT", idempotencyKey: `fund:${user}`, reference: { type: "user", id: user }, entries: adminWalletCredit({ userId: user, amount: 10_000_000 }), reason: "test funding", actor });
    });
    const v = await sellableVariant(f, "MANUAL");
    await adjustStock({ db: f.app.db, clock: f.clock, keys: f.keys, actor: { type: "ADMIN", id: "a" }, authorize: async () => undefined }, v, 20, "opening stock");
    const o = await checkout(bd(), { userId: user, paymentMethod: "WALLET", idempotencyKey: uniqKey(), lines: [{ variantId: v, quantity: qty }] });
    await payOrderWithWallet(bd(), { userId: user, orderId: o.orderId });
    return { user, orderId: o.orderId };
  }

  it("seed v1 is fail-closed (0 rial, autoApprovalAllowed = false); tier-1 approver cannot approve until threshold covers the amount", async () => {
    expect(await getRefundThresholds(f.app.db)).toEqual({
      version: 1,
      values: { requiresTier2AboveRial: 0, autoApprovalAllowed: false },
      source: "SEED",
    });

    const { orderId } = await paidWalletOrder(1); // 1,000,000 IRR
    const r = await requestRefund(bd(), { type: "ADMIN", ...adm("req-a") }, { orderId, destination: "WALLET", reasonCode: "CUSTOMER_REQUEST" });
    expect(r.refund).toMatchObject({ thresholdVersion: 1, tier: "TIER_2" });

    // Tier-1 only approver refused on TIER_2 refund
    const t1 = adm("approver-t1", ["orders.refunds.approve"]);
    expect(await code(approveRefund(bd(), t1, r.refund.id, { note: "trying without tier2 perm" }))).toBe("AUTH_FORBIDDEN");

    // Tier-2 approver succeeds (still enforces four-eyes)
    const t2Same = adm("req-a", ["orders.refunds.approve", "orders.refunds.approve_tier2"]);
    expect(await code(approveRefund(bd(), t2Same, r.refund.id, { note: "self approval attempt" }))).toBe("REFUND_INVALID");
    const t2 = adm("approver-t2", ["orders.refunds.approve", "orders.refunds.approve_tier2"]);
    expect(await approveRefund(bd(), t2, r.refund.id, { note: "approved by tier2 admin" })).toMatchObject({ status: "APPROVED", tier: "TIER_2" });
  });

  it("two-person threshold change activates v2, enforces Tier-1/Tier-2 boundary, rejects weakening floor, and enforces DB invariants", async () => {
    expect(await code(getRefundThresholdsAdmin({ db: f.app.db, authorize: adm("x", []).authorize }))).toBe("AUTH_FORBIDDEN");
    expect(await code(requestRefundThresholdChange(sAdm("req-1", ["orders.settings.thresholds.request"]), { requiresTier2AboveRial: 1_000_000, autoApprovalAllowed: true as unknown as false, reason: "try to disable floor" }))).toBe("SETTINGS_INVALID");

    const ch = await requestRefundThresholdChange(sAdm("req-1", ["orders.settings.thresholds.request"]), { requiresTier2AboveRial: 1_000_000, reason: "set refund tier-1 boundary" });
    expect(await code(decideRefundThresholdChange(sAdm("req-1"), ch.requestId, { approve: true, reason: "self approval attempt" }))).toBe("SETTINGS_INVALID");
    expect(await decideRefundThresholdChange(sAdm("app-1", ["orders.settings.thresholds.approve"]), ch.requestId, { approve: true, reason: "approved by second admin" })).toEqual({ status: "APPROVED", version: 2 });

    // 1,000,000 IRR (== threshold) -> TIER_1: approvable by Tier-1 approver (still two-person)
    const o1 = await paidWalletOrder(1);
    const r1 = await requestRefund(bd(), { type: "ADMIN", ...adm("req-r1") }, { orderId: o1.orderId, destination: "WALLET", reasonCode: "CUSTOMER_REQUEST" });
    expect(r1.refund).toMatchObject({ thresholdVersion: 2, tier: "TIER_1" });
    expect(await approveRefund(bd(), adm("app-t1", ["orders.refunds.approve"]), r1.refund.id, { note: "tier-1 refund approved" })).toMatchObject({ status: "APPROVED" });

    // 2,000,000 IRR (> threshold) -> TIER_2: requires orders.refunds.approve_tier2
    const o2 = await paidWalletOrder(2);
    const r2 = await requestRefund(bd(), { type: "ADMIN", ...adm("req-r2") }, { orderId: o2.orderId, destination: "WALLET", reasonCode: "CUSTOMER_REQUEST" });
    expect(r2.refund).toMatchObject({ thresholdVersion: 2, tier: "TIER_2" });
    expect(await code(approveRefund(bd(), adm("app-t1", ["orders.refunds.approve"]), r2.refund.id, { note: "tier-1 denied on tier-2" }))).toBe("AUTH_FORBIDDEN");
    expect(await approveRefund(bd(), adm("app-t2", ["orders.refunds.approve", "orders.refunds.approve_tier2"]), r2.refund.id, { note: "tier-2 refund approved" })).toMatchObject({ status: "APPROVED" });

    // DB invariants on refund_threshold_versions and refunds
    expect(await ownerSql("insert into refund_threshold_versions (id, requires_tier2_above_rial, auto_approval_allowed, source, status, requested_by, reason, created_at) values (gen_random_uuid(), 1000, true, 'ADMIN', 'REQUESTED', 'x', 'try weaken floor', now())")).toBe("23514");
    expect(await appSql("delete from refund_threshold_versions")).toBe("42501");
    expect(await ownerSql("update refunds set tier = 'TIER_1' where id = $1", [r2.refund.id])).toBe("PI001");
    expect(await ownerSql("update refunds set threshold_version = 99 where id = $1", [r2.refund.id])).toBe("PI001");

    const audits = await q("select action, actor_id from audit_logs where entity_id = $1 order by id", [ch.requestId]);
    expect(audits).toEqual([
      { action: "orders.settings.thresholds_requested", actor_id: "req-1" },
      { action: "orders.settings.thresholds_approved", actor_id: "app-1" },
    ]);
  });
});
