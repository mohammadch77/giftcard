import { sql } from "drizzle-orm";
import { CATALOG_PERMISSIONS } from "@/modules/catalog";
import type { VariantUsageProbe } from "@/modules/catalog";
import { FULFILLMENT_PERMISSIONS, fulfillmentVariantUsage } from "@/modules/fulfillment";
import { IDENTITY_PERMISSIONS, PermissionCatalog, createIdentity } from "@/modules/identity";
import type { Identity } from "@/modules/identity";
import { INVENTORY_PERMISSIONS, inventoryVariantUsage } from "@/modules/inventory";
import { NOTIFICATION_PERMISSIONS } from "@/modules/notifications";
import { ORDER_PERMISSIONS, REFUND_PERMISSIONS, loadOrderPostingPolicy, orderVariantUsage } from "@/modules/orders";
import type { OrdersDeps } from "@/modules/orders";
import { PAYMENT_PERMISSIONS } from "@/modules/payments";
import { SUPPLIER_PERMISSIONS, supplierVariantUsage } from "@/modules/suppliers";
import type { SupplierDeps } from "@/modules/suppliers";
import { WALLET_PERMISSIONS } from "@/modules/wallet";
import { systemClock } from "@/platform/clock";
import type { Clock } from "@/platform/clock";
import { createKeyProvider, createPaymentGateway, createSmsProvider, createSupplierAdapters } from "@/platform/composition";
import { loadEnv } from "@/platform/config";
import type { Env } from "@/platform/config";
import type { KeyProvider } from "@/platform/crypto";
import { createDatabase } from "@/platform/db";
import type { Database, DatabaseHandle } from "@/platform/db";
import { configureLogger } from "@/platform/logging";
import type { PaymentGateway } from "@/platform/payment-gateway";
import type { SmsProvider } from "@/platform/sms";
import type { SupplierAdapterRegistry } from "@/platform/supplier-adapter";
import type { WorkerDeps } from "@/worker/jobs";

export interface AppRuntime {
  readonly env: Env;
  readonly handle: DatabaseHandle;
  readonly db: Database;
  readonly clock: Clock;
  readonly keys: KeyProvider;
  readonly sms: SmsProvider;
  readonly gateway: PaymentGateway;
  readonly adapters: SupplierAdapterRegistry;
  readonly catalog: PermissionCatalog;
  readonly identity: Identity;
  /** C-2d: all four mandatory module usage probes for protected fulfillment-method changes. */
  readonly usageProbes: readonly VariantUsageProbe[];
  getOrdersDeps(): Promise<OrdersDeps>;
  getSupplierDeps(): SupplierDeps;
  getWorkerDeps(): Promise<WorkerDeps>;
  checkDatabaseReady(): Promise<boolean>;
}

/** Build the complete permission catalog covering every business module. */
export function createFullPermissionCatalog(): PermissionCatalog {
  const catalog = new PermissionCatalog();
  catalog.register([
    ...IDENTITY_PERMISSIONS,
    ...CATALOG_PERMISSIONS,
    ...INVENTORY_PERMISSIONS,
    ...PAYMENT_PERMISSIONS,
    ...WALLET_PERMISSIONS,
    ...SUPPLIER_PERMISSIONS,
    ...FULFILLMENT_PERMISSIONS,
    ...ORDER_PERMISSIONS,
    ...REFUND_PERMISSIONS,
    ...NOTIFICATION_PERMISSIONS,
  ]);
  return catalog;
}

let cachedRuntime: AppRuntime | null = null;

/** Lazily construct and cache the process-wide server composition root (never touches test doubles in production). */
export function getRuntime(): AppRuntime {
  if (cachedRuntime) return cachedRuntime;
  const env = loadEnv();
  configureLogger({ level: env.LOG_LEVEL });
  const handle = createDatabase(env.DATABASE_URL, 10);
  const db = handle.db;
  const clock = systemClock;
  const keys = createKeyProvider(env);
  const sms = createSmsProvider(env);
  const gateway = createPaymentGateway(env);
  const adapters = createSupplierAdapters(env);
  const catalog = createFullPermissionCatalog();
  const identity = createIdentity({ db, keys, sms, clock, catalog });
  const usageProbes: readonly VariantUsageProbe[] = [
    inventoryVariantUsage,
    fulfillmentVariantUsage,
    supplierVariantUsage,
    orderVariantUsage,
  ];

  const getOrdersDeps = async (): Promise<OrdersDeps> => {
    const policy = await loadOrderPostingPolicy(db);
    return { db, clock, gateway, policy };
  };

  const getSupplierDeps = (): SupplierDeps => ({ adapters, keys, clock });

  const getWorkerDeps = async (): Promise<WorkerDeps> => ({
    db,
    clock,
    orders: await getOrdersDeps(),
    suppliers: getSupplierDeps(),
    sms,
    outboxBatchSize: env.OUTBOX_BATCH_SIZE,
  });

  const checkDatabaseReady = async (): Promise<boolean> => {
    try {
      await db.execute(sql`select 1`);
      return true;
    } catch {
      return false;
    }
  };

  cachedRuntime = {
    env,
    handle,
    db,
    clock,
    keys,
    sms,
    gateway,
    adapters,
    catalog,
    identity,
    usageProbes,
    getOrdersDeps,
    getSupplierDeps,
    getWorkerDeps,
    checkDatabaseReady,
  };
  return cachedRuntime;
}
