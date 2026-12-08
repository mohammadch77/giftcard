import { buildClearSessionCookie, handleApiRoute, jsonResponse, readSessionToken } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const isProd = rt.env.NODE_ENV === "production";
    const token = readSessionToken(req, isProd);
    if (token) {
      const actor = await rt.identity.authenticate(token);
      if (actor) await rt.identity.logout(actor);
    }
    return jsonResponse({ status: "OK" }, 200, { "Set-Cookie": buildClearSessionCookie(isProd) });
  });
}
