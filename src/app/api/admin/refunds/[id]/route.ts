import { z } from "zod";
import { approveRefund, executeRefund, getRefund, recordGatewayRefundInvestigation, rejectRefund } from "@/modules/orders";
import { DomainError } from "@/platform/errors";
import { buildAdminContexts, handleApiRoute, jsonResponse, readJsonBody, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("approve"), note: z.string().trim().min(10).max(500), overrideReason: z.string().trim().min(10).max(500).optional() }),
  z.strictObject({ action: z.literal("reject"), note: z.string().trim().min(10).max(500) }),
  z.strictObject({ action: z.literal("execute") }),
  z.strictObject({
    action: z.literal("investigate"),
    outcome: z.enum(["CONFIRMED", "REJECTED"]),
    gatewayRefundRef: z.string().trim().min(3).max(200),
    verifiedAmountRial: z.number().int().positive(),
    verifiedCurrency: z.literal("IRR"),
    note: z.string().trim().min(10).max(500),
  }),
]);

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt, "orders.refunds.read");
    const admin = buildAdminContexts(actor, rt);
    const { id } = await ctx.params;
    return jsonResponse({ refund: await getRefund(admin.ordersRead, id) });
  });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt);
    const admin = buildAdminContexts(actor, rt);
    const { id } = await ctx.params;
    const parsed = bodySchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("REFUND_INVALID", "invalid refund workflow action");
    const deps = await rt.getOrdersDeps();

    if (parsed.data.action === "approve") {
      const refund = await approveRefund(deps, admin.refundAdmin, id, {
        note: parsed.data.note,
        ...(parsed.data.overrideReason ? { overrideReason: parsed.data.overrideReason } : {}),
      });
      return jsonResponse({ refund });
    }
    if (parsed.data.action === "reject") {
      const refund = await rejectRefund(deps, admin.refundAdmin, id, { note: parsed.data.note });
      return jsonResponse({ refund });
    }
    if (parsed.data.action === "execute") {
      const result = await executeRefund(deps, admin.refundAdmin, id);
      return jsonResponse({ result });
    }
    const result = await recordGatewayRefundInvestigation(deps, admin.refundAdmin, id, {
      outcome: parsed.data.outcome,
      gatewayRefundRef: parsed.data.gatewayRefundRef,
      verifiedAmount: parsed.data.verifiedAmountRial,
      verifiedCurrency: parsed.data.verifiedCurrency,
      note: parsed.data.note,
    });
    return jsonResponse({ result });
  });
}
