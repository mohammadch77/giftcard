import { listUserNotifications } from "@/modules/notifications";
import { handleApiRoute, jsonResponse, parsePagination, requireCustomer } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const customer = await requireCustomer(req, rt);
    const url = new URL(req.url);
    const { limit } = parsePagination(url, 30, 100);
    const unreadOnly = url.searchParams.get("unread") === "true";
    const notifications = await listUserNotifications(rt.db, customer.userId, { limit, unreadOnly });
    return jsonResponse({ notifications });
  });
}
