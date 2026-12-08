import { getRuntime } from "@/server/runtime";
import { jsonResponse } from "@/server/http";

export const dynamic = "force-dynamic";

/** Readiness probe: verifies PostgreSQL connectivity without exposing secrets or stack traces. */
export async function GET() {
  try {
    const rt = getRuntime();
    const dbReady = await rt.checkDatabaseReady();
    if (!dbReady) return jsonResponse({ status: "degraded", checks: { database: "down" } }, 503);
    return jsonResponse({ status: "ready", checks: { database: "up" } }, 200);
  } catch {
    return jsonResponse({ status: "not_ready", checks: { database: "unavailable" } }, 503);
  }
}
