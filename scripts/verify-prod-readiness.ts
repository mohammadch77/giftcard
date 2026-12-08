import { sql } from "drizzle-orm";
import { getGameAccountClearance } from "../src/modules/catalog";
import { getActiveAccountingPolicy } from "../src/modules/ledger";
import { parseEnv } from "../src/platform/config/env";
import { createDatabase } from "../src/platform/db";

/**
 * Production pre-flight validator (Phase 6).
 * Checks:
 *  1. Strict environment validation (refuses dev/test providers in production).
 *  2. PostgreSQL connectivity & Asia/Tehran tzdata >= 2022b check (DW-1 / TZ-1: fixed +03:30 without DST).
 *  3. Operational job locks seeded and critical jobs enabled (ORD-1).
 *  4. Active D10 accounting policy gate status (reports blocker if still PROVISIONAL).
 *  5. B2-LEGAL game-account clearance status (reports blocker if not cleared).
 *
 * Usage: npm run ops:verify-prod
 */
async function main(): Promise<void> {
  const env = parseEnv(process.env);
  const handle = createDatabase(env.DATABASE_URL, 2);
  const blockers: string[] = [];

  try {
    // 1. Database connectivity
    await handle.db.execute(sql`select 1`);

    // 2. DW-1 / TZ-1: verify Asia/Tehran has NO DST shift in July 2026 (fixed +03:30 = +12600s)
    const tzRow = (
      await handle.db.execute(
        sql`select extract(timezone from timestamptz '2026-07-01 12:00:00+00' at time zone 'Asia/Tehran') as offset_check,
                   (timestamptz '2026-07-01 00:00:00+00' at time zone 'Asia/Tehran' - timestamp '2026-07-01 00:00:00') as diff`,
      )
    ).rows[0] as { diff: unknown };
    const diffStr = String(tzRow?.diff ?? "");
    if (!diffStr.includes("03:30")) {
      blockers.push(`TZ-1: PostgreSQL Asia/Tehran offset in summer is '${diffStr}' (expected 03:30 — upgrade tzdata >= 2022b)`);
    }

    // 3. Critical operational jobs
    const jobCount = Number(
      ((await handle.db.execute(sql`select count(*)::int as c from operational_job_locks where critical = true and enabled = true`)).rows[0] as { c: number }).c,
    );
    if (jobCount < 8) blockers.push(`ORD-1: expected >= 8 enabled critical operational jobs, found ${jobCount}`);

    // 4. D10 accounting policy gate
    const accounting = await getActiveAccountingPolicy(handle.db);
    if (!accounting.accountantApproved || accounting.status !== "APPROVED") {
      blockers.push(`D10: active accounting policy '${accounting.version}' is ${accounting.status} (accountant sign-off required before live sales)`);
    }

    // 5. B2-LEGAL clearance (informational blocker for game-account products)
    const legal = await getGameAccountClearance(handle.db);
    if (!legal.cleared) {
      blockers.push("B2-LEGAL: game-account publication is closed (legal counsel clearance not yet recorded)");
    }

    // 6. External providers in production
    if (env.KEY_PROVIDER === "none") blockers.push("D8: KEY_PROVIDER=none (production KMS/Secret Manager provider required)");
    if (env.SMS_PROVIDER === "none") blockers.push("X2: SMS_PROVIDER=none (production SMS provider required for OTP)");
    if (env.PAYMENT_GATEWAY === "none") blockers.push("X1: PAYMENT_GATEWAY=none (production payment gateway adapter required)");
    if (env.SUPPLIER_ADAPTERS === "none") blockers.push("X3: SUPPLIER_ADAPTERS=none (no live supplier adapter configured)");

    console.log(JSON.stringify({ ok: blockers.length === 0, nodeEnv: env.NODE_ENV, accountingPolicy: accounting.version, gameAccountCleared: legal.cleared, blockers }, null, 2));
    if (blockers.length > 0 && process.argv.includes("--strict")) {
      process.exit(1);
    }
  } finally {
    await handle.close();
  }
}

main().catch((e: unknown) => {
  console.error("prod readiness check failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
