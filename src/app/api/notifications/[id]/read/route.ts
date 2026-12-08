import { markNotificationRead } from "@/modules/notifications";
import { handleApiRoute, jsonResponse, requireCustomer } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const customer = await requireCustomer(req, rt);
    const { id } = await ctx.params;
    const result = await markNotificationRead(rt.db, rt.clock, customer.userId, id);
    return jsonResponse(result);
  });
}
