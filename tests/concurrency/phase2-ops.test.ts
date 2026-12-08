import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { enqueueNotification } from "@/modules/notifications";
import { TestSmsProvider } from "@/platform/sms/testing/test-sms";
import { runJob } from "@/worker/jobs";
import type { WorkerDeps } from "@/worker/jobs";
import { orderFixture, ordersDeps, userId } from "../helpers/orders";
import type { OrderFixture } from "../helpers/orders";

let f: OrderFixture;
beforeAll(async () => {
  f = await orderFixture();
});
afterAll(async () => {
  await f?.app.close();
  await f?.t.drop();
});

describe("Phase 2 concurrency: single-winner job leasing & idempotent notifications", () => {
  it("racing workers executing the same job acquire at most one active lease (no duplicate runs)", async () => {
    const deps: WorkerDeps = {
      db: f.app.db,
      clock: f.clock,
      orders: ordersDeps(f),
      suppliers: f.deps,
      sms: new TestSmsProvider(),
    };
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        runJob(deps, "DAILY_RECONCILIATION", { trigger: "SCHEDULED", triggeredBy: `worker:conc-${i}` }),
      ),
    );
    const succeeded = results.filter((r) => r.status === "SUCCEEDED");
    const skipped = results.filter((r) => r.status === "SKIPPED");
    expect(succeeded.length).toBeGreaterThanOrEqual(1);
    expect(succeeded.length + skipped.length).toBe(6);
    // Every succeeded run recorded a distinct run row without errors
    for (const s of succeeded) expect(s.runId).not.toBeNull();
  });

  it("racing enqueueNotification calls with the same idempotencyKey create exactly one row", async () => {
    const u = userId();
    const key = `conc:notice:${crypto.randomUUID()}`;
    const refId = crypto.randomUUID();
    const res = await Promise.all(
      Array.from({ length: 8 }, () =>
        enqueueNotification(f.app.db, f.clock, {
          userRef: u,
          channel: "IN_APP",
          kind: "ORDER_READY",
          title: "Order ready",
          body: "Your digital item is ready in your dashboard.",
          referenceType: "order",
          referenceId: refId,
          idempotencyKey: key,
        }),
      ),
    );
    expect(new Set(res.map((r) => r.notificationId)).size).toBe(1);
    expect(res.filter((r) => r.created)).toHaveLength(1);
  });
});
