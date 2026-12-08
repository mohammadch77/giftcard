import { PRODUCT_TYPES, listPublished } from "@/modules/catalog";
import type { ProductType } from "@/modules/catalog";
import { DomainError } from "@/platform/errors";
import { handleApiRoute, jsonResponse, parsePagination } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const url = new URL(req.url);
    const { limit, after } = parsePagination(url, 24, 100);
    const brandSlug = url.searchParams.get("brand")?.trim() || undefined;
    const categorySlug = url.searchParams.get("category")?.trim() || undefined;
    const rawType = url.searchParams.get("type")?.trim() || undefined;
    const query = url.searchParams.get("q")?.trim().toLowerCase() || undefined;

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

    const items = query
      ? page.items.filter(
          (x) =>
            x.productName.toLowerCase().includes(query) ||
            x.name.toLowerCase().includes(query) ||
            x.brand.name.toLowerCase().includes(query) ||
            (x.game?.name.toLowerCase().includes(query) ?? false),
        )
      : page.items;

    return jsonResponse({ items, next: page.next });
  });
}
