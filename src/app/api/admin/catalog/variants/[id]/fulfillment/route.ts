import { changeFulfillmentMethod } from "@/modules/catalog";
import { buildAdminContexts, handleApiRoute, jsonResponse, readJsonBody, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

/** Protected fulfillment-method change (C-2P / C-2d): requires step-up + all 4 usage probes injected via runtime. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "catalog.fulfillment.change");
    const admin = buildAdminContexts(actor, rt);
    const { id } = await ctx.params;
    await changeFulfillmentMethod(admin.catalog, id, await readJsonBody(req));
    return jsonResponse({ status: "OK", variantId: id });
  });
}
