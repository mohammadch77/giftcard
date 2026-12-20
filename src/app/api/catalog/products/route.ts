import { PRODUCT_TYPES, getPriceableVariants, listPublished } from "@/modules/catalog";
import type { ProductType, VariantSnapshot } from "@/modules/catalog";
import { effectiveUnitPrice } from "@/modules/pricing";
import { DomainError } from "@/platform/errors";
import { tomanToRial } from "@/platform/money";
import { handleApiRoute, jsonResponse, parsePagination } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export interface PricedCatalogItem extends VariantSnapshot {
  priceRial: number;
  originalPriceRial: number;
  onSale: boolean;
  discountPercent: number;
}

export async function GET(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const url = new URL(req.url);
    const { limit, after } = parsePagination(url, 48, 100);
    const brandSlug = url.searchParams.get("brand")?.trim() || undefined;
    const categorySlug = url.searchParams.get("category")?.trim() || undefined;
    const rawType = url.searchParams.get("type")?.trim() || undefined;
    const region = url.searchParams.get("region")?.trim().toUpperCase() || undefined;
    const sort = url.searchParams.get("sort")?.trim() || "popular";
    const query = url.searchParams.get("q")?.trim().toLowerCase() || undefined;
    const minTomanRaw = url.searchParams.get("minPriceToman")?.trim();
    const maxTomanRaw = url.searchParams.get("maxPriceToman")?.trim();
    const minRial = minTomanRaw && /^\d+$/.test(minTomanRaw) ? Number(tomanToRial(Number(minTomanRaw))) : undefined;
    const maxRial = maxTomanRaw && /^\d+$/.test(maxTomanRaw) ? Number(tomanToRial(Number(maxTomanRaw))) : undefined;

    let type: ProductType | undefined;
    if (rawType) {
      if (!PRODUCT_TYPES.includes(rawType as ProductType)) {
        throw new DomainError("CATALOG_INVALID", "invalid product type filter");
      }
      type = rawType as ProductType;
    }

    const page = await listPublished(rt.db, {
      ...(brandSlug ? { brandSlug } : {}),
      ...(categorySlug ? { categorySlug } : {}),
      ...(type ? { type } : {}),
      ...(after ? { after } : {}),
      limit,
    });

    const now = rt.clock.now();
    const priceRows = page.items.length > 0
      ? await getPriceableVariants(rt.db, page.items.map((x) => x.variantId))
      : [];
    const priceById = new Map(priceRows.map((p) => [p.variantId, p]));

    let items: PricedCatalogItem[] = page.items.flatMap((snap) => {
      const pr = priceById.get(snap.variantId);
      if (!pr) return [];
      const { unit, onSale } = effectiveUnitPrice(pr, now);
      const unitNum = Number(unit);
      const discountPercent = onSale && pr.price > unitNum
        ? Math.max(1, Math.round(((pr.price - unitNum) * 100) / pr.price))
        : 0;
      return [{
        ...snap,
        priceRial: unitNum,
        originalPriceRial: pr.price,
        onSale,
        discountPercent,
      }];
    });

    if (query) {
      items = items.filter(
        (x) =>
          x.productName.toLowerCase().includes(query) ||
          x.name.toLowerCase().includes(query) ||
          x.brand.name.toLowerCase().includes(query) ||
          x.brand.slug.toLowerCase().includes(query) ||
          (x.regionCode?.toLowerCase().includes(query) ?? false) ||
          (x.game?.name.toLowerCase().includes(query) ?? false),
      );
    }
    if (region) {
      items = items.filter((x) => (x.regionCode ?? "").toUpperCase() === region);
    }
    if (minRial !== undefined) {
      items = items.filter((x) => x.priceRial >= minRial);
    }
    if (maxRial !== undefined) {
      items = items.filter((x) => x.priceRial <= maxRial);
    }

    if (sort === "price_asc") {
      items.sort((a, b) => a.priceRial - b.priceRial);
    } else if (sort === "price_desc") {
      items.sort((a, b) => b.priceRial - a.priceRial);
    } else if (sort === "discount") {
      items.sort((a, b) => b.discountPercent - a.discountPercent || a.priceRial - b.priceRial);
    }

    return jsonResponse({ items, next: page.next });
  });
}
