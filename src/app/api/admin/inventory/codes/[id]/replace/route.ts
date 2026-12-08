import { z } from "zod";
import { replaceCode } from "@/modules/inventory";
import { DomainError } from "@/platform/errors";
import { buildAdminContexts, handleApiRoute, jsonResponse, readJsonBody, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const bodySchema = z.strictObject({
  code: z.string().min(1).max(4096),
  expiresAt: z.string().datetime().nullable().optional(),
  reason: z.string().trim().min(10).max(500),
});

/** OPS-2b: create a linked replacement inventory record without overwriting the original EXPIRED/VOID code. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "inventory.codes.replace");
    const admin = buildAdminContexts(actor, rt);
    const { id } = await ctx.params;
    const parsed = bodySchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("INVENTORY_INVALID", "code and reason (min 10 chars) are required");
    const res = await replaceCode(admin.inventory, id, {
      code: parsed.data.code,
      reason: parsed.data.reason,
      ...(parsed.data.expiresAt !== undefined ? { expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null } : {}),
    });
    return jsonResponse({ replacement: res }, 201);
  });
}
