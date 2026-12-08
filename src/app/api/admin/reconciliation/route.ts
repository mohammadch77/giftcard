import { runReconciliation } from "@/modules/orders";
import { listAgedUnresolvedOrders } from "@/modules/suppliers";
import { buildAdminContexts, handleApiRoute, jsonResponse, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

/** OPS-3: Trigger an authorized, read-only integrity reconciliation run with supplierUnresolved wired. */
export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "orders.reconciliation.run");
    const admin = buildAdminContexts(actor, rt);
    const result = await runReconciliation(await rt.getOrdersDeps(), admin.refundAdmin, {
      supplierUnresolved: (olderThanSeconds) => listAgedUnresolvedOrders(rt.db, rt.clock, olderThanSeconds, 100),
    });
    return jsonResponse({ reconciliation: result });
  });
}
