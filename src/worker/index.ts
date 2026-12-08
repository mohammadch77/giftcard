import { randomBytes } from "node:crypto";
import { loadOrderPostingPolicy } from "@/modules/orders";
import { systemClock } from "@/platform/clock";
import { createKeyProvider, createPaymentGateway, createSmsProvider, createSupplierAdapters } from "@/platform/composition";
import { loadEnv } from "@/platform/config";
import { createDatabase } from "@/platform/db";
import { configureLogger, getLogger } from "@/platform/logging";
import { JOB_SPECS, runDueJobs } from "./jobs";
import type { WorkerDeps } from "./jobs";

/**
 * Operational worker process (ORD-1 / OPS-3).
 * PostgreSQL-backed outbox dispatcher + periodic job runner with FOR UPDATE SKIP LOCKED leases.
 * No Redis or external scheduler. Safe to run multiple instances concurrently.
 */
async function main(): Promise<void> {
  const env = loadEnv();
  configureLogger({ level: env.LOG_LEVEL });
  const log = getLogger();
  const handle = createDatabase(env.DATABASE_URL, 4);
  const workerId = `worker:${process.pid}:${randomBytes(4).toString("hex")}`;
  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => (stopping = true));

  const keys = createKeyProvider(env);
  const sms = createSmsProvider(env);
  const gateway = createPaymentGateway(env);
  const adapters = createSupplierAdapters(env);

  log.info("worker started", {
    workerId,
    nodeEnv: env.NODE_ENV,
    jobs: JOB_SPECS.length,
    gateway: gateway.key,
    sms: sms.kind,
  });

  try {
    while (!stopping) {
      const policy = await loadOrderPostingPolicy(handle.db);
      const deps: WorkerDeps = {
        db: handle.db,
        clock: systemClock,
        orders: { db: handle.db, clock: systemClock, gateway, policy },
        suppliers: { clock: systemClock, keys, adapters },
        sms,
        outboxBatchSize: env.OUTBOX_BATCH_SIZE,
      };
      const outcomes = await runDueJobs(deps, workerId);
      for (const o of outcomes) {
        if (o.status === "FAILED") {
          log.error("worker job failed", { workerId, job: o.jobName, errorCode: o.errorCode });
        } else if (o.status === "SUCCEEDED" && o.processedCount > 0) {
          log.info("worker job completed", { workerId, job: o.jobName, processed: o.processedCount });
        }
      }
      await new Promise((resolve) => setTimeout(resolve, env.OUTBOX_POLL_INTERVAL_MS));
    }
  } finally {
    await handle.close();
    log.info("worker stopped", { workerId });
  }
}

/** Non-sensitive classification only (class name + SQLSTATE if any); never the message or query text. */
function classify(error: unknown): string {
  const e = error as { name?: string; code?: string; cause?: { code?: string } };
  return [e?.name ?? "error", e?.cause?.code ?? e?.code].filter(Boolean).join(":");
}

main().catch((error: unknown) => {
  getLogger().error("worker fatal", { error: classify(error) });
  process.exit(1);
});
