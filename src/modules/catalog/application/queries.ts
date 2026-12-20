import { sql } from "drizzle-orm";
import type { Database, Tx } from "@/platform/db";
import { DomainError } from "@/platform/errors";
import { isUuid } from "@/platform/ids";
import type { AccountStrategy, Availability, FulfillmentMethod, ProductType } from "../domain/rules";

type Ts = Date | string | null;
const toDate = (v: Ts): Date | null => (v === null ? null : v instanceof Date ? v : new Date(v.replace(" ", "T").replace(/(\.\d{3})\d*/, "$1").replace(/([+-]\d{2})$/, "$1:00")));
const num = (v: string | number | null): number | null => (v === null ? null : Number(v));

/** Price facts needed by the pricing module — nothing else leaves the catalog for pricing. */
export interface PriceableVariant {
  variantId: string;
  price: number;
  salePrice: number | null;
  saleStartsAt: Date | null;
  saleEndsAt: Date | null;
  /** Published variant under a published product AND currently available. */
  sellable: boolean;
}

const MAX_IDS = 100;
function idList(ids: readonly string[]) {
  if (ids.length === 0 || ids.length > MAX_IDS) throw new DomainError("CATALOG_INVALID", `1..${MAX_IDS} variant ids expected`);
  for (const id of ids) if (!isUuid(id)) throw new DomainError("CATALOG_INVALID", "invalid variant id");
  return sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `);
}

/**
 * Price rows for pricing. With `lockShare` the rows are locked FOR SHARE until the caller's transaction ends,
 * so a concurrent price change waits and a quote can never mix two price generations.
 */
const SELLABLE_EXPR = sql`(
  v.status = 'PUBLISHED'
  and p.status = 'PUBLISHED'
  and v.availability = 'AVAILABLE'
  and exists (select 1 from product_type_fulfillment ptf where ptf.product_type = p.type and ptf.method = v.fulfillment_method)
  and (p.type <> 'GAME_ACCOUNT' or coalesce((select c.kind = 'CLEARED' from catalog_legal_clearances c where c.scope = 'GAME_ACCOUNT_PUBLICATION' order by c.id desc limit 1), false))
)`;

export async function getPriceableVariants(tx: Tx | Database, ids: readonly string[], opts: { lockShare?: boolean } = {}): Promise<PriceableVariant[]> {
  const r = await tx.execute(
    sql`select v.id, v.price, v.sale_price, v.sale_starts_at, v.sale_ends_at, ${SELLABLE_EXPR} as sellable
          from product_variants v join products p on p.id = v.product_id
         where v.id in (${idList(ids)}) order by v.id ${opts.lockShare ? sql`for share of v` : sql``}`,
  );
  return (r.rows as { id: string; price: string; sale_price: string | null; sale_starts_at: Ts; sale_ends_at: Ts; sellable: boolean }[]).map((x) => ({
    variantId: x.id, price: Number(x.price), salePrice: num(x.sale_price), saleStartsAt: toDate(x.sale_starts_at), saleEndsAt: toDate(x.sale_ends_at), sellable: x.sellable,
  }));
}

/** Customer-facing DTO: explicit column list; only descriptive data (no costs/suppliers exist in the catalog). */
export interface VariantSnapshot {
  variantId: string;
  productId: string;
  productSlug: string;
  productName: string;
  productType: ProductType;
  brand: { slug: string; name: string };
  sku: string;
  name: string;
  regionCode: string | null;
  faceValue: number | null;
  faceCurrency: string | null;
  durationDays: number | null;
  fulfillmentMethod: FulfillmentMethod;
  /** B2-STOCK: explicit fulfillment strategy for GAME_ACCOUNT variants (null for other product types). */
  accountStrategy: AccountStrategy | null;
  attrs: Record<string, string | number | boolean>;
  /** P1-B: first-class game / platform (null when the product is not tied to one) and, for GAME_ACCOUNT variants, the typed PUBLIC attributes. */
  game: { slug: string; name: string } | null;
  platform: { slug: string; name: string } | null;
  accountAttributes: GameAccountAttributes | null;
  availability: Availability;
  sellable: boolean;
}

export interface GameAccountAttributes { accountType: string; level: number | null; includedItems: string[]; features: string[] }

const SNAPSHOT_SELECT = sql`select v.id as variant_id, p.id as product_id, p.slug as product_slug, p.name as product_name, p.type as product_type, b.slug as brand_slug, b.name as brand_name,
  v.sku, v.name, r.code as region_code, v.face_value, v.face_currency, v.duration_days, v.fulfillment_method, v.account_strategy, v.attrs, v.availability,
  g.slug as game_slug, g.name as game_name, pl.slug as platform_slug, pl.name as platform_name,
  ga.account_type, ga.level as account_level, ga.included_items, ga.features,
  ${SELLABLE_EXPR} as sellable
  from product_variants v join products p on p.id = v.product_id join brands b on b.id = p.brand_id left join regions r on r.id = v.region_id
  left join games g on g.id = p.game_id left join platforms pl on pl.id = v.platform_id left join game_account_attributes ga on ga.variant_id = v.id`;

function toSnapshot(x: Record<string, unknown>): VariantSnapshot {
  return {
    variantId: x.variant_id as string, productId: x.product_id as string, productSlug: x.product_slug as string, productName: x.product_name as string,
    productType: x.product_type as ProductType, brand: { slug: x.brand_slug as string, name: x.brand_name as string }, sku: x.sku as string, name: x.name as string,
    regionCode: (x.region_code as string | null) ?? null, faceValue: num(x.face_value as string | number | null), faceCurrency: (x.face_currency as string | null) ?? null,
    durationDays: (x.duration_days as number | null) ?? null, fulfillmentMethod: x.fulfillment_method as FulfillmentMethod,
    accountStrategy: (x.account_strategy as AccountStrategy | null) ?? null,
    attrs: x.attrs as VariantSnapshot["attrs"],
    game: x.game_slug === null || x.game_slug === undefined ? null : { slug: x.game_slug as string, name: x.game_name as string },
    platform: x.platform_slug === null || x.platform_slug === undefined ? null : { slug: x.platform_slug as string, name: x.platform_name as string },
    accountAttributes:
      x.account_type === null || x.account_type === undefined
        ? null
        : { accountType: x.account_type as string, level: (x.account_level as number | null) ?? null, includedItems: x.included_items as string[], features: x.features as string[] },
    availability: x.availability as Availability, sellable: x.sellable as boolean,
  };
}

/** What orders will snapshot at purchase. Works for any state (history must keep resolving); check `sellable`. */
export interface SnapshotOptions {
  /** Lock the variant row FOR SHARE until the caller's transaction ends: a concurrent protected change (FOR UPDATE) then waits, and a reservation can never be built on a method that is being changed. */
  lockShare?: boolean;
}

export async function getVariantSnapshot(db: Database | Tx, variantId: string, opts: SnapshotOptions = {}): Promise<VariantSnapshot | null> {
  if (!isUuid(variantId)) return null;
  const r = await db.execute(sql`${SNAPSHOT_SELECT} where v.id = ${variantId} ${opts.lockShare ? sql`for share of v` : sql``}`);
  return r.rows[0] ? toSnapshot(r.rows[0] as Record<string, unknown>) : null;
}

export interface ListFilters { brandSlug?: string; categorySlug?: string; type?: ProductType; limit?: number; after?: string }

/** Published and currently sellable variants, keyset-paginated by variant id. Uses products_listing_idx. */
export async function listPublished(db: Database | Tx, f: ListFilters = {}): Promise<{ items: VariantSnapshot[]; next: string | null }> {
  const limit = Math.min(Math.max(f.limit ?? 24, 1), 100);
  if (f.after !== undefined && !isUuid(f.after)) throw new DomainError("CATALOG_INVALID", "invalid cursor");
  const conds = [SELLABLE_EXPR];
  if (f.brandSlug) conds.push(sql`b.slug = ${f.brandSlug}`);
  if (f.type) conds.push(sql`p.type = ${f.type}`);
  if (f.categorySlug) conds.push(sql`p.category_id = (select id from categories where slug = ${f.categorySlug})`);
  if (f.after) conds.push(sql`v.id > ${f.after}::uuid`);
  const r = await db.execute(sql`${SNAPSHOT_SELECT} where ${sql.join(conds, sql` and `)} order by v.id limit ${limit + 1}`);
  const items = (r.rows as Record<string, unknown>[]).map(toSnapshot);
  const more = items.length > limit;
  const page = more ? items.slice(0, limit) : items;
  return { items: page, next: more ? page[page.length - 1]!.variantId : null };
}

/**
 * The fulfilment-compatibility rules (table product_type_fulfillment, C-2) in force RIGHT NOW for the given product types.
 * Orders snapshot this at checkout so a later tightening of the matrix never rewrites what an old order was sold under.
 */
export async function getFulfillmentCompatibility(db: Database | Tx, types: readonly string[]): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  if (types.length === 0) return out;
  const r = await db.execute(sql`select product_type, method from product_type_fulfillment where product_type in (${sql.join(types.map((t) => sql`${t}`), sql`, `)}) order by product_type, method`);
  for (const row of r.rows as { product_type: string; method: string }[]) (out[row.product_type] ??= []).push(row.method);
  return out;
}

export interface PublishedProductDetail {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  productType: ProductType;
  brand: { slug: string; name: string };
  category: { slug: string; name: string };
  variants: VariantSnapshot[];
}

/** Public storefront detail view for a published product slug with all its sellable variants. */
export async function getPublishedProductBySlug(db: Database | Tx, slug: string): Promise<PublishedProductDetail | null> {
  const clean = slug.trim().toLowerCase();
  if (!clean || clean.length > 160) return null;
  const prod = await db.execute(
    sql`select p.id, p.slug, p.name, p.description, p.type, b.slug as brand_slug, b.name as brand_name, c.slug as category_slug, c.name as category_name
          from products p join brands b on b.id = p.brand_id join categories c on c.id = p.category_id
         where p.slug = ${clean} and p.status = 'PUBLISHED' limit 1`,
  );
  const row = prod.rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  const vars = await db.execute(sql`${SNAPSHOT_SELECT} where p.id = ${row.id as string} and ${SELLABLE_EXPR} order by v.face_value asc nulls last, v.price asc, v.id asc`);
  const variants = (vars.rows as Record<string, unknown>[]).map(toSnapshot);
  return {
    id: row.id as string,
    slug: row.slug as string,
    name: row.name as string,
    description: (row.description as string | null) ?? null,
    productType: row.type as ProductType,
    brand: { slug: row.brand_slug as string, name: row.brand_name as string },
    category: { slug: row.category_slug as string, name: row.category_name as string },
    variants,
  };
}

export interface CatalogAdminDirectory {
  brands: { id: string; slug: string; name: string; status: string }[];
  categories: { id: string; slug: string; name: string; status: string }[];
  regions: { id: string; code: string; name: string }[];
  products: {
    id: string;
    slug: string;
    name: string;
    type: ProductType;
    status: string;
    brandId: string;
    brandName: string;
    categoryId: string;
    categoryName: string;
    variants: {
      id: string;
      sku: string;
      name: string;
      regionCode: string | null;
      faceValue: number | null;
      faceCurrency: string | null;
      fulfillmentMethod: FulfillmentMethod;
      priceRial: number;
      salePriceRial: number | null;
      status: string;
      availability: Availability;
    }[];
  }[];
}

/** Admin catalog directory: brands, categories, regions, and products with their variants (draft + published). */
export async function listCatalogAdminDirectory(db: Database | Tx): Promise<CatalogAdminDirectory> {
  const [bRes, cRes, rRes, pRes, vRes] = await Promise.all([
    db.execute(sql`select id, slug, name, status from brands order by name asc`),
    db.execute(sql`select id, slug, name, status from categories order by sort_order asc, name asc`),
    db.execute(sql`select id, code, name from regions order by code asc`),
    db.execute(sql`select p.id, p.slug, p.name, p.type, p.status, p.brand_id, b.name as brand_name, p.category_id, c.name as category_name
                     from products p join brands b on b.id = p.brand_id join categories c on c.id = p.category_id
                    order by p.created_at desc limit 200`),
    db.execute(sql`select v.id, v.product_id, v.sku, v.name, r.code as region_code, v.face_value, v.face_currency,
                          v.fulfillment_method, v.price, v.sale_price, v.status, v.availability
                     from product_variants v left join regions r on r.id = v.region_id
                    order by v.created_at desc limit 500`),
  ]);

  const byProduct = new Map<string, CatalogAdminDirectory["products"][number]["variants"]>();
  for (const row of vRes.rows as Record<string, unknown>[]) {
    const pid = row.product_id as string;
    const list = byProduct.get(pid) ?? [];
    list.push({
      id: row.id as string,
      sku: row.sku as string,
      name: row.name as string,
      regionCode: (row.region_code as string | null) ?? null,
      faceValue: num(row.face_value as string | number | null),
      faceCurrency: (row.face_currency as string | null) ?? null,
      fulfillmentMethod: row.fulfillment_method as FulfillmentMethod,
      priceRial: Number(row.price),
      salePriceRial: num(row.sale_price as string | number | null),
      status: row.status as string,
      availability: row.availability as Availability,
    });
    byProduct.set(pid, list);
  }

  return {
    brands: (bRes.rows as Record<string, unknown>[]).map((x) => ({ id: x.id as string, slug: x.slug as string, name: x.name as string, status: x.status as string })),
    categories: (cRes.rows as Record<string, unknown>[]).map((x) => ({ id: x.id as string, slug: x.slug as string, name: x.name as string, status: x.status as string })),
    regions: (rRes.rows as Record<string, unknown>[]).map((x) => ({ id: x.id as string, code: x.code as string, name: x.name as string })),
    products: (pRes.rows as Record<string, unknown>[]).map((x) => ({
      id: x.id as string,
      slug: x.slug as string,
      name: x.name as string,
      type: x.type as ProductType,
      status: x.status as string,
      brandId: x.brand_id as string,
      brandName: x.brand_name as string,
      categoryId: x.category_id as string,
      categoryName: x.category_name as string,
      variants: byProduct.get(x.id as string) ?? [],
    })),
  };
}
