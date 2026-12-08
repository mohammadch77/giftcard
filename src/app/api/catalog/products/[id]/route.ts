import { getVariantSnapshot } from "@/modules/catalog";
import { DomainError } from "@/platform/errors";
import { handleApiRoute, jsonResponse } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const { id } = await ctx.params;
    const snap = await getVariantSnapshot(rt.db, id);
    if (!snap || !snap.sellable) {
      throw new DomainError("CATALOG_NOT_FOUND", "product variant not found");
    }
    return jsonResponse({ item: snap });
  });
}
