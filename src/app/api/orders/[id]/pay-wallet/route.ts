import { payOrderWithWallet } from "@/modules/orders";
import { enforceRouteRateLimit, handleApiRoute, jsonResponse, requireCustomer } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    await enforceRouteRateLimit(rt, req, { scope: "orders.pay_wallet", limit: 20, windowSeconds: 300 });
    const customer = await requireCustomer(req, rt);
    const { id } = await ctx.params;
    const result = await payOrderWithWallet(await rt.getOrdersDeps(), { userId: customer.userId, orderId: id });
    return jsonResponse(result);
  });
}
