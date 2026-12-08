import { z } from "zod";
import { adjustStock, runCodeExpiry } from "@/modules/inventory";
import { DomainError } from "@/platform/errors";
import { buildAdminContexts, handleApiRoute, jsonResponse, readJsonBody, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("adjust"),
    variantId: z.string().uuid(),
    delta: z.number().int(),
    reason: z.string().min(5).max(500),
  }),
  z.strictObject({
    action: z.literal("expire_due"),
    batchSize: z.number().int().min(1).max(1000).optional(),
  }),
]);

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const parsed = bodySchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("INVENTORY_INVALID", "invalid inventory stock action");
    if (parsed.data.action === "adjust") {
      const actor = await requireStaff(req, rt, "inventory.stock.adjust");
      const admin = buildAdminContexts(actor, rt);
      const res = await adjustStock(admin.inventory, parsed.data.variantId, parsed.data.delta, parsed.data.reason);
      return jsonResponse(res);
    }
    const actor = await requireStaff(req, rt, "inventory.codes.manage");
    const admin = buildAdminContexts(actor, rt);
    const res = await runCodeExpiry(admin.inventory, parsed.data.batchSize ? { batchSize: parsed.data.batchSize } : {});
    return jsonResponse(res);
  });
}
