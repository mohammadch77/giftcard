import { z } from "zod";
import { confirmGatewayPayment } from "@/modules/orders";
import { findPaymentByGatewayRef } from "@/modules/payments";
import { completeTopUp } from "@/modules/wallet";
import { DomainError } from "@/platform/errors";
import { enforceRouteRateLimit, handleApiRoute, jsonResponse, readJsonBody } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const bodySchema = z.strictObject({
  gatewayRef: z.string().min(1).max(200),
  eventKey: z.string().min(4).max(200).optional(),
});

/**
 * Payment gateway callback trigger (never trusts callback payload as proof of payment —
 * strictly triggers server-to-server verification against the configured PaymentGateway).
 */
export async function POST(req: Request) {
  return handleApiRoute(
    req,
    async () => {
      const rt = getRuntime();
      await enforceRouteRateLimit(rt, req, { scope: "payments.callback", limit: 60, windowSeconds: 60 });
      const parsed = bodySchema.safeParse(await readJsonBody(req));
      if (!parsed.success) throw new DomainError("PAYMENT_INVALID", "gatewayRef is required");
      const payment = await findPaymentByGatewayRef(rt.db, rt.gateway.key, parsed.data.gatewayRef);
      if (!payment) throw new DomainError("PAYMENT_NOT_FOUND", "payment reference not found");
      const eventKey = parsed.data.eventKey ?? `cb:${parsed.data.gatewayRef}:${rt.clock.now().getTime()}`;
      if (payment.purpose === "WALLET_TOPUP") {
        const res = await completeTopUp(rt.db, { gateway: rt.gateway, clock: rt.clock }, { gatewayRef: parsed.data.gatewayRef, eventKey });
        return jsonResponse({ purpose: "WALLET_TOPUP", result: res });
      }
      const res = await confirmGatewayPayment(await rt.getOrdersDeps(), { gatewayRef: parsed.data.gatewayRef, eventKey });
      return jsonResponse({ purpose: "ORDER", result: res });
    },
    { skipCsrf: true },
  );
}
