import { dailyTopUpTotal, getTopUpLimits, getWalletBalance } from "@/modules/wallet";
import { handleApiRoute, jsonResponse, requireCustomer } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const customer = await requireCustomer(req, rt);
    const [balanceRial, limits, usedTodayRial] = await Promise.all([
      getWalletBalance(rt.db, customer.userId),
      getTopUpLimits(rt.db),
      dailyTopUpTotal(rt.db, customer.userId, rt.clock.now()),
    ]);
    return jsonResponse({
      balanceRial,
      currency: "IRR",
      limits: {
        version: limits.version,
        minTopUpRial: limits.values.minRial,
        maxTopUpRial: limits.values.maxRial,
        dailyMaxRial: limits.values.dailyMaxRial,
        usedTodayRial,
      },
    });
  });
}
