import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { quoteCart } from "@/modules/cart";
import { createProduct, createVariant, setProductStatus, setVariantStatus } from "@/modules/catalog";
import { createFullPermissionCatalog } from "@/server/runtime";
import { adminCtx, uniq } from "../helpers/catalog";
import { orderFixture } from "../helpers/orders";
import type { OrderFixture } from "../helpers/orders";

let f: OrderFixture;
beforeAll(async () => {
  f = await orderFixture();
});
afterAll(async () => {
  await f?.app.close();
  await f?.t.drop();
});

describe("Phase 3 DB: server-side cart quotation & full permission catalog alignment", () => {
  it("quotes sellable variants strictly from server-side catalog prices and rejects draft/unsellable variants", async () => {
    const p = await createProduct(adminCtx(f), { type: "GIFT_CARD", brandId: f.base.brand, categoryId: f.base.category, slug: uniq("cart-p"), name: "Steam Card" });
    const v = await createVariant(adminCtx(f), p.id, { sku: uniq("CART"), name: "$20 Steam", fulfillmentMethod: "AUTO_CODE", price: 1_250_000 });

    // Draft variant is rejected
    await expect(quoteCart(f.app.db, { lines: [{ variantId: v.id, quantity: 2 }] }, f.clock.now())).rejects.toMatchObject({ code: "CATALOG_NOT_SELLABLE" });

    await setProductStatus(adminCtx(f), p.id, "PUBLISHED", "publish steam product");
    await setVariantStatus(adminCtx(f), v.id, "PUBLISHED", "publish steam variant");

    const q = await quoteCart(f.app.db, { lines: [{ variantId: v.id, quantity: 2 }] }, f.clock.now());
    expect(q.currency).toBe("IRR");
    expect(q.subtotal).toBe(2_500_000);
    expect(q.lines).toHaveLength(1);
    expect(q.lines[0]?.snapshot.productName).toBe("Steam Card");
  });

  it("runtime permission catalog includes every permission seeded in role_permissions", async () => {
    const catalog = createFullPermissionCatalog();
    const seeded = (await f.t.pool.query("select distinct permission from role_permissions where revoked_at is null")).rows as { permission: string }[];
    for (const row of seeded) {
      expect(catalog.get(row.permission), `missing permission in runtime catalog: ${row.permission}`).toBeDefined();
    }
  });
});
