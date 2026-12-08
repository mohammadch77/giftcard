import { withRevealedSecret } from "@/modules/fulfillment";
import { handleApiRoute, jsonResponse, requireCustomer } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

/**
 * B7: Secure on-site secret reveal for the owning customer ONLY.
 * Rate-limited, ownership-verified, audited BEFORE decrypting, plaintext buffer zeroed immediately, Cache-Control: no-store.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const customer = await requireCustomer(req, rt);
    const { id } = await ctx.params;
    const secretText = await withRevealedSecret(
      { db: rt.db, keys: rt.keys, clock: rt.clock },
      { deliveryId: id, actor: { type: "CUSTOMER", id: customer.userId } },
      (plain) => plain.toString("utf8"),
    );
    return jsonResponse({ deliveryId: id, secret: secretText }, 200, {
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      Pragma: "no-cache",
    });
  });
}
