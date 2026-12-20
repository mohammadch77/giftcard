import { z } from "zod";
import { createBrand, createCategory, createRegion, listCatalogAdminDirectory } from "@/modules/catalog";
import { DomainError } from "@/platform/errors";
import { buildAdminContexts, handleApiRoute, jsonResponse, readJsonBody, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const createMetaSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("brand"), slug: z.string().min(1).max(80), name: z.string().min(1).max(120) }),
  z.strictObject({ kind: z.literal("category"), slug: z.string().min(1).max(80), name: z.string().min(1).max(120), sortOrder: z.number().int().min(0).max(9999).optional() }),
  z.strictObject({ kind: z.literal("region"), code: z.string().min(2).max(12), name: z.string().min(1).max(120) }),
]);

export async function GET(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    await requireStaff(req, rt, "catalog.products.read");
    const directory = await listCatalogAdminDirectory(rt.db);
    return jsonResponse(directory);
  });
}

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "catalog.products.manage");
    const admin = buildAdminContexts(actor, rt);
    const parsed = createMetaSchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("CATALOG_INVALID", "invalid catalog metadata payload");

    if (parsed.data.kind === "brand") {
      const created = await createBrand(admin.catalog, { slug: parsed.data.slug, name: parsed.data.name });
      return jsonResponse({ kind: "brand", ...created }, 201);
    }
    if (parsed.data.kind === "category") {
      const created = await createCategory(admin.catalog, {
        slug: parsed.data.slug,
        name: parsed.data.name,
        ...(parsed.data.sortOrder !== undefined ? { sortOrder: parsed.data.sortOrder } : {}),
      });
      return jsonResponse({ kind: "category", ...created }, 201);
    }
    const created = await createRegion(admin.catalog, { code: parsed.data.code, name: parsed.data.name });
    return jsonResponse({ kind: "region", ...created }, 201);
  });
}
