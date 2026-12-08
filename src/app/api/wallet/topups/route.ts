import { z } from "zod";
import { startTopUp } from "@/modules/wallet";
import { DomainError } from "@/platform/errors";
import { rial } from "@/platform/money";
import { enforceRouteRateLimit, handleApiRoute, jsonResponse, readJsonBody, requireCustomer } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const bodySchema = z.strictObject({
  amountRial: z.number().int().positive(),
  idempotencyKey: z.string().min(8).max(200).optional(),
});

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    await enforceRouteRateLimit(rt, req, { scope: "wallet.topup", limit: 10, windowSeconds: 300 });
    const customer = await requireCustomer(req, rt);
    const parsed = bodySchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("WALLET_INVALID", "positive integer amountRial is required");
    const idempotencyKey = req.headers.get("idempotency-key")?.trim() || parsed.data.idempotencyKey;
    if (!idempotencyKey || idempotencyKey.length < 8) {
      throw new DomainError("WALLET_INVALID", "Idempotency-Key header (min 8 chars) is required");
    }
    const result = await startTopUp(
      rt.db,
      { gateway: rt.gateway, clock: rt.clock },
      { userId: customer.userId, amount: rial(parsed.data.amountRial), idempotencyKey },
    );
    return jsonResponse({ topUp: result }, result.replay ? 200 : 201);
  });
}
