import { z } from "zod";
import { createVariant } from "@/modules/catalog";
import { DomainError } from "@/platform/errors";
import { buildAdminContexts, handleApiRoute, jsonResponse, readJsonBody, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const envelopeSchema = z.object({ productId: z.string().uuid() }).passthrough();

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "catalog.products.manage");
    const admin = buildAdminContexts(actor, rt);
    const raw = await readJsonBody(req);
    const parsed = envelopeSchema.safeParse(raw);
    if (!parsed.success) throw new DomainError("CATALOG_INVALID", "productId UUID is required");
    const { productId, ...rest } = parsed.data;
    const created = await createVariant(admin.catalog, productId, rest);
    return jsonResponse({ variant: created }, 201);
  });
}
