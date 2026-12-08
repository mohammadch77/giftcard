import { z } from "zod";
import { decideAdjustment, requestAdjustment } from "@/modules/wallet";
import { DomainError } from "@/platform/errors";
import { rial } from "@/platform/money";
import { buildAdminContexts, handleApiRoute, jsonResponse, readJsonBody, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("request"),
    userId: z.string().min(1).max(200),
    direction: z.enum(["CREDIT", "DEBIT"]),
    amountRial: z.number().int().positive(),
    reason: z.string().trim().min(10).max(500),
  }),
  z.strictObject({
    action: z.literal("decide"),
    adjustmentId: z.string().uuid(),
    decision: z.enum(["APPROVE", "REJECT"]),
    note: z.string().trim().min(5).max(500).optional(),
  }),
]);

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const actor = await requireStaff(req, rt);
    const admin = buildAdminContexts(actor, rt);
    const parsed = bodySchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new DomainError("WALLET_INVALID", "invalid wallet adjustment payload");
    if (parsed.data.action === "request") {
      const res = await requestAdjustment(admin.wallet, {
        userId: parsed.data.userId,
        direction: parsed.data.direction,
        amount: rial(parsed.data.amountRial),
        reason: parsed.data.reason,
      });
      return jsonResponse({ adjustment: res }, 201);
    }
    const res = await decideAdjustment(admin.wallet, parsed.data.adjustmentId, {
      approve: parsed.data.decision === "APPROVE",
      reason: parsed.data.note ?? (parsed.data.decision === "APPROVE" ? "approved by second administrator" : "rejected by second administrator"),
    });
    return jsonResponse({ adjustment: res });
  });
}
