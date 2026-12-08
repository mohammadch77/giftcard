import { z } from "zod";
import { DomainError } from "@/platform/errors";
import { enforceRouteRateLimit, extractSecurityContext, handleApiRoute, jsonResponse, readJsonBody } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const bodySchema = z.strictObject({ phone: z.string().min(6).max(30) });

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    await enforceRouteRateLimit(rt, req, { scope: "auth.otp.request", limit: 15, windowSeconds: 300 });
    const parsed = bodySchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("INVALID_ARGUMENT", "valid mobile phone number is required");
    const result = await rt.identity.requestOtp(parsed.data.phone, extractSecurityContext(req));
    return jsonResponse(result, result.status === "RATE_LIMITED" ? 429 : 200);
  });
}
