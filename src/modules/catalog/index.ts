/**
 * Module: catalog — categories, brands, regions, products, variants, price history.
 * PUBLIC API of this module: the only file other code may import (enforced by dependency-cruiser).
 * Admin use cases take an AdminContext whose `authorize` is bound to identity at the composition root
 * (catalog does not import identity). Catalog prices are NOT ledger entries.
 */
export const MODULE_NAME = "catalog" as const;
export {
  REQUIRED_USAGE_SOURCES, archiveBrandOrCategory, archiveGameOrPlatform, changeFulfillmentMethod, changePrice, createBrand, createCategory, createGame, createPlatform,
  createProduct, createRegion, createVariant, getGameAccountClearance, getProductAdmin, linkGamePlatform, linkGamePlatformRegion, listIncompatibleVariants, recordLegalClearance,
  setGameAccountAttributes, setProductStatus, setVariantAvailability, setVariantStatus, updateProduct, updateVariant,
} from "./application/admin";
export type { AdminContext, PriceChange, VariantUsageProbe, VariantUsageReport } from "./application/admin";
export { getFulfillmentCompatibility, getPriceableVariants, getPublishedProductBySlug, getVariantSnapshot, listCatalogAdminDirectory, listPublished } from "./application/queries";
export type { CatalogAdminDirectory, GameAccountAttributes, ListFilters, PriceableVariant, PublishedProductDetail, SnapshotOptions, VariantSnapshot } from "./application/queries";
export { CATALOG_PERMISSIONS } from "./domain/permissions";
export type { CatalogPermissionDef } from "./domain/permissions";
export { ACCOUNT_STRATEGIES, FULFILLMENT_COMPATIBILITY, FULFILLMENT_METHODS, METHOD_STRATEGY, PRODUCT_TYPES, PUBLICATION_TRANSITIONS, STRATEGY_METHOD, looksLikeCredentialKey, resolveAccountStrategy } from "./domain/rules";
export type { AccountStrategy, Availability, FulfillmentMethod, ProductType, PublicationStatus } from "./domain/rules";
