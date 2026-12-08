import { z } from "zod";
import { DomainError } from "@/platform/errors";
import { buildSessionCookie, handleApiRoute, jsonResponse, readJsonBody, requireActor } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("enroll") }),
  z.strictObject({ action: z.literal("confirm"), code: z.string().regex(/^\d{6}$/) }),
  z.strictObject({ action: z.literal("verify"), code: z.string().regex(/^\d{6}$/) }),
  z.strictObject({ action: z.literal("step_up"), code: z.string().regex(/^\d{6}$/) }),
]);

/** Staff TOTP MFA enrollment, verification, and step-up authentication (B14). Rotates session cookie on MFA completion. */
export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireActor(req, rt);
    if (actor.kind !== "STAFF") throw new DomainError("AUTH_FORBIDDEN", "staff session required");
    const parsed = bodySchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("INVALID_ARGUMENT", "invalid MFA request");
    const isProd = rt.env.NODE_ENV === "production";

    if (parsed.data.action === "enroll") {
      const enrolled = await rt.identity.beginTotpEnrollment(actor);
      return jsonResponse({ status: "ENROLLING", otpauthUri: enrolled.otpauthUri, secretBase32: enrolled.secretBase32 });
    }
    if (parsed.data.action === "confirm") {
      const r = await rt.identity.confirmTotpEnrollment(actor, parsed.data.code);
      if (r.status !== "OK") return jsonResponse({ status: r.status }, r.status === "RATE_LIMITED" ? 429 : 400);
      const headers: HeadersInit = r.newToken
        ? { "Set-Cookie": buildSessionCookie(r.newToken, new Date(rt.clock.now().getTime() + 8 * 3600_000), isProd) }
        : {};
      return jsonResponse({ status: "OK", recoveryCodes: r.recoveryCodes }, 200, headers);
    }
    if (parsed.data.action === "verify") {
      const r = await rt.identity.verifyTotp(actor, parsed.data.code);
      if (r.status !== "OK") return jsonResponse({ status: r.status }, r.status === "RATE_LIMITED" ? 429 : 401);
      const headers: HeadersInit = r.newToken
        ? { "Set-Cookie": buildSessionCookie(r.newToken, new Date(rt.clock.now().getTime() + 8 * 3600_000), isProd) }
        : {};
      return jsonResponse({ status: "OK" }, 200, headers);
    }
    const r = await rt.identity.verifyTotp(actor, parsed.data.code);
    if (r.status !== "OK") return jsonResponse({ status: r.status }, r.status === "RATE_LIMITED" ? 429 : 401);
    const headers: HeadersInit = r.newToken
      ? { "Set-Cookie": buildSessionCookie(r.newToken, new Date(rt.clock.now().getTime() + 8 * 3600_000), isProd) }
      : {};
    return jsonResponse({ status: "OK" }, 200, headers);
  });
}
