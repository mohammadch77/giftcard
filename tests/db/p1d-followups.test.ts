import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  changeFulfillmentMethod,
  createGame,
  createPlatform,
  createProduct,
  createVariant,
  getGameAccountClearance,
  getPriceableVariants,
  getVariantSnapshot,
  linkGamePlatform,
  listPublished,
  recordLegalClearance,
  setGameAccountAttributes,
  setProductStatus,
  setVariantStatus,
} from "@/modules/catalog";
import type { AdminContext } from "@/modules/catalog";
import { deliveryStatus, fulfillmentVariantUsage, listDeliveriesForUser } from "@/modules/fulfillment";
import { adjustStock, expireDueCodes, importCodes, inventoryVariantUsage, replaceCode, setCodeStatus } from "@/modules/inventory";
import { confirmGatewayPayment, orderVariantUsage } from "@/modules/orders";
import { supplierVariantUsage } from "@/modules/suppliers";
import { pgCode } from "../helpers/db";
import { adminCtx, uniq } from "../helpers/catalog";
import { invCtx } from "../helpers/inventory";
import { gatewayCheckout, orderFixture, ordersDeps, userId } from "../helpers/orders";
import type { OrderFixture } from "../helpers/orders";

let f: OrderFixture;
beforeAll(async () => {
  f = await orderFixture();
});
afterAll(async () => {
  await f?.app.close();
  await f?.t.drop();
});

const PROBES = [inventoryVariantUsage, fulfillmentVariantUsage, supplierVariantUsage, orderVariantUsage];
const ctx = (allowed: "all" | string[] = "all", actorId = "admin-1"): AdminContext => ({ ...adminCtx(f, allowed, actorId), usage: PROBES });
const err = async (p: Promise<unknown>) => {
  try {
    await p;
    return { code: "NO_ERROR", message: "" };
  } catch (e) {
    return { code: (e as { code?: string }).code ?? "OTHER", message: (e as Error).message };
  }
};
const sqlCode = (q: string, p: unknown[] = []) => f.t.pool.query(q, p).then(() => "ok", (e: unknown) => pgCode(e));
const appSqlCode = (q: string, p: unknown[] = []) => f.app.pool.query(q, p).then(() => "ok", (e: unknown) => pgCode(e));

const ATTRS = { accountType: "FULL_ACCESS" as const, level: 55, includedItems: ["Deluxe DLC"], features: ["Clean history"] };

async function gameWorld() {
  const game = (await createGame(ctx(), { slug: uniq("g"), name: "Cyber Quest" })).id;
  const platform = (await createPlatform(ctx(), { slug: uniq("p"), name: "PS5" })).id;
  await linkGamePlatform(ctx(), { gameId: game, platformId: platform });
  return { game, platform };
}

describe("B2-LEGAL: server-side legal clearance gate for GAME_ACCOUNT publication & sales", () => {
  it("blocks GAME_ACCOUNT publication and sales by default until explicit clearance is recorded, and re-blocks immediately upon revocation", async () => {
    const w = await gameWorld();
    expect((await getGameAccountClearance(f.app.db)).cleared).toBe(false);

    const p = await createProduct(ctx(), { type: "GAME_ACCOUNT", brandId: f.base.brand, categoryId: f.base.category, gameId: w.game, slug: uniq("ga"), name: "Blocked Account" });
    const v = await createVariant(ctx(), p.id, {
      sku: uniq("GA"),
      name: "Preloaded Account",
      fulfillmentMethod: "AUTO_CODE",
      accountStrategy: "PRELOADED_INVENTORY",
      platformId: w.platform,
      price: 2_500_000,
    });
    await setGameAccountAttributes(ctx(), v.id, ATTRS);

    // Without legal clearance, product cannot be published
    expect((await err(setProductStatus(ctx(), p.id, "PUBLISHED", "attempt without clearance"))).code).toBe("CATALOG_INVALID");
    // Permission check on recording clearance
    expect((await err(recordLegalClearance(ctx([]), { kind: "CLEARED", reference: "LEGAL-01", note: "unauthorized" }))).code).toBe("AUTH_FORBIDDEN");

    // Record explicit legal clearance
    await recordLegalClearance(ctx("all", "owner-1"), { kind: "CLEARED", reference: "LEGAL-MEMO-2026-01", note: "Signed legal opinion approving game account sales" });
    expect((await getGameAccountClearance(f.app.db)).cleared).toBe(true);

    // Now publication and purchase succeed
    await setProductStatus(ctx(), p.id, "PUBLISHED", "legal cleared");
    await setVariantStatus(ctx(), v.id, "PUBLISHED", "legal cleared");
    await importCodes(invCtx(f), v.id, { payloadKind: "ACCOUNT", codes: [{ code: "login:hero1@test / pass:secret1" }] });
    expect((await getVariantSnapshot(f.app.db, v.id))?.sellable).toBe(true);
    expect((await listPublished(f.app.db, { type: "GAME_ACCOUNT", limit: 50 })).items.some((x) => x.variantId === v.id)).toBe(true);

    // Revoking legal clearance immediately prevents new sales & new publication without rewriting existing rows
    await recordLegalClearance(ctx("all", "owner-1"), { kind: "REVOKED", reference: "LEGAL-HOLD-2026-02", note: "Temporary legal hold on game accounts" });
    expect((await getGameAccountClearance(f.app.db)).cleared).toBe(false);
    expect((await getVariantSnapshot(f.app.db, v.id))?.sellable).toBe(false);
    expect((await getPriceableVariants(f.app.db, [v.id]))[0]?.sellable).toBe(false);
    expect((await listPublished(f.app.db, { type: "GAME_ACCOUNT", limit: 50 })).items.some((x) => x.variantId === v.id)).toBe(false);
    expect((await err(gatewayCheckout(f, userId(), [{ variantId: v.id, quantity: 1 }]))).code).toBe("CATALOG_NOT_SELLABLE");

    // Append-only guarantee on catalog_legal_clearances
    expect(await sqlCode("delete from catalog_legal_clearances")).not.toBe("ok");
    expect(await sqlCode("update catalog_legal_clearances set kind = 'CLEARED'")).not.toBe("ok");
    expect(await appSqlCode("delete from catalog_legal_clearances")).toBe("42501");

    // Re-clear for the remaining B2-STOCK tests in this suite
    await recordLegalClearance(ctx("all", "owner-1"), { kind: "CLEARED", reference: "LEGAL-MEMO-2026-03", note: "Re-cleared for subsequent tests" });
  });
});

describe("B2-STOCK: explicit validated game-account strategies", () => {
  it("supports PRELOADED_INVENTORY (AUTO_CODE), PER_ORDER_CREATION (MANUAL), and SUPPLIER_PROVISIONING (SUPPLIER_API) with strategy snapshots", async () => {
    const w = await gameWorld();
    const p = await createProduct(ctx(), { type: "GAME_ACCOUNT", brandId: f.base.brand, categoryId: f.base.category, gameId: w.game, slug: uniq("strat"), name: "Multi-Strategy Account" });

    // Mismatched strategy rejected
    expect(
      (await err(createVariant(ctx(), p.id, { sku: uniq("BAD"), name: "Bad", fulfillmentMethod: "AUTO_CODE", accountStrategy: "PER_ORDER_CREATION", platformId: w.platform, price: 1_000_000 }))).code,
    ).toBe("CATALOG_INVALID");

    // Non-GAME_ACCOUNT with accountStrategy rejected
    const gc = await createProduct(ctx(), { type: "GIFT_CARD", brandId: f.base.brand, categoryId: f.base.category, slug: uniq("gc"), name: "Gift" });
    expect(
      (await err(createVariant(ctx(), gc.id, { sku: uniq("GCBAD"), name: "Bad GC", fulfillmentMethod: "AUTO_CODE", accountStrategy: "PRELOADED_INVENTORY", price: 500_000 }))).code,
    ).toBe("CATALOG_INVALID");

    const vPre = await createVariant(ctx(), p.id, { sku: uniq("PRE"), name: "Preloaded", fulfillmentMethod: "AUTO_CODE", accountStrategy: "PRELOADED_INVENTORY", platformId: w.platform, price: 1_500_000 });
    const vMan = await createVariant(ctx(), p.id, { sku: uniq("MAN"), name: "Per-order", fulfillmentMethod: "MANUAL", accountStrategy: "PER_ORDER_CREATION", platformId: w.platform, price: 1_600_000 });
    const vSup = await createVariant(ctx(), p.id, { sku: uniq("SUP"), name: "Supplier", fulfillmentMethod: "SUPPLIER_API", accountStrategy: "SUPPLIER_PROVISIONING", platformId: w.platform, price: 1_700_000 });

    for (const vid of [vPre.id, vMan.id, vSup.id]) await setGameAccountAttributes(ctx(), vid, ATTRS);
    await setProductStatus(ctx(), p.id, "PUBLISHED", "publish game account product");
    for (const vid of [vPre.id, vMan.id, vSup.id]) await setVariantStatus(ctx(), vid, "PUBLISHED", "publish variant");

    // Preloaded uses digital_codes reservation; per-order uses counted stock; supplier uses no local reservation
    await importCodes(invCtx(f), vPre.id, { payloadKind: "ACCOUNT", codes: [{ code: "preloaded:user@test:pw12345" }] });
    await adjustStock(invCtx(f), vMan.id, 3, "manual capacity");

    const oPre = await gatewayCheckout(f, userId(), [{ variantId: vPre.id, quantity: 1 }]);
    const oMan = await gatewayCheckout(f, userId(), [{ variantId: vMan.id, quantity: 1 }]);
    const oSup = await gatewayCheckout(f, userId(), [{ variantId: vSup.id, quantity: 1 }]);

    const snap = async (orderId: string) => (await f.t.pool.query("select snapshot from order_items where order_id = $1", [orderId])).rows[0].snapshot;
    expect((await snap(oPre.orderId)).accountStrategy).toBe("PRELOADED_INVENTORY");
    expect((await snap(oMan.orderId)).accountStrategy).toBe("PER_ORDER_CREATION");
    expect((await snap(oSup.orderId)).accountStrategy).toBe("SUPPLIER_PROVISIONING");

    // Supplier provisioning order did NOT create a local inventory reservation, while preloaded and manual did
    expect((await f.t.pool.query("select reservation_id from orders where id = $1", [oPre.orderId])).rows[0].reservation_id).not.toBeNull();
    expect((await f.t.pool.query("select reservation_id from orders where id = $1", [oMan.orderId])).rows[0].reservation_id).not.toBeNull();
    expect((await f.t.pool.query("select reservation_id from orders where id = $1", [oSup.orderId])).rows[0].reservation_id).toBeNull();

    // Protected fulfillment-method change on DRAFT GAME_ACCOUNT updates account_strategy consistently
    const vSwitch = await createVariant(ctx(), p.id, { sku: uniq("SW"), name: "Switchable", fulfillmentMethod: "MANUAL", platformId: w.platform, price: 1_200_000 });
    expect((await getVariantSnapshot(f.app.db, vSwitch.id))?.accountStrategy).toBe("PER_ORDER_CREATION");
    await changeFulfillmentMethod(ctx(), vSwitch.id, { to: "AUTO_CODE", reason: "migrating to preloaded stock" });
    expect((await getVariantSnapshot(f.app.db, vSwitch.id))?.accountStrategy).toBe("PRELOADED_INVENTORY");
  });
});

describe("C-2c: published incompatible variants blocked from new sales without rewriting rows", () => {
  it("marks an already-published incompatible variant non-sellable and refuses checkout until corrected via protected change", async () => {
    const gp = await createProduct(ctx(), { type: "GIFT_CARD", brandId: f.base.brand, categoryId: f.base.category, slug: uniq("c2c"), name: "Grandfathered GC" });
    await setProductStatus(ctx(), gp.id, "PUBLISHED", "publish gift card product");
    const legacyId = crypto.randomUUID();
    const c = await f.t.pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('app.actor_id', 'legacy-seed', true), set_config('app.reason', 'grandfathered published variant', true)");
      await c.query("insert into product_type_fulfillment (product_type, method) values ('GIFT_CARD', 'MANUAL')");
      await c.query(
        "insert into product_variants (id, product_id, sku, name, fulfillment_method, price, status, availability, created_at, updated_at) values ($1, $2, $3, 'Legacy Published', 'MANUAL', 1000000, 'DRAFT', 'AVAILABLE', now(), now())",
        [legacyId, gp.id, uniq("C2C")],
      );
      await c.query("update product_variants set status = 'PUBLISHED' where id = $1", [legacyId]);
      await c.query("delete from product_type_fulfillment where product_type = 'GIFT_CARD' and method = 'MANUAL'");
      await c.query("commit");
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }

    // Row was NOT rewritten: still PUBLISHED + MANUAL in DB
    const row = (await f.t.pool.query("select status, fulfillment_method from product_variants where id = $1", [legacyId])).rows[0];
    expect(row).toEqual({ status: "PUBLISHED", fulfillment_method: "MANUAL" });

    // Server-side reads mark it non-sellable and omit it from listPublished
    expect((await getVariantSnapshot(f.app.db, legacyId))?.sellable).toBe(false);
    expect((await getPriceableVariants(f.app.db, [legacyId]))[0]?.sellable).toBe(false);
    expect((await listPublished(f.app.db, { type: "GIFT_CARD", limit: 100 })).items.some((x) => x.variantId === legacyId)).toBe(false);

    // Checkout refuses new sales
    expect((await err(gatewayCheckout(f, userId(), [{ variantId: legacyId, quantity: 1 }]))).code).toBe("CATALOG_NOT_SELLABLE");

    // Once unpublished, corrected via protected change, and republished, it becomes sellable again
    await setVariantStatus(ctx(), legacyId, "DRAFT", "unpublish incompatible variant");
    await changeFulfillmentMethod(ctx(), legacyId, { to: "AUTO_CODE", reason: "fix incompatible gift card method" });
    await setVariantStatus(ctx(), legacyId, "PUBLISHED", "republish fixed gift card");
    expect((await getVariantSnapshot(f.app.db, legacyId))?.sellable).toBe(true);
  });
});

describe("OPS-2a & OPS-2b: trusted expiry visibility and non-destructive replacement codes", () => {
  it("OPS-2a: exposes expiresAt to the owning customer only when supplied on the inventory code (never invented)", async () => {
    const p = await createProduct(ctx(), { type: "GIFT_CARD", brandId: f.base.brand, categoryId: f.base.category, slug: uniq("exp"), name: "Expiry Card" });
    await setProductStatus(ctx(), p.id, "PUBLISHED", "publish");
    const vWith = await createVariant(ctx(), p.id, { sku: uniq("EW"), name: "With Expiry", fulfillmentMethod: "AUTO_CODE", price: 500_000 });
    const vWithout = await createVariant(ctx(), p.id, { sku: uniq("EN"), name: "No Expiry", fulfillmentMethod: "AUTO_CODE", price: 500_000 });
    await setVariantStatus(ctx(), vWith.id, "PUBLISHED", "publish");
    await setVariantStatus(ctx(), vWithout.id, "PUBLISHED", "publish");

    const trustedExpiry = new Date(f.clock.now().getTime() + 90 * 86_400_000);
    await importCodes(invCtx(f), vWith.id, { payloadKind: "CODE", codes: [{ code: "EXP-CODE-TRUSTED-01", expiresAt: trustedExpiry }] });
    await importCodes(invCtx(f), vWithout.id, { payloadKind: "CODE", codes: [{ code: "EXP-CODE-NO-DATE-01" }] });

    const customer = userId();
    const o = await gatewayCheckout(f, customer, [
      { variantId: vWith.id, quantity: 1 },
      { variantId: vWithout.id, quantity: 1 },
    ]);
    f.gateway.script(o.gatewayRef, { status: "PAID", amount: o.total });
    await confirmGatewayPayment(ordersDeps(f), { gatewayRef: o.gatewayRef, eventKey: "ev-ops2a" });

    const itemRows = (await f.t.pool.query("select id, variant_id from order_items where order_id = $1", [o.orderId])).rows as { id: string; variant_id: string }[];
    const refWith = `${itemRows.find((r) => r.variant_id === vWith.id)!.id}#1`;
    const refWithout = `${itemRows.find((r) => r.variant_id === vWithout.id)!.id}#1`;
    const itemRefs = [refWith, refWithout];
    const list = await listDeliveriesForUser(f.app.db, customer, itemRefs);
    expect(list).toHaveLength(2);
    const dWith = list.find((d) => d.orderItemRef === refWith)!;
    const dWithout = list.find((d) => d.orderItemRef === refWithout)!;
    expect(dWith.expiresAt?.toISOString()).toBe(trustedExpiry.toISOString());
    expect(dWithout.expiresAt).toBeNull();

    // IDOR: another user gets nothing
    expect(await listDeliveriesForUser(f.app.db, userId(), itemRefs)).toEqual([]);
    // deliveryStatus also returns the trusted expiry
    expect((await deliveryStatus(f.app.db, dWith.orderItemRef)).expiresAt?.toISOString()).toBe(trustedExpiry.toISOString());
    expect((await deliveryStatus(f.app.db, dWithout.orderItemRef)).expiresAt).toBeNull();
  });

  it("OPS-2b: preserves expired/void original code untouched and creates replacement as a linked new inventory record", async () => {
    const p = await createProduct(ctx(), { type: "GIFT_CARD", brandId: f.base.brand, categoryId: f.base.category, slug: uniq("rep"), name: "Replaceable Card" });
    const v = await createVariant(ctx(), p.id, { sku: uniq("REP"), name: "Rep Variant", fulfillmentMethod: "AUTO_CODE", price: 500_000 });
    const soon = new Date(f.clock.now().getTime() + 60_000);
    await importCodes(invCtx(f), v.id, { payloadKind: "CODE", codes: [{ code: "ORIG-CODE-0001", expiresAt: soon }, { code: "ACTIVE-CODE-0002" }] });

    const [origRow, activeRow] = (await f.t.pool.query("select id, status, code_fp, source from digital_codes where variant_id = $1 order by expires_at nulls last", [v.id])).rows as {
      id: string;
      status: string;
      code_fp: Buffer;
      source: string;
    }[];
    expect(origRow!.source).toBe("IMPORT");

    // Cannot replace an AVAILABLE code
    expect((await err(replaceCode(invCtx(f), activeRow!.id, { code: "REPL-FOR-ACTIVE-01", reason: "cannot replace available code" }))).code).toBe("INVENTORY_INVALID");

    // Advance clock and expire the due code
    f.clock.advance(120_000);
    expect((await expireDueCodes(f.app.db, f.clock)).expired).toBeGreaterThanOrEqual(1);
    const beforeOrig = (await f.t.pool.query("select * from digital_codes where id = $1", [origRow!.id])).rows[0];
    expect(beforeOrig.status).toBe("EXPIRED");

    // Permission required
    expect((await err(replaceCode(invCtx(f, []), origRow!.id, { code: "REPL-UNAUTH-01", reason: "supplier replacement" }))).code).toBe("AUTH_FORBIDDEN");

    // Cannot reuse the exact same secret as the expired code (duplicate fingerprint across active pepper)
    expect((await err(replaceCode(invCtx(f), origRow!.id, { code: "ORIG-CODE-0001", reason: "duplicate secret rejected" }))).code).toBe("INVENTORY_INVALID");

    // Valid replacement creates a brand-new AVAILABLE row linked to original
    const newExpiry = new Date(f.clock.now().getTime() + 180 * 86_400_000);
    const replaced = await replaceCode(invCtx(f), origRow!.id, { code: "SUPPLIER-REPL-9999", expiresAt: newExpiry, reason: "Supplier issued replacement for expired code" });
    expect(replaced.codeId).not.toBe(origRow!.id);

    const afterOrig = (await f.t.pool.query("select * from digital_codes where id = $1", [origRow!.id])).rows[0];
    expect(afterOrig).toEqual(beforeOrig); // Original record preserved byte-for-byte!

    const newRow = (await f.t.pool.query("select id, status, source, replaces_code_id, code_fp, expires_at from digital_codes where id = $1", [replaced.codeId])).rows[0];
    expect(newRow.status).toBe("AVAILABLE");
    expect(newRow.source).toBe("SUPPLIER_REPLACEMENT");
    expect(newRow.replaces_code_id).toBe(origRow!.id);
    expect(newRow.code_fp.equals(origRow!.code_fp)).toBe(false);
    expect(new Date(newRow.expires_at).toISOString()).toBe(newExpiry.toISOString());

    // Cannot replace the same expired code twice (unique partial index digital_codes_replaces_uq)
    expect((await err(replaceCode(invCtx(f), origRow!.id, { code: "SUPPLIER-REPL-SECOND", reason: "second replacement forbidden" }))).code).toBe("INVENTORY_INVALID");

    // Replacement linkage and source are immutable
    expect(await sqlCode("update digital_codes set source = 'IMPORT' where id = $1", [replaced.codeId])).toBe("PI001");
    expect(await sqlCode("update digital_codes set replaces_code_id = null where id = $1", [replaced.codeId])).toBe("PI001");

    // Replacing a VOID code is also permitted
    await setCodeStatus(invCtx(f), activeRow!.id, "VOID", "defective supplier code");
    const voidRepl = await replaceCode(invCtx(f), activeRow!.id, { code: "SUPPLIER-REPL-VOID-1", reason: "replacement for voided code" });
    expect(voidRepl.codeId).not.toBe(activeRow!.id);
  });
});
