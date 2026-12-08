import { z } from "zod";
import { listAgedUnresolvedOrders, listSuppliers, syncSupplierProducts } from "@/modules/suppliers";
import { DomainError } from "@/platform/errors";
import { buildAdminContexts, handleApiRoute, jsonResponse, readJsonBody, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const syncSchema = z.strictObject({ supplierId: z.string().uuid() });

export async function GET(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    await requireStaff(req, rt, "suppliers.read");
    const [suppliers, unresolved] = await Promise.all([
      listSuppliers(rt.db, { limit: 100 }),
      listAgedUnresolvedOrders(rt.db, rt.clock, 300, 100),
    ]);
    return jsonResponse({ suppliers, unresolved });
  });
}

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "suppliers.sync");
    const admin = buildAdminContexts(actor, rt);
    const parsed = syncSchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("SUPPLIER_INVALID", "supplierId UUID is required");
    const result = await syncSupplierProducts(rt.db, rt.getSupplierDeps(), admin.auditActor, parsed.data.supplierId);
    return jsonResponse({ result });
  });
}
