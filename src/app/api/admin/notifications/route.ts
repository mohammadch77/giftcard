import { listNotificationsAdmin } from "@/modules/notifications";
import { buildAdminContexts, handleApiRoute, jsonResponse, parsePagination, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "notifications.read");
    const admin = buildAdminContexts(actor, rt);
    const { limit } = parsePagination(new URL(req.url), 50, 200);
    const notifications = await listNotificationsAdmin(admin.notifications, { limit });
    return jsonResponse({ notifications });
  });
}
