import { listOrdersForUser } from "@/modules/orders";
import { handleApiRoute, jsonResponse, parsePagination, requireCustomer } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const customer = await requireCustomer(req, rt);
    const { limit } = parsePagination(new URL(req.url), 25, 100);
    const orders = await listOrdersForUser(rt.db, customer.userId, { limit });
    return jsonResponse({ orders });
  });
}
