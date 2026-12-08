import { z } from "zod";
import { DomainError } from "@/platform/errors";
import { rialPrice } from "@/platform/money";
import type { Rial } from "@/platform/money";

export const PRODUCT_TYPES = ["GIFT_CARD", "GAME_ACCOUNT", "GAME_SUBSCRIPTION", "STREAMING_SUBSCRIPTION", "DIGITAL_SERVICE", "OTHER"] as const;
export const FULFILLMENT_METHODS = ["AUTO_CODE", "MANUAL", "SUPPLIER_API"] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];
export type FulfillmentMethod = (typeof FULFILLMENT_METHODS)[number];

/**
 * B2-STOCK: explicit, validated game-account fulfillment strategies with distinct reservation lifecycles:
 *  - PRELOADED_INVENTORY (AUTO_CODE): sealed preloaded accounts in inventory, reserved per unit before fulfillment;
 *  - PER_ORDER_CREATION (MANUAL): counted capacity held at checkout, account created/delivered by admin after purchase;
 *  - SUPPLIER_PROVISIONING (SUPPLIER_API): no local reservation; provisioned via supplier after purchase.
 */
export const ACCOUNT_STRATEGIES = ["PRELOADED_INVENTORY", "PER_ORDER_CREATION", "SUPPLIER_PROVISIONING"] as const;
export type AccountStrategy = (typeof ACCOUNT_STRATEGIES)[number];
export const STRATEGY_METHOD: Readonly<Record<AccountStrategy, FulfillmentMethod>> = {
  PRELOADED_INVENTORY: "AUTO_CODE",
  PER_ORDER_CREATION: "MANUAL",
  SUPPLIER_PROVISIONING: "SUPPLIER_API",
};
export const METHOD_STRATEGY: Readonly<Record<FulfillmentMethod, AccountStrategy>> = {
  AUTO_CODE: "PRELOADED_INVENTORY",
  MANUAL: "PER_ORDER_CREATION",
  SUPPLIER_API: "SUPPLIER_PROVISIONING",
};

/** Validate account strategy against product type and fulfillment method. Non-GAME_ACCOUNT must not carry a strategy. */
export function resolveAccountStrategy(type: ProductType, method: FulfillmentMethod, strategy: AccountStrategy | undefined): AccountStrategy | null {
  if (type !== "GAME_ACCOUNT") {
    if (strategy !== undefined) throw new DomainError("CATALOG_INVALID", "an account strategy belongs to game-account variants only");
    return null;
  }
  const effective = strategy ?? METHOD_STRATEGY[method];
  if (STRATEGY_METHOD[effective] !== method) {
    throw new DomainError("CATALOG_INVALID", `strategy ${effective} requires fulfilment method ${STRATEGY_METHOD[effective]}, not ${method}`);
  }
  return effective;
}

export const legalClearanceInput = z.strictObject({
  kind: z.enum(["CLEARED", "REVOKED"]),
  reference: z.string().trim().min(3).max(200),
  note: z.string().trim().min(10).max(1000),
});

export type PublicationStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";
export type Availability = "AVAILABLE" | "TEMPORARILY_UNAVAILABLE";

/**
 * Fulfilment compatibility (C-2 + B2-STOCK): gift cards are automatic; game accounts support PRELOADED_INVENTORY (AUTO_CODE),
 * PER_ORDER_CREATION (MANUAL), and SUPPLIER_PROVISIONING (SUPPLIER_API); subscriptions are manual or supplier API.
 * DIGITAL_SERVICE and OTHER remain unchanged (C-2b). The database table `product_type_fulfillment` is authoritative.
 */
export const FULFILLMENT_COMPATIBILITY: Readonly<Record<ProductType, readonly FulfillmentMethod[]>> = {
  GIFT_CARD: ["AUTO_CODE"],
  GAME_ACCOUNT: ["AUTO_CODE", "MANUAL", "SUPPLIER_API"],
  GAME_SUBSCRIPTION: ["MANUAL", "SUPPLIER_API"],
  STREAMING_SUBSCRIPTION: ["MANUAL", "SUPPLIER_API"],
  DIGITAL_SERVICE: ["MANUAL", "SUPPLIER_API"],
  OTHER: ["AUTO_CODE", "MANUAL", "SUPPLIER_API"],
};

export function assertCompatible(type: ProductType, method: FulfillmentMethod): void {
  if (!FULFILLMENT_COMPATIBILITY[type].includes(method)) {
    throw new DomainError("CATALOG_INVALID", `fulfilment method ${method} is not allowed for ${type}`);
  }
}

/** Publication state machine (mirrors the DB rules). */
export const PUBLICATION_TRANSITIONS: Readonly<Record<PublicationStatus, readonly PublicationStatus[]>> = {
  DRAFT: ["PUBLISHED", "ARCHIVED"],
  PUBLISHED: ["DRAFT", "ARCHIVED"],
  ARCHIVED: [],
};

const slug = (max: number) => z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "invalid slug").max(max);
const name = (max: number) => z.string().trim().min(1).max(max);
const uuid = z.string().uuid();

export const categoryInput = z.strictObject({ slug: slug(80), name: name(120), parentId: uuid.optional(), sortOrder: z.number().int().min(-10000).max(10000).optional() });
export const brandInput = z.strictObject({ slug: slug(80), name: name(120) });
export const regionInput = z.strictObject({ code: z.string().regex(/^[A-Z]{2,8}$/), name: name(80) });
export const gameInput = z.strictObject({ slug: slug(80), name: name(160) });
export const platformInput = z.strictObject({ slug: slug(80), name: name(120) });
export const productInput = z.strictObject({
  type: z.enum(PRODUCT_TYPES), brandId: uuid, categoryId: uuid, gameId: uuid.optional(), slug: slug(120), name: name(200), description: z.string().max(5000).optional(),
});
export const productUpdate = z.strictObject({ name: name(200).optional(), description: z.string().max(5000).nullable().optional(), brandId: uuid.optional(), categoryId: uuid.optional(), gameId: uuid.nullable().optional() });

/** Keys that name a credential. The catalog is PUBLIC: such a key can never be a descriptive attribute (credentials live sealed in inventory/fulfilment only). */
const CREDENTIAL_WORDS = new Set(["pass", "passwd", "pwd", "pin", "otp", "cvv", "key", "mail", "email", "login", "auth", "cookie", "session", "recovery", "private", "2fa", "username", "user"]);
const CREDENTIAL_SUBSTRINGS = ["password", "secret", "token", "credential", "apikey", "passcode"];
export const looksLikeCredentialKey = (k: string): boolean => CREDENTIAL_SUBSTRINGS.some((x) => k.includes(x)) || k.split("_").some((w) => CREDENTIAL_WORDS.has(w));

/** Descriptive attributes only: flat object, scalar values, bounded size. NEVER put secrets or costs here (it is public). */
export const attrsSchema = z
  .record(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), z.union([z.string().max(200), z.number().finite(), z.boolean()]))
  .refine((o) => Object.keys(o).length <= 20, "too many attributes")
  .refine((o) => !Object.keys(o).some(looksLikeCredentialKey), "an attribute name looks like a credential; credentials are never catalog data");

const listText = z.string().trim().min(1).max(120);
/** B2: typed, public account attributes. `accountType` is a code (not a legal category); there is no field that can hold a login. */
export const gameAccountAttributesInput = z.strictObject({
  accountType: z.string().regex(/^[A-Z][A-Z0-9_]{1,29}$/, "account type is an UPPER_SNAKE code"),
  level: z.number().int().min(0).max(100_000).nullable().optional(),
  includedItems: z.array(listText).max(50).optional(),
  features: z.array(listText).max(30).optional(),
});
export type GameAccountAttributesInput = z.infer<typeof gameAccountAttributesInput>;
export const gamePlatformLinkInput = z.strictObject({ gameId: uuid, platformId: uuid });
export const gamePlatformRegionLinkInput = z.strictObject({ gameId: uuid, platformId: uuid, regionId: uuid });
export const fulfillmentChangeInput = z.strictObject({ to: z.enum(FULFILLMENT_METHODS), reason: z.string().trim().min(10).max(500) });

const optionalDate = z.date().nullable().optional();
export const variantInput = z.strictObject({
  sku: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/),
  name: name(200),
  fulfillmentMethod: z.enum(FULFILLMENT_METHODS),
  accountStrategy: z.enum(ACCOUNT_STRATEGIES).optional(),
  regionId: uuid.optional(),
  platformId: uuid.optional(),
  faceValue: z.number().int().positive().max(1_000_000_000).optional(),
  faceCurrency: z.string().regex(/^[A-Z]{3}$/).optional(),
  durationDays: z.number().int().min(1).max(3660).optional(),
  attrs: attrsSchema.optional(),
  price: z.number(), // validated through platform/money (integer Rial, multiple of 10)
  salePrice: z.number().nullable().optional(),
  saleStartsAt: optionalDate,
  saleEndsAt: optionalDate,
});
/** NOTE: `fulfillmentMethod` is deliberately NOT updatable here — it changes only through the protected `changeFulfillmentMethod`. */
export const variantUpdate = z.strictObject({
  name: name(200).optional(), regionId: uuid.nullable().optional(), platformId: uuid.nullable().optional(), faceValue: z.number().int().positive().max(1_000_000_000).nullable().optional(),
  faceCurrency: z.string().regex(/^[A-Z]{3}$/).nullable().optional(), durationDays: z.number().int().min(1).max(3660).nullable().optional(),
  attrs: attrsSchema.optional(),
});

export interface PriceInput { price: Rial; salePrice: Rial | null; saleStartsAt: Date | null; saleEndsAt: Date | null }

/** Validate a price change with the shared Rial primitives (no second money implementation). */
export function parsePrice(i: { price: number; salePrice?: number | null | undefined; saleStartsAt?: Date | null | undefined; saleEndsAt?: Date | null | undefined }): PriceInput {
  const price = rialPrice(i.price);
  const salePrice = i.salePrice == null ? null : rialPrice(i.salePrice);
  const saleStartsAt = i.saleStartsAt ?? null;
  const saleEndsAt = i.saleEndsAt ?? null;
  if (salePrice === null && (saleStartsAt || saleEndsAt)) throw new DomainError("CATALOG_INVALID", "a sale window needs a sale price");
  if (salePrice !== null && (salePrice <= 0 || salePrice >= price)) throw new DomainError("CATALOG_INVALID", "sale price must be above zero and below the regular price");
  if (saleStartsAt && saleEndsAt && saleEndsAt <= saleStartsAt) throw new DomainError("CATALOG_INVALID", "sale window must end after it starts");
  return { price, salePrice, saleStartsAt, saleEndsAt };
}

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new DomainError("CATALOG_INVALID", `invalid input: ${r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  return r.data;
}
