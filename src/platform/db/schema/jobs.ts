import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * Operational background job scheduling, PostgreSQL lease locks, and append-only execution runs (ORD-1 / OPS-3).
 * No Redis or external scheduler: multiple workers coordinate safely with FOR UPDATE SKIP LOCKED on `operational_job_locks`.
 * Critical financial/security jobs carry `critical = true` and a DB CHECK forbidding `enabled = false`.
 */
const ts = (n: string) => timestamp(n, { withTimezone: true });

export const JOB_NAMES_SQL =
  "('OUTBOX_DISPATCH','EXPIRE_ORDERS','RELEASE_RESERVATIONS','VERIFY_PAYMENTS','SYNC_SUPPLIER_ORDERS','SYNC_SUPPLIER_CATALOG','RECONCILE_REFUNDS','DAILY_RECONCILIATION','EXPIRE_CODES','DISPATCH_NOTIFICATIONS')";

export const operationalJobLocks = pgTable(
  "operational_job_locks",
  {
    jobName: text("job_name").primaryKey(),
    critical: boolean("critical").notNull().default(true),
    enabled: boolean("enabled").notNull().default(true),
    intervalSeconds: integer("interval_seconds").notNull(),
    leaseOwner: text("lease_owner"),
    leaseUntil: ts("lease_until"),
    lastRunId: uuid("last_run_id"),
    lastStartedAt: ts("last_started_at"),
    lastFinishedAt: ts("last_finished_at"),
    lastStatus: text("last_status"),
    lastErrorCode: text("last_error_code"),
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    updatedAt: ts("updated_at").notNull(),
  },
  (t) => [
    check("operational_job_locks_name", sql`${t.jobName} in ${sql.raw(JOB_NAMES_SQL)}`),
    check("operational_job_locks_critical_enabled", sql`not ${t.critical} or ${t.enabled} = true`),
    check("operational_job_locks_interval", sql`${t.intervalSeconds} between 5 and 86400`),
    check("operational_job_locks_status", sql`${t.lastStatus} is null or ${t.lastStatus} in ('RUNNING','SUCCEEDED','FAILED','SKIPPED')`),
    check("operational_job_locks_failures", sql`${t.consecutiveFailures} >= 0`),
    check("operational_job_locks_lease_pair", sql`(${t.leaseOwner} is null) = (${t.leaseUntil} is null)`),
  ],
);

export const operationalJobRuns = pgTable(
  "operational_job_runs",
  {
    id: uuid("id").primaryKey(),
    jobName: text("job_name").notNull(),
    trigger: text("trigger").notNull(),
    triggeredBy: text("triggered_by").notNull(),
    status: text("status").notNull(),
    processedCount: integer("processed_count").notNull().default(0),
    detail: jsonb("detail").notNull().default(sql`'{}'::jsonb`),
    errorCode: text("error_code"),
    startedAt: ts("started_at").notNull(),
    finishedAt: ts("finished_at"),
  },
  (t) => [
    check("operational_job_runs_name", sql`${t.jobName} in ${sql.raw(JOB_NAMES_SQL)}`),
    check("operational_job_runs_trigger", sql`${t.trigger} in ('SCHEDULED','MANUAL')`),
    check("operational_job_runs_status", sql`${t.status} in ('RUNNING','SUCCEEDED','FAILED','SKIPPED')`),
    check("operational_job_runs_processed", sql`${t.processedCount} >= 0`),
    check("operational_job_runs_detail_obj", sql`jsonb_typeof(${t.detail}) = 'object' and pg_column_size(${t.detail}) <= 8192`),
    index("operational_job_runs_job_started_idx").on(t.jobName, t.startedAt),
  ],
);
