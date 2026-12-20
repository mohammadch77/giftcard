import { z } from "zod";
import { changePrice, setProductStatus, setVariantAvailability, setVariantStatus } from "@/modules/catalog";
import { DomainError } from "@/platform/errors";
import { buildAdminContexts, handleApiRoute, jsonResponse, readJsonBody, requireStaff } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const publishSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("product_status"),
    productId: z.string().uuid(),
    status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
    reason: z.string().min(5).max(500),
  }),
  z.strictObject({
    action: z.literal("variant_status"),
    variantId: z.string().uuid(),
    status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
    reason: z.string().min(5).max(500),
  }),
  z.strictObject({
    action: z.literal("variant_availability"),
    variantId: z.string().uuid(),
    availability: z.enum(["AVAILABLE", "TEMPORARILY_UNAVAILABLE"]),
    reason: z.string().min(5).max(500),
  }),
  z.strictObject({
    action: z.literal("variant_price"),
    variantId: z.string().uuid(),
    price: z.number().int().positive(),
    salePrice: z.number().int().positive().nullable().optional(),
    reason: z.string().min(5).max(500),
  }),
]);

export async function POST(req: Request) {
  return handleApiRoute(req, async () => {
    const rt = getRuntime();
    const raw = await readJsonBody(req);
    const parsed = publishSchema.safeParse(raw);
    if (!parsed.success) throw new DomainError("CATALOG_INVALID", "invalid publish/price action payload");

    if (parsed.data.action === "product_status") {
      const actor = await requireStaff(req, rt, "catalog.products.publish");
      const admin = buildAdminContexts(actor, rt);
      await setProductStatus(admin.catalog, parsed.data.productId, parsed.data.status, parsed.data.reason);
      return jsonResponse({ ok: true });
    }
    if (parsed.data.action === "variant_status") {
      const actor = await requireStaff(req, rt, "catalog.products.publish");
      const admin = buildAdminContexts(actor, rt);
      await setVariantStatus(admin.catalog, parsed.data.variantId, parsed.data.status, parsed.data.reason);
      return jsonResponse({ ok: true });
    }
    if (parsed.data.action === "variant_availability") {
      const actor = await requireStaff(req, rt, "catalog.products.manage");
      const admin = buildAdminContexts(actor, rt);
      await setVariantAvailability(admin.catalog, parsed.data.variantId, parsed.data.availability, parsed.data.reason);
      return jsonResponse({ ok: true });
    }

    const actor = await requireStaff(req, rt, "catalog.prices.manage");
    const admin = buildAdminContexts(actor, rt);
    await changePrice(admin.catalog, parsed.data.variantId, {
      price: parsed.data.price,
      ...(parsed.data.salePrice !== undefined ? { salePrice: parsed.data.salePrice } : {}),
      reason: parsed.data.reason,
    });
    return jsonResponse({ ok: true });
  });
}
