import { listTasksAdmin } from "@/modules/fulfillment";
import type { TaskStatus } from "@/modules/fulfillment";
import { buildAdminContexts, handleApiRoute, jsonResponse, parsePagination, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const VALID_STATUSES: readonly TaskStatus[] = ["PENDING", "PROCESSING", "COMPLETED", "FAILED", "CANCELLED"];

export async function GET(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "fulfillment.tasks.read");
    const admin = buildAdminContexts(actor, rt);
    const url = new URL(req.url);
    const { limit } = parsePagination(url, 50, 200);
    const rawStatus = url.searchParams.get("status")?.trim() as TaskStatus | undefined;
    const status = rawStatus && VALID_STATUSES.includes(rawStatus) ? rawStatus : undefined;
    const tasks = await listTasksAdmin(admin.fulfillment, { ...(status ? { status } : {}), limit });
    return jsonResponse({ tasks });
  });
}
