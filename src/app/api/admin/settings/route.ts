import { z } from "zod";
import {
  decideRefundThresholdChange,
  getOrderSettingsAdmin,
  getRefundThresholdsAdmin,
  requestRefundThresholdChange,
  setReservationTtl,
} from "@/modules/orders";
import {
  decideAdjustmentThresholdChange,
  decideLimitChange,
  getAdjustmentThresholdsAdmin,
  getTopUpLimitsAdmin,
  requestAdjustmentThresholdChange,
  requestLimitChange,
} from "@/modules/wallet";
import { DomainError } from "@/platform/errors";
import { buildAdminContexts, handleApiRoute, jsonResponse, readJsonBody, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

/**
 * ADM-1 Unified Admin Settings endpoint over strictly module-owned, typed, versioned settings.
 * Never backs onto a generic key/value table: each section delegates to its owning module's
 * typed settings service with step-up / two-person approval and DB CHECK bounds.
 */
export async function GET(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt);
    const admin = buildAdminContexts(actor, rt);
    const orderSettingsAdmin = { db: rt.db, clock: rt.clock, actor: admin.auditActor, authorize: admin.authorize };

    const [ordersTtl, refundThresholds, walletLimits, walletAdjustmentThresholds] = await Promise.all([
      getOrderSettingsAdmin(orderSettingsAdmin).catch(() => null),
      getRefundThresholdsAdmin(orderSettingsAdmin).catch(() => null),
      getTopUpLimitsAdmin(admin.wallet).catch(() => null),
      getAdjustmentThresholdsAdmin(admin.wallet).catch(() => null),
    ]);

    return jsonResponse({
      ordersTtl,
      refundThresholds,
      walletLimits,
      walletAdjustmentThresholds,
    });
  });
}

const mutationSchema = z.discriminatedUnion("section", [
  z.strictObject({
    section: z.literal("orders_ttl"),
    reservationTtlSeconds: z.number().int(),
    reason: z.string().trim().min(10).max(500),
  }),
  z.strictObject({
    section: z.literal("wallet_limits_request"),
    minRial: z.number().int().positive(),
    maxRial: z.number().int().positive(),
    dailyMaxRial: z.number().int().positive(),
    reason: z.string().trim().min(10).max(500),
  }),
  z.strictObject({
    section: z.literal("wallet_limits_decide"),
    requestId: z.string().uuid(),
    decision: z.enum(["APPROVE", "REJECT"]),
    reason: z.string().trim().min(10).max(500),
  }),
  z.strictObject({
    section: z.literal("wallet_thresholds_request"),
    requiresTier2AboveRial: z.number().int().min(0),
    autoApprovalAllowed: z.literal(false),
    reason: z.string().trim().min(10).max(500),
  }),
  z.strictObject({
    section: z.literal("wallet_thresholds_decide"),
    requestId: z.string().uuid(),
    decision: z.enum(["APPROVE", "REJECT"]),
    reason: z.string().trim().min(10).max(500),
  }),
  z.strictObject({
    section: z.literal("refund_thresholds_request"),
    requiresTier2AboveRial: z.number().int().min(0),
    autoApprovalAllowed: z.literal(false),
    reason: z.string().trim().min(10).max(500),
  }),
  z.strictObject({
    section: z.literal("refund_thresholds_decide"),
    requestId: z.string().uuid(),
    decision: z.enum(["APPROVE", "REJECT"]),
    reason: z.string().trim().min(10).max(500),
  }),
]);

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt);
    const admin = buildAdminContexts(actor, rt);
    const orderSettingsAdmin = { db: rt.db, clock: rt.clock, actor: admin.auditActor, authorize: admin.authorize };
    const parsed = mutationSchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("SETTINGS_INVALID", "invalid typed settings payload");
    const d = parsed.data;

    switch (d.section) {
      case "orders_ttl":
        return jsonResponse({ setting: await setReservationTtl(orderSettingsAdmin, { reservationTtlSeconds: d.reservationTtlSeconds, reason: d.reason }) });
      case "wallet_limits_request":
        return jsonResponse({ request: await requestLimitChange(admin.wallet, { minRial: d.minRial, maxRial: d.maxRial, dailyMaxRial: d.dailyMaxRial, reason: d.reason }) }, 201);
      case "wallet_limits_decide":
        return jsonResponse({ decision: await decideLimitChange(admin.wallet, d.requestId, { approve: d.decision === "APPROVE", reason: d.reason }) });
      case "wallet_thresholds_request":
        return jsonResponse({ request: await requestAdjustmentThresholdChange(admin.wallet, { requiresTier2AboveRial: d.requiresTier2AboveRial, autoApprovalAllowed: false, reason: d.reason }) }, 201);
      case "wallet_thresholds_decide":
        return jsonResponse({ decision: await decideAdjustmentThresholdChange(admin.wallet, d.requestId, { approve: d.decision === "APPROVE", reason: d.reason }) });
      case "refund_thresholds_request":
        return jsonResponse({ request: await requestRefundThresholdChange(orderSettingsAdmin, { requiresTier2AboveRial: d.requiresTier2AboveRial, autoApprovalAllowed: false, reason: d.reason }) }, 201);
      case "refund_thresholds_decide":
        return jsonResponse({ decision: await decideRefundThresholdChange(orderSettingsAdmin, d.requestId, { approve: d.decision === "APPROVE", reason: d.reason }) });
    }
  });
}
