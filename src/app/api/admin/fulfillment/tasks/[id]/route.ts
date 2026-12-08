import { z } from "zod";
import { claimManualTask, completeManualTask } from "@/modules/fulfillment";
import { DomainError } from "@/platform/errors";
import { buildAdminContexts, handleApiRoute, jsonResponse, readJsonBody, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("claim") }),
  z.strictObject({ action: z.literal("complete"), deliverable: z.string().min(1).max(4096) }),
]);

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "fulfillment.tasks.manage");
    const admin = buildAdminContexts(actor, rt);
    const { id } = await ctx.params;
    const parsed = bodySchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("FULFILLMENT_INVALID", "invalid task action payload");
    if (parsed.data.action === "claim") {
      await claimManualTask(admin.fulfillment, id);
      return jsonResponse({ status: "CLAIMED", taskId: id });
    }
    await completeManualTask(admin.fulfillment, id, parsed.data.deliverable);
    return jsonResponse({ status: "COMPLETED", taskId: id });
  });
}
