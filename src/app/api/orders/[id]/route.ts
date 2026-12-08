import { listDeliveriesForUser } from "@/modules/fulfillment";
import { getOrder, unitRef } from "@/modules/orders";
import { DomainError } from "@/platform/errors";
import { handleApiRoute, jsonResponse, requireCustomer } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const customer = await requireCustomer(req, rt);
    const { id } = await ctx.params;
    const order = await getOrder(rt.db, customer.userId, id);
    if (!order) throw new DomainError("ORDER_NOT_FOUND", "order not found");
    const refs = order.items.flatMap((it) => Array.from({ length: it.quantity }, (_, k) => unitRef(it.id, k + 1)));
    const deliveries = await listDeliveriesForUser(rt.db, customer.userId, refs);
    return jsonResponse({ order, deliveries });
  });
}
