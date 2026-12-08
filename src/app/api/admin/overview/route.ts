import { getGameAccountClearance } from "@/modules/catalog";
import { getActiveAccountingPolicy } from "@/modules/ledger";
import { listOpenHolds, listRefunds } from "@/modules/orders";
import { listNeedingReview } from "@/modules/payments";
import { getWorkerHealth } from "@/worker/jobs";
import { buildAdminContexts, handleApiRoute, jsonResponse, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "orders.read");
    const admin = buildAdminContexts(actor, rt);

    const [workerHealth, accountingPolicy, gameAccountClearance, openHolds, pendingRefunds, paymentsNeedingReview] = await Promise.all([
      getWorkerHealth(rt.db, rt.clock),
      getActiveAccountingPolicy(rt.db),
      getGameAccountClearance(rt.db),
      listOpenHolds(admin.ordersRead, 50).catch(() => []),
      listRefunds(admin.ordersRead, { statuses: ["REQUESTED", "APPROVED", "PROCESSING"], limit: 50 }).catch(() => []),
      listNeedingReview(admin.payments, 50).catch(() => []),
    ]);

    return jsonResponse({
      accountingPolicy,
      gameAccountClearance,
      workerHealth,
      counts: {
        openHolds: openHolds.length,
        pendingRefunds: pendingRefunds.length,
        paymentsNeedingReview: paymentsNeedingReview.length,
      },
      providers: {
        paymentGateway: rt.gateway.key,
        smsProvider: rt.sms.kind,
        supplierAdapters: [...rt.adapters.keys()],
      },
    });
  });
}
