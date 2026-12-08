import { getGameAccountClearance, recordLegalClearance } from "@/modules/catalog";
import { buildAdminContexts, handleApiRoute, jsonResponse, readJsonBody, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    await requireStaff(req, rt, "catalog.products.read");
    return jsonResponse({ clearance: await getGameAccountClearance(rt.db) });
  });
}

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "catalog.legal.record");
    const admin = buildAdminContexts(actor, rt);
    await recordLegalClearance(admin.catalog, await readJsonBody(req));
    return jsonResponse({ clearance: await getGameAccountClearance(rt.db) }, 201);
  });
}
