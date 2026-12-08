import { z } from "zod";
import { DomainError } from "@/platform/errors";
import { JOB_NAMES, getWorkerHealth, runJobManually } from "@/worker/jobs";
import { buildAdminContexts, handleApiRoute, jsonResponse, readJsonBody, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const bodySchema = z.strictObject({ jobName: z.enum(JOB_NAMES) });

export async function GET(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    await requireStaff(req, rt, "orders.reconciliation.read");
    return jsonResponse({ health: await getWorkerHealth(rt.db, rt.clock) });
  });
}

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "orders.reconciliation.run");
    const admin = buildAdminContexts(actor, rt);
    const parsed = bodySchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("INVALID_ARGUMENT", "valid jobName is required");
    const outcome = await runJobManually(await rt.getWorkerDeps(), admin.refundAdmin, parsed.data.jobName);
    return jsonResponse({ outcome });
  });
}
