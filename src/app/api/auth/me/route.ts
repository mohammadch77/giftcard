import { handleApiRoute, jsonResponse, requireActor } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireActor(req, rt);
    return jsonResponse({
      userId: actor.userId,
      kind: actor.kind,
      mfaVerified: actor.mfaVerifiedAt !== null,
      stepUpFresh: actor.stepUpAt !== null,
    });
  });
}
