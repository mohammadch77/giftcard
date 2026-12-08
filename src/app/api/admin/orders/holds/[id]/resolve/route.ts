import { z } from "zod";
import { resolveHold } from "@/modules/orders";
import { DomainError } from "@/platform/errors";
import { buildAdminContexts, handleApiRoute, jsonResponse, readJsonBody, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const bodySchema = z.strictObject({
  resolution: z.enum(["RE_RESERVE", "KEEP_ON_HOLD"]),
  note: z.string().trim().min(10).max(500),
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "orders.resolve_hold");
    const admin = buildAdminContexts(actor, rt);
    const { id } = await ctx.params;
    const parsed = bodySchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("ORDER_INVALID", "valid resolution and note (min 10 chars) required");
    const res = await resolveHold(await rt.getOrdersDeps(), admin.refundAdmin, id, parsed.data);
    return jsonResponse(res);
  });
}
