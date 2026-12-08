import { quoteCart } from "@/modules/cart";
import { handleApiRoute, jsonResponse, readJsonBody } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const body = await readJsonBody(req);
    const quoted = await quoteCart(rt.db, body, rt.clock.now());
    return jsonResponse({ quote: quoted });
  });
}
