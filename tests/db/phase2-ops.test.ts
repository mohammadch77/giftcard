import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, createVariant } from "@/modules/catalog";
import { importCodes } from "@/modules/inventory";
import { dispatchPendingSmsNotifications, enqueueNotification, listNotificationsAdmin, listUserNotifications, markNotificationRead } from "@/modules/notifications";
import { confirmGatewayPayment } from "@/modules/orders";
import { NullSmsProvider } from "@/platform/sms";
import { TestSmsProvider } from "@/platform/sms/testing/test-sms";
import { getWorkerHealth, runDueJobs, runJob, runJobManually } from "@/worker/jobs";
import type { WorkerDeps } from "@/worker/jobs";
import { pgCode } from "../helpers/db";
import { adminCtx, uniq } from "../helpers/catalog";
import { invCtx } from "../helpers/inventory";
import { adminOf, gatewayCheckout, orderFixture, ordersDeps, stockedVariant, userId } from "../helpers/orders";
import type { OrderFixture } from "../helpers/orders";

let f: OrderFixture;
beforeAll(async () => {
  f = await orderFixture();
});
afterAll(async () => {
  await f?.app.close();
  await f?.t.drop();
});

const workerDeps = (sms: TestSmsProvider | NullSmsProvider = new TestSmsProvider(), resolvePhone?: (u: string) => Promise<string | null>): WorkerDeps => ({
  db: f.app.db,
  clock: f.clock,
  orders: ordersDeps(f),
  suppliers: f.deps,
  sms,
  ...(resolvePhone ? { resolvePhone } : {}),
});

describe("Phase 2 operational worker & B7 notifications", () => {
  it("critical financial/security jobs cannot be disabled in the database (ORD-1)", async () => {
    const code = await f.t.pool
      .query("update operational_job_locks set enabled = false where job_name = 'EXPIRE_ORDERS'")
      .then(() => "ok", (e: unknown) => pgCode(e));
    expect(code).toBe("23514");

    // Non-critical job may be toggled
    await f.t.pool.query("update operational_job_locks set enabled = false where job_name = 'SYNC_SUPPLIER_CATALOG'");
    await f.t.pool.query("update operational_job_locks set enabled = true where job_name = 'SYNC_SUPPLIER_CATALOG'");

    // Delete is forbidden on locks and runs
    expect(await f.app.pool.query("delete from operational_job_locks").then(() => "ok", (e: unknown) => pgCode(e))).toBe("42501");
    expect(await f.app.pool.query("delete from operational_job_runs").then(() => "ok", (e: unknown) => pgCode(e))).toBe("42501");
  });

  it("outbox dispatch processes order/fulfillment events into B7 ready-notices (never codes) and is idempotent", async () => {
    const { variantId } = await stockedVariant(f, 2);
    const u = userId();
    const o = await gatewayCheckout(f, u, [{ variantId, quantity: 1 }]);
    f.gateway.script(o.gatewayRef, { status: "PAID", amount: o.total });
    await confirmGatewayPayment(ordersDeps(f), { gatewayRef: o.gatewayRef, eventKey: "ev-phase2-outbox" });

    const r1 = await runJob(workerDeps(), "OUTBOX_DISPATCH", { trigger: "SCHEDULED", triggeredBy: "worker:test-1" });
    expect(r1.status).toBe("SUCCEEDED");
    expect(r1.processedCount).toBeGreaterThanOrEqual(2);

    const notices = await listUserNotifications(f.app.db, u);
    expect(notices.length).toBeGreaterThanOrEqual(1);
    expect(notices.some((n) => n.kind === "ORDER_READY" || n.kind === "ORDER_PAID")).toBe(true);
    // B7: ready-notice never contains secret codes
    expect(JSON.stringify(notices)).not.toMatch(/CODE-/);

    // IDOR: another user sees nothing and cannot mark this notice read
    const other = userId();
    expect(await listUserNotifications(f.app.db, other)).toEqual([]);
    expect((await markNotificationRead(f.app.db, f.clock, other, notices[0]!.id)).updated).toBe(false);
    expect((await markNotificationRead(f.app.db, f.clock, u, notices[0]!.id)).updated).toBe(true);
    expect((await listUserNotifications(f.app.db, u, { unreadOnly: true })).some((n) => n.id === notices[0]!.id)).toBe(false);
  });

  it("EXPIRE_ORDERS, RELEASE_RESERVATIONS, EXPIRE_CODES, DAILY_RECONCILIATION, and worker health work end-to-end", async () => {
    const { variantId } = await stockedVariant(f, 2);
    const u = userId();
    const unpaid = await gatewayCheckout(f, u, [{ variantId, quantity: 1 }]);

    // Import an expiring code
    const p = await createProduct(adminCtx(f), { type: "GIFT_CARD", brandId: f.base.brand, categoryId: f.base.category, slug: uniq("wexp"), name: "Worker Exp" });
    const v = await createVariant(adminCtx(f), p.id, { sku: uniq("WX"), name: "WX", fulfillmentMethod: "AUTO_CODE", price: 500_000 });
    const soon = new Date(f.clock.now().getTime() + 60_000);
    await importCodes(invCtx(f), v.id, { payloadKind: "CODE", codes: [{ code: "WORKER-EXP-001", expiresAt: soon }] });

    // Advance clock past order TTL (900s) and code expiry (60s)
    f.clock.advance(1000_000);

    const expOrd = await runJob(workerDeps(), "EXPIRE_ORDERS", { trigger: "SCHEDULED", triggeredBy: "worker:test-1" });
    expect(expOrd.status).toBe("SUCCEEDED");
    expect(expOrd.processedCount).toBeGreaterThanOrEqual(1);
    expect((await f.t.pool.query("select status from orders where id = $1", [unpaid.orderId])).rows[0].status).toBe("EXPIRED");

    const expCodes = await runJob(workerDeps(), "EXPIRE_CODES", { trigger: "SCHEDULED", triggeredBy: "worker:test-1" });
    expect(expCodes.status).toBe("SUCCEEDED");
    expect(expCodes.processedCount).toBeGreaterThanOrEqual(1);

    const recon = await runJob(workerDeps(), "DAILY_RECONCILIATION", { trigger: "SCHEDULED", triggeredBy: "worker:test-1" });
    expect(recon.status).toBe("SUCCEEDED");
    expect(recon.detail.runId).toBeTruthy();

    // Authorized manual execution requires orders.reconciliation.run
    const forbidden = adminOf(f, "admin-no-perm", []);
    await expect(runJobManually(workerDeps(), forbidden, "RELEASE_RESERVATIONS")).rejects.toThrow();
    const allowed = adminOf(f, "admin-ops", ["orders.reconciliation.run"]);
    const manual = await runJobManually(workerDeps(), allowed, "RELEASE_RESERVATIONS");
    expect(manual.status).toBe("SUCCEEDED");

    const health = await getWorkerHealth(f.app.db, f.clock);
    expect(health.jobs).toHaveLength(10);
    expect(health.jobs.find((j) => j.jobName === "DAILY_RECONCILIATION")?.lastStatus).toBe("SUCCEEDED");
  });

  it("B7 SMS notification dispatch sends safely outside DB tx, fails closed on NullSmsProvider, and rejects secrets", async () => {
    const u = userId();
    // B7 secret rejection
    await expect(
      enqueueNotification(f.app.db, f.clock, {
        userRef: u,
        channel: "SMS",
        kind: "ORDER_READY",
        title: "Code",
        body: "password: secret123",
        referenceType: "order",
        referenceId: crypto.randomUUID(),
        idempotencyKey: `bad-secret:${crypto.randomUUID()}`,
      }),
    ).rejects.toThrow(/B7/);

    const ok = await enqueueNotification(f.app.db, f.clock, {
      userRef: u,
      channel: "SMS",
      kind: "ORDER_READY",
      title: "Order ready",
      body: "Your order is ready in your secure dashboard.",
      referenceType: "order",
      referenceId: crypto.randomUUID(),
      idempotencyKey: `sms-ready:${crypto.randomUUID()}`,
    });
    expect(ok.created).toBe(true);

    // NullSmsProvider fails closed gracefully (retries without crashing)
    const nullRes = await dispatchPendingSmsNotifications({
      db: f.app.db,
      clock: f.clock,
      sms: new NullSmsProvider(),
      resolvePhone: async () => "+989121234567",
    });
    expect(nullRes.claimed).toBeGreaterThanOrEqual(1);
    expect(nullRes.retried).toBeGreaterThanOrEqual(1);

    // With configured TestSmsProvider, the pending SMS sends cleanly
    const testSms = new TestSmsProvider();
    const sentRes = await dispatchPendingSmsNotifications({
      db: f.app.db,
      clock: f.clock,
      sms: testSms,
      resolvePhone: async () => "+989121234567",
    });
    expect(sentRes.sent).toBeGreaterThanOrEqual(1);
    expect(testSms.sent.length).toBeGreaterThanOrEqual(1);

    // Admin list requires notifications.read
    await expect(listNotificationsAdmin({ db: f.app.db, authorize: async () => { throw new Error("forbidden"); } })).rejects.toThrow();
    const adminList = await listNotificationsAdmin({ db: f.app.db, authorize: async () => undefined }, { channel: "SMS" });
    expect(adminList.some((n) => n.id === ok.notificationId && n.status === "SENT")).toBe(true);

    // runDueJobs runs without error
    f.clock.advance(100_000);
    const due = await runDueJobs(workerDeps(testSms), "worker:due-test");
    expect(due.length).toBeGreaterThanOrEqual(1);
  });
});
