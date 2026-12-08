import { z } from "zod";
import { cancelOrder } from "@/modules/orders";
import { DomainError } from "@/platform/errors";
import { handleApiRoute, jsonResponse, readJsonBody, requireCustomer } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const bodySchema = z.strictObject({ reason: z.string().trim().min(3).max(300) });

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const customer = await requireCustomer(req, rt);
    const { id } = await ctx.params;
    const parsed = bodySchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("ORDER_INVALID", "cancellation reason (3-300 chars) is required");
    const result = await cancelOrder(await rt.getOrdersDeps(), {
      orderId: id,
      by: { type: "CUSTOMER", userId: customer.userId },
      reason: parsed.data.reason,
    });
    return jsonResponse(result);
  });
}
