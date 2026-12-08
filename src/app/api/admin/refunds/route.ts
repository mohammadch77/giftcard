import { listRefunds } from "@/modules/orders";
import type { RefundStatus } from "@/modules/orders";
import { buildAdminContexts, handleApiRoute, jsonResponse, parsePagination, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const VALID: readonly RefundStatus[] = ["REQUESTED", "APPROVED", "REJECTED", "PROCESSING", "COMPLETED", "FAILED"];

export async function GET(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "orders.refunds.read");
    const admin = buildAdminContexts(actor, rt);
    const url = new URL(req.url);
    const { limit } = parsePagination(url, 50, 200);
    const raw = url.searchParams.get("status")?.trim() as RefundStatus | undefined;
    const statuses = raw && VALID.includes(raw) ? [raw] : undefined;
    const refunds = await listRefunds(admin.ordersRead, { ...(statuses ? { statuses } : {}), limit });
    return jsonResponse({ refunds });
  });
}
