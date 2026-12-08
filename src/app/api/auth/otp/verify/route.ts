import { z } from "zod";
import { DomainError } from "@/platform/errors";
import { buildSessionCookie, enforceRouteRateLimit, extractSecurityContext, handleApiRoute, jsonResponse, readJsonBody } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const bodySchema = z.strictObject({
  phone: z.string().min(6).max(30),
  code: z.string().regex(/^\d{6}$/),
});

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    await enforceRouteRateLimit(rt, req, { scope: "auth.otp.verify", limit: 20, windowSeconds: 300 });
    const parsed = bodySchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("INVALID_ARGUMENT", "valid phone and 6-digit OTP code are required");
    const result = await rt.identity.verifyOtp(parsed.data.phone, parsed.data.code, extractSecurityContext(req));
    if (result.status !== "OK") {
      return jsonResponse({ status: result.status }, result.status === "RATE_LIMITED" ? 429 : 401);
    }
    const isProd = rt.env.NODE_ENV === "production";
    const cookie = buildSessionCookie(result.session.token, result.session.expiresAt, isProd);
    return jsonResponse(
      {
        status: "OK",
        userId: result.session.userId,
        kind: result.session.kind,
        mfaState: result.session.mfaState,
        expiresAt: result.session.expiresAt.toISOString(),
      },
      200,
      { "Set-Cookie": cookie },
    );
  });
}
