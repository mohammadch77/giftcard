import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");

describe("Phase 2 operational layer: architecture & safety invariants", () => {
  it("worker uses PostgreSQL lease locks and never blind-resends refunds or supplier orders", () => {
    const jobs = read("src/worker/jobs.ts");
    expect(jobs).toContain("for update skip locked");
    expect(jobs).toContain("reconcileSupplierOrder");
    expect(jobs).not.toContain("submitSupplierOrder");
    expect(jobs).toContain("externalOutcome !== \"UNKNOWN\" && r.externalOutcome !== \"ACCEPTED\"");
    expect(jobs).toContain("listAgedUnresolvedOrders");
  });

  it("0032/0033 enforce critical jobs cannot be disabled and register grants for all new tables", () => {
    const tSql = read("db/migrations/0032_phase2_ops_notifications_tables.sql");
    const gSql = read("db/migrations/0033_phase2_ops_notifications_guards.sql");
    expect(tSql).toContain("operational_job_locks_critical_enabled");
    expect(tSql).toContain("notifications_no_secret_labels");
    expect(gSql).toContain("platform_register_grants('operational_job_locks'");
    expect(gSql).toContain("platform_register_grants('operational_job_runs'");
    expect(gSql).toContain("platform_register_grants('notifications'");
  });

  it("notifications SMS dispatch runs strictly outside DB transactions", () => {
    const src = read("src/modules/notifications/application/notifications.ts");
    expect(src).toContain("for update skip locked");
    expect(src).toContain("deps.sms.send");
    // Ensure sms.send appears after the claim transaction closes, not inside withTransaction
    const txClose = src.indexOf("return rows;\n  });");
    const smsSend = src.indexOf("deps.sms.send");
    expect(txClose).toBeGreaterThan(0);
    expect(smsSend).toBeGreaterThan(txClose);
  });
});
