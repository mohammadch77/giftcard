import { z } from "zod";
import { checkout } from "@/modules/orders";
import { DomainError } from "@/platform/errors";
import { enforceRouteRateLimit, handleApiRoute, jsonResponse, readJsonBody, requireCustomer } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const bodySchema = z.strictObject({
  paymentMethod: z.enum(["WALLET", "GATEWAY"]),
  idempotencyKey: z.string().min(8).max(200).optional(),
  lines: z.array(z.strictObject({ variantId: z.string().uuid(), quantity: z.number().int().min(1).max(100) })).min(1).max(50),
});

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    await enforceRouteRateLimit(rt, req, { scope: "orders.checkout", limit: 20, windowSeconds: 300 });
    const customer = await requireCustomer(req, rt);
    const parsed = bodySchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("ORDER_INVALID", "invalid checkout payload");
    const headerKey = req.headers.get("idempotency-key")?.trim();
    const idempotencyKey = headerKey || parsed.data.idempotencyKey;
    if (!idempotencyKey || idempotencyKey.length < 8) {
      throw new DomainError("ORDER_INVALID", "Idempotency-Key header (min 8 chars) is required");
    }
    const deps = await rt.getOrdersDeps();
    const result = await checkout(deps, {
      userId: customer.userId,
      paymentMethod: parsed.data.paymentMethod,
      idempotencyKey,
      lines: parsed.data.lines,
    });
    return jsonResponse({ order: result }, result.replay ? 200 : 201);
  });
}
