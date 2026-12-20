import { getPriceableVariants, getPublishedProductBySlug } from "@/modules/catalog";
import { effectiveUnitPrice } from "@/modules/pricing";
import { DomainError } from "@/platform/errors";
import { handleApiRoute, jsonResponse } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const { slug } = await ctx.params;
    const detail = await getPublishedProductBySlug(rt.db, slug);
    if (!detail || detail.variants.length === 0) {
      throw new DomainError("CATALOG_NOT_FOUND", "product not found");
    }

    const now = rt.clock.now();
    const priceRows = await getPriceableVariants(rt.db, detail.variants.map((v) => v.variantId));
    const priceById = new Map(priceRows.map((p) => [p.variantId, p]));

    const variants = detail.variants.flatMap((v) => {
      const pr = priceById.get(v.variantId);
      if (!pr) return [];
      const { unit, onSale } = effectiveUnitPrice(pr, now);
      const unitNum = Number(unit);
      const discountPercent = onSale && pr.price > unitNum
        ? Math.max(1, Math.round(((pr.price - unitNum) * 100) / pr.price))
        : 0;
      return [{
        ...v,
        priceRial: unitNum,
        originalPriceRial: pr.price,
        onSale,
        discountPercent,
      }];
    });

    return jsonResponse({
      product: {
        id: detail.id,
        slug: detail.slug,
        name: detail.name,
        description: detail.description,
        productType: detail.productType,
        brand: detail.brand,
        category: detail.category,
      },
      variants,
    });
  });
}
