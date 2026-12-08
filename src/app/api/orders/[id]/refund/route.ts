import { z } from "zod";
import { REFUND_REVIEW_REASONS, requestRefund } from "@/modules/orders";
import { DomainError } from "@/platform/errors";
import { enforceRouteRateLimit, handleApiRoute, jsonResponse, readJsonBody, requireCustomer } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const bodySchema = z.strictObject({
  destination: z.enum(["WALLET", "GATEWAY"]),
  reasonCode: z.string().regex(/^[A-Z_]{3,40}$/),
  reviewReason: z.enum(REFUND_REVIEW_REASONS).optional(),
  evidenceReferences: z.array(z.string().min(1).max(120)).max(10).optional(),
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    await enforceRouteRateLimit(rt, req, { scope: "orders.refund.request", limit: 10, windowSeconds: 600 });
    const customer = await requireCustomer(req, rt);
    const { id } = await ctx.params;
    const parsed = bodySchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("REFUND_INVALID", "invalid refund request payload");
    const result = await requestRefund(
      await rt.getOrdersDeps(),
      { type: "CUSTOMER", userId: customer.userId },
      {
        orderId: id,
        destination: parsed.data.destination,
        reasonCode: parsed.data.reasonCode,
        ...(parsed.data.reviewReason ? { reviewReason: parsed.data.reviewReason } : {}),
        ...(parsed.data.evidenceReferences ? { evidenceReferences: parsed.data.evidenceReferences } : {}),
      },
    );
    return jsonResponse(result, result.replay ? 200 : 201);
  });
}
