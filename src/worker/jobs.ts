import { sql } from "drizzle-orm";
import type { AuditActor } from "@/modules/audit";
import { expireDueCodes, sweepExpired } from "@/modules/inventory";
import { buildOrderNotice, dispatchPendingSmsNotifications, enqueueNotification } from "@/modules/notifications";
import {
  confirmGatewayPayment,
  executeRefund,
  expireStale,
  getOrderAdmin,
  listRefunds,
  runReconciliation,
  syncFulfillment,
} from "@/modules/orders";
import type { OrdersDeps } from "@/modules/orders";
import { findPaymentByGatewayRef, listVerificationDue } from "@/modules/payments";
import {
  listAgedUnresolvedOrders,
  listSuppliers,
  reconcileSupplierOrder,
  sweepStuckSubmissions,
  syncSupplierProducts,
} from "@/modules/suppliers";
import type { SupplierDeps } from "@/modules/suppliers";
import { completeTopUp } from "@/modules/wallet";
import type { Clock } from "@/platform/clock";
import type { Database } from "@/platform/db";
import { withTransaction } from "@/platform/db";
import { DomainError, isDomainError } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { idempotentHandler, outboxStats, runOutboxOnce } from "@/platform/outbox";
import type { OutboxRegistry } from "@/platform/outbox";
import type { SmsProvider } from "@/platform/sms";

export const JOB_NAMES = [
  "OUTBOX_DISPATCH",
  "EXPIRE_ORDERS",
  "RELEASE_RESERVATIONS",
  "VERIFY_PAYMENTS",
  "SYNC_SUPPLIER_ORDERS",
  "SYNC_SUPPLIER_CATALOG",
  "RECONCILE_REFUNDS",
  "DAILY_RECONCILIATION",
  "EXPIRE_CODES",
  "DISPATCH_NOTIFICATIONS",
] as const;
export type JobName = (typeof JOB_NAMES)[number];

export interface JobSpec {
  readonly name: JobName;
  readonly critical: boolean;
  readonly defaultIntervalSeconds: number;
  readonly leaseSeconds: number;
  readonly description: string;
}

/**
 * ORD-1 / OPS-3 operational jobs.
 * Critical financial/security jobs CANNOT be disabled (also enforced by DB CHECK `operational_job_locks_critical_enabled`).
 */
export const JOB_SPECS: readonly JobSpec[] = [
  { name: "OUTBOX_DISPATCH", critical: true, defaultIntervalSeconds: 5, leaseSeconds: 60, description: "Process transactional outbox events" },
  { name: "EXPIRE_ORDERS", critical: true, defaultIntervalSeconds: 60, leaseSeconds: 120, description: "Expire unpaid orders past reservation TTL" },
  { name: "RELEASE_RESERVATIONS", critical: true, defaultIntervalSeconds: 60, leaseSeconds: 120, description: "Sweep lapsed inventory reservations" },
  { name: "VERIFY_PAYMENTS", critical: true, defaultIntervalSeconds: 60, leaseSeconds: 180, description: "Retry due server-to-server payment verifications" },
  { name: "SYNC_SUPPLIER_ORDERS", critical: true, defaultIntervalSeconds: 120, leaseSeconds: 180, description: "Sweep stuck submissions and reconcile supplier order status (verify-only)" },
  { name: "SYNC_SUPPLIER_CATALOG", critical: false, defaultIntervalSeconds: 900, leaseSeconds: 300, description: "Sync active supplier stock and cost feeds" },
  { name: "RECONCILE_REFUNDS", critical: true, defaultIntervalSeconds: 180, leaseSeconds: 180, description: "Reconcile PROCESSING gateway refunds (verify-only, never blind resend)" },
  { name: "DAILY_RECONCILIATION", critical: true, defaultIntervalSeconds: 86400, leaseSeconds: 600, description: "Run read-only ledger/inventory/order/supplier integrity reconciliation (OPS-3)" },
  { name: "EXPIRE_CODES", critical: true, defaultIntervalSeconds: 300, leaseSeconds: 180, description: "Mark due unsold digital codes as EXPIRED (OPS-2)" },
  { name: "DISPATCH_NOTIFICATIONS", critical: false, defaultIntervalSeconds: 30, leaseSeconds: 120, description: "Deliver pending B7 ready-notice SMS notifications" },
];

export interface WorkerDeps {
  db: Database;
  clock: Clock;
  orders: OrdersDeps;
  suppliers?: SupplierDeps;
  sms: SmsProvider;
  /** Optional phone resolver for SMS ready-notices; returns null when unavailable. */
  resolvePhone?: (userRef: string) => Promise<string | null>;
  outboxBatchSize?: number;
}

const iso = (d: Date): string => d.toISOString();
const toDate = (v: Date | string | null): Date | null =>
  v === null ? null : v instanceof Date ? v : new Date(v.replace(" ", "T").replace(/(\.\d{3})\d*/, "$1").replace(/([+-]\d{2})$/, "$1:00"));

function classifyError(error: unknown): string {
  if (isDomainError(error)) return `DomainError:${error.code}`;
  const pg = (error as { code?: string; cause?: { code?: string } })?.cause?.code ?? (error as { code?: string })?.code;
  if (pg) return `PgError:${pg}`;
  if (error instanceof Error) return `Error:${error.name}`.slice(0, 80);
  return "UnknownError";
}

const SYSTEM_ADMIN_READ = (db: Database) => ({
  db,
  authorize: async () => undefined,
});

const SYSTEM_OPS_ACTOR: AuditActor = { type: "WORKER", id: "worker:ops" };

/**
 * Build the complete transactional outbox handler registry.
 * Every handler is idempotent (at-least-once safe) and NEVER puts secrets/codes into notifications (B7).
 */
export function buildOutboxRegistry(deps: WorkerDeps): OutboxRegistry {
  const map = new Map<string, ReturnType<typeof idempotentHandler>>();

  const sendOrderNotice = async (
    orderId: string,
    kind: "ORDER_PAID" | "ORDER_READY" | "ORDER_CANCELLED" | "ORDER_EXPIRED" | "ORDER_ON_HOLD" | "REFUND_COMPLETED",
    keySuffix: string,
  ): Promise<void> => {
    try {
      const order = await getOrderAdmin(SYSTEM_ADMIN_READ(deps.db), orderId);
      const notice = buildOrderNotice(kind, order.number);
      await enqueueNotification(deps.db, deps.clock, {
        userRef: order.userRef,
        channel: "IN_APP",
        kind,
        title: notice.title,
        body: notice.body,
        referenceType: "order",
        referenceId: order.id,
        idempotencyKey: `notice:${kind.toLowerCase()}:${order.id}:${keySuffix}`,
      });
    } catch (e) {
      if (isDomainError(e) && e.code === "ORDER_NOT_FOUND") return;
      throw e;
    }
  };

  map.set(
    "fulfillment.delivered",
    idempotentHandler(deps.db, "worker.fulfillment.delivered", async (_tx, event) => {
      const p = event.payload as { orderRef?: string; orderItemRef?: string; userRef?: string } | null;
      if (p?.orderRef) {
        await syncFulfillment(deps.orders, p.orderRef);
        await sendOrderNotice(p.orderRef, "ORDER_READY", `ev-${event.id}`);
      }
    }),
  );

  map.set(
    "order.created",
    idempotentHandler(deps.db, "worker.order.created", async () => {
      // Order creation is acknowledged; customer notice is sent on payment or expiry.
    }),
  );

  map.set(
    "order.paid",
    idempotentHandler(deps.db, "worker.order.paid", async (_tx, event) => {
      const p = event.payload as { orderId?: string } | null;
      if (p?.orderId) await sendOrderNotice(p.orderId, "ORDER_PAID", `ev-${event.id}`);
    }),
  );

  map.set(
    "order.completed",
    idempotentHandler(deps.db, "worker.order.completed", async (_tx, event) => {
      const p = event.payload as { orderId?: string } | null;
      if (p?.orderId) await sendOrderNotice(p.orderId, "ORDER_READY", "completed");
    }),
  );

  map.set(
    "order.cancelled",
    idempotentHandler(deps.db, "worker.order.cancelled", async (_tx, event) => {
      const p = event.payload as { orderId?: string } | null;
      if (p?.orderId) await sendOrderNotice(p.orderId, "ORDER_CANCELLED", `ev-${event.id}`);
    }),
  );

  map.set(
    "order.expired",
    idempotentHandler(deps.db, "worker.order.expired", async (_tx, event) => {
      const p = event.payload as { orderId?: string } | null;
      if (p?.orderId) await sendOrderNotice(p.orderId, "ORDER_EXPIRED", `ev-${event.id}`);
    }),
  );

  map.set(
    "order.on_hold",
    idempotentHandler(deps.db, "worker.order.on_hold", async (_tx, event) => {
      const p = event.payload as { orderId?: string } | null;
      if (p?.orderId) await sendOrderNotice(p.orderId, "ORDER_ON_HOLD", `ev-${event.id}`);
    }),
  );

  map.set(
    "order.refunded",
    idempotentHandler(deps.db, "worker.order.refunded", async (_tx, event) => {
      const p = event.payload as { orderId?: string } | null;
      if (p?.orderId) await sendOrderNotice(p.orderId, "REFUND_COMPLETED", `ev-${event.id}`);
    }),
  );

  // Acknowledge platform/payment/identity operational events so they complete cleanly instead of dead-lettering.
  for (const evt of ["payment.succeeded", "payment.failed", "payment.needs_review", "identity.mfa_recovery.completed", "wallet.topup.completed"]) {
    map.set(
      evt,
      idempotentHandler(deps.db, `worker.${evt}`, async () => undefined),
    );
  }

  return map;
}

export interface JobRunOutcome {
  jobName: JobName;
  runId: string | null;
  status: "SUCCEEDED" | "FAILED" | "SKIPPED";
  processedCount: number;
  detail: Record<string, unknown>;
  errorCode: string | null;
}

async function executeJobBody(deps: WorkerDeps, jobName: JobName, workerId: string): Promise<{ processed: number; detail: Record<string, unknown> }> {
  switch (jobName) {
    case "OUTBOX_DISPATCH": {
      const registry = buildOutboxRegistry(deps);
      const s = await runOutboxOnce(deps.db, registry, {
        workerId,
        batchSize: deps.outboxBatchSize ?? 25,
        clock: deps.clock,
      });
      return { processed: s.done, detail: { ...s } };
    }
    case "EXPIRE_ORDERS": {
      const expired = await expireStale(deps.orders, { batchSize: 100 });
      return { processed: expired, detail: { expired } };
    }
    case "RELEASE_RESERVATIONS": {
      const released = await sweepExpired(deps.db, deps.clock, { batchSize: 100 });
      return { processed: released, detail: { released } };
    }
    case "VERIFY_PAYMENTS": {
      const dueRefs = await listVerificationDue(deps.db, deps.clock, { limit: 50 });
      let verified = 0;
      let errors = 0;
      for (const gatewayRef of dueRefs) {
        try {
          const payment = await findPaymentByGatewayRef(deps.db, deps.orders.gateway.key, gatewayRef);
          if (!payment) continue;
          const eventKey = `worker-verify:${gatewayRef}:${Math.floor(deps.clock.now().getTime() / 60_000)}`;
          if (payment.purpose === "WALLET_TOPUP") {
            await completeTopUp(deps.db, { gateway: deps.orders.gateway, clock: deps.clock }, { gatewayRef, eventKey });
          } else if (payment.purpose === "ORDER") {
            await confirmGatewayPayment(deps.orders, { gatewayRef, eventKey });
          }
          verified += 1;
        } catch {
          errors += 1;
        }
      }
      return { processed: verified, detail: { due: dueRefs.length, verified, errors } };
    }
    case "SYNC_SUPPLIER_ORDERS": {
      if (!deps.suppliers) return { processed: 0, detail: { skipped: "suppliers_not_wired" } };
      const swept = await sweepStuckSubmissions(deps.db, deps.clock, { batchSize: 100 });
      const aged = await listAgedUnresolvedOrders(deps.db, deps.clock, 30, 50);
      let reconciled = 0;
      let errors = 0;
      for (const row of aged) {
        try {
          // Verify-only reconciliation; NEVER blind-resubmits an ambiguous supplier order.
          await reconcileSupplierOrder(deps.db, deps.suppliers, row.id);
          reconciled += 1;
        } catch {
          errors += 1;
        }
      }
      return { processed: swept + reconciled, detail: { swept, aged: aged.length, reconciled, errors } };
    }
    case "SYNC_SUPPLIER_CATALOG": {
      if (!deps.suppliers) return { processed: 0, detail: { skipped: "suppliers_not_wired" } };
      const active = await listSuppliers(deps.db, { activeOnly: true, limit: 50 });
      let synced = 0;
      let errors = 0;
      for (const s of active) {
        try {
          await syncSupplierProducts(deps.db, deps.suppliers, SYSTEM_OPS_ACTOR, s.id);
          synced += 1;
        } catch {
          errors += 1;
        }
      }
      return { processed: synced, detail: { activeSuppliers: active.length, synced, errors } };
    }
    case "RECONCILE_REFUNDS": {
      const processing = await listRefunds(SYSTEM_ADMIN_READ(deps.db), { statuses: ["PROCESSING"], limit: 50 });
      let checked = 0;
      let completed = 0;
      let errors = 0;
      for (const r of processing) {
        if (r.destination !== "GATEWAY") continue;
        // B13 safety: only verify-only reconciliation on UNKNOWN/ACCEPTED gateway refunds (executeRefund never blind-resends).
        if (r.externalOutcome !== "UNKNOWN" && r.externalOutcome !== "ACCEPTED") continue;
        try {
          const res = await executeRefund(
            deps.orders,
            { actor: SYSTEM_OPS_ACTOR, authorize: async () => undefined },
            r.id,
          );
          checked += 1;
          if (res.status === "COMPLETED") completed += 1;
        } catch {
          errors += 1;
        }
      }
      return { processed: checked, detail: { processing: processing.length, checked, completed, errors } };
    }
    case "DAILY_RECONCILIATION": {
      const recon = await runReconciliation(
        deps.orders,
        { actor: SYSTEM_OPS_ACTOR, authorize: async () => undefined },
        {
          supplierUnresolved: (olderThanSeconds) => listAgedUnresolvedOrders(deps.db, deps.clock, olderThanSeconds, 100),
        },
      );
      return {
        processed: recon.findings.length,
        detail: {
          runId: recon.runId,
          findings: recon.findings.length,
          critical: recon.findings.filter((f) => f.severity === "CRITICAL").length,
        },
      };
    }
    case "EXPIRE_CODES": {
      const run = await expireDueCodes(deps.db, deps.clock, { batchSize: 500, actor: SYSTEM_OPS_ACTOR });
      return { processed: run.expired, detail: { expired: run.expired } };
    }
    case "DISPATCH_NOTIFICATIONS": {
      const summary = await dispatchPendingSmsNotifications({
        db: deps.db,
        clock: deps.clock,
        sms: deps.sms,
        resolvePhone: deps.resolvePhone ?? (async () => null),
      });
      return { processed: summary.sent, detail: { ...summary } };
    }
  }
}

/**
 * Acquire a PostgreSQL lease on `operational_job_locks`, run the job OUTSIDE any DB transaction,
 * and persist the append-only outcome in `operational_job_runs`. Multi-worker safe.
 */
export async function runJob(
  deps: WorkerDeps,
  jobName: JobName,
  opts: { trigger: "SCHEDULED" | "MANUAL"; triggeredBy: string },
): Promise<JobRunOutcome> {
  const spec = JOB_SPECS.find((s) => s.name === jobName);
  if (!spec) throw new DomainError("INVALID_ARGUMENT", `unknown operational job: ${jobName}`);

  const startedAt = deps.clock.now();
  const runId = uuidv7(deps.clock);
  const leaseUntil = new Date(startedAt.getTime() + spec.leaseSeconds * 1000);

  const acquired = await withTransaction(deps.db, async (tx) => {
    const row = (
      await tx.execute(
        sql`select job_name, enabled, lease_owner, lease_until from operational_job_locks
             where job_name = ${jobName} for update skip locked`,
      )
    ).rows[0] as { job_name: string; enabled: boolean; lease_owner: string | null; lease_until: Date | string | null } | undefined;

    if (!row) return false;
    if (!row.enabled && opts.trigger === "SCHEDULED") return false;
    const curLease = toDate(row.lease_until);
    if (row.lease_owner && curLease && curLease.getTime() > startedAt.getTime()) return false;

    await tx.execute(
      sql`update operational_job_locks
             set lease_owner = ${opts.triggeredBy}, lease_until = ${iso(leaseUntil)}::timestamptz,
                 last_run_id = ${runId}::uuid, last_started_at = ${iso(startedAt)}::timestamptz,
                 last_status = 'RUNNING', updated_at = ${iso(startedAt)}::timestamptz
           where job_name = ${jobName}`,
    );
    await tx.execute(
      sql`insert into operational_job_runs (id, job_name, trigger, triggered_by, status, processed_count, detail, started_at)
          values (${runId}::uuid, ${jobName}, ${opts.trigger}, ${opts.triggeredBy}, 'RUNNING', 0, '{}'::jsonb, ${iso(startedAt)}::timestamptz)`,
    );
    return true;
  });

  if (!acquired) {
    return { jobName, runId: null, status: "SKIPPED", processedCount: 0, detail: { reason: "lease_held_or_disabled" }, errorCode: null };
  }

  let status: "SUCCEEDED" | "FAILED" = "SUCCEEDED";
  let processed = 0;
  let detail: Record<string, unknown> = {};
  let errorCode: string | null = null;

  try {
    const res = await executeJobBody(deps, jobName, opts.triggeredBy);
    processed = res.processed;
    detail = res.detail;
  } catch (error) {
    status = "FAILED";
    errorCode = classifyError(error);
  }

  const finishedAt = deps.clock.now();
  await withTransaction(deps.db, async (tx) => {
    await tx.execute(
      sql`update operational_job_runs
             set status = ${status}, processed_count = ${processed}, detail = ${JSON.stringify(detail)}::jsonb,
                 error_code = ${errorCode}, finished_at = ${iso(finishedAt)}::timestamptz
           where id = ${runId}::uuid`,
    );
    await tx.execute(
      sql`update operational_job_locks
             set lease_owner = null, lease_until = null, last_finished_at = ${iso(finishedAt)}::timestamptz,
                 last_status = ${status}, last_error_code = ${errorCode},
                 consecutive_failures = case when ${status} = 'SUCCEEDED' then 0 else consecutive_failures + 1 end,
                 updated_at = ${iso(finishedAt)}::timestamptz
           where job_name = ${jobName}`,
    );
  });

  return { jobName, runId, status, processedCount: processed, detail, errorCode };
}

/** Run every enabled periodic job whose interval has elapsed. Safe across concurrent workers. */
export async function runDueJobs(deps: WorkerDeps, workerId: string): Promise<JobRunOutcome[]> {
  const now = deps.clock.now();
  const rows = (
    await deps.db.execute(
      sql`select job_name, interval_seconds, last_started_at, lease_until from operational_job_locks
           where enabled = true
             and (lease_until is null or lease_until <= ${iso(now)}::timestamptz)
             and (last_started_at is null or last_started_at + (interval_seconds || ' seconds')::interval <= ${iso(now)}::timestamptz)
           order by job_name`,
    )
  ).rows as { job_name: JobName }[];

  const outcomes: JobRunOutcome[] = [];
  for (const r of rows) {
    outcomes.push(await runJob(deps, r.job_name, { trigger: "SCHEDULED", triggeredBy: workerId }));
  }
  return outcomes;
}

export interface JobHealthItem {
  jobName: JobName;
  critical: boolean;
  enabled: boolean;
  intervalSeconds: number;
  leaseOwner: string | null;
  lastRunId: string | null;
  lastStartedAt: Date | null;
  lastFinishedAt: Date | null;
  lastStatus: string | null;
  lastErrorCode: string | null;
  consecutiveFailures: number;
}

export interface WorkerHealthSummary {
  jobs: JobHealthItem[];
  outbox: { dead: number; pending: number; oldestPendingSeconds: number };
}

/** Read-only operational health snapshot for admin monitoring (ORD-1). */
export async function getWorkerHealth(db: Database, clock: Clock): Promise<WorkerHealthSummary> {
  const rows = (
    await db.execute(
      sql`select job_name, critical, enabled, interval_seconds, lease_owner, last_run_id, last_started_at, last_finished_at, last_status, last_error_code, consecutive_failures
            from operational_job_locks order by job_name`,
    )
  ).rows as {
    job_name: JobName;
    critical: boolean;
    enabled: boolean;
    interval_seconds: number;
    lease_owner: string | null;
    last_run_id: string | null;
    last_started_at: Date | string | null;
    last_finished_at: Date | string | null;
    last_status: string | null;
    last_error_code: string | null;
    consecutive_failures: number;
  }[];

  return {
    jobs: rows.map((r) => ({
      jobName: r.job_name,
      critical: r.critical,
      enabled: r.enabled,
      intervalSeconds: Number(r.interval_seconds),
      leaseOwner: r.lease_owner,
      lastRunId: r.last_run_id,
      lastStartedAt: toDate(r.last_started_at),
      lastFinishedAt: toDate(r.last_finished_at),
      lastStatus: r.last_status,
      lastErrorCode: r.last_error_code,
      consecutiveFailures: Number(r.consecutive_failures),
    })),
    outbox: await outboxStats(db, clock),
  };
}

/** Authorized manual execution of a single operational job by an admin (requires orders.reconciliation.run). */
export async function runJobManually(
  deps: WorkerDeps,
  admin: { actor: AuditActor; authorize(permission: string): Promise<void> },
  jobName: JobName,
): Promise<JobRunOutcome> {
  await admin.authorize("orders.reconciliation.run");
  return runJob(deps, jobName, { trigger: "MANUAL", triggeredBy: `admin:${admin.actor.id}` });
}
