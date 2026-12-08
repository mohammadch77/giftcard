import { createProduct, listIncompatibleVariants, listPublished } from "@/modules/catalog";
import { buildAdminContexts, handleApiRoute, jsonResponse, readJsonBody, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "catalog.products.read");
    const admin = buildAdminContexts(actor, rt);
    const [published, incompatible] = await Promise.all([
      listPublished(rt.db, { limit: 100 }),
      listIncompatibleVariants(admin.catalog),
    ]);
    return jsonResponse({ published: published.items, incompatible });
  });
}

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "catalog.products.manage");
    const admin = buildAdminContexts(actor, rt);
    const created = await createProduct(admin.catalog, await readJsonBody(req));
    return jsonResponse({ product: created }, 201);
  });
}
