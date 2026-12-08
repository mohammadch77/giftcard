import { createHash } from "node:crypto";
import type { AdminContext as CatalogAdminContext } from "@/modules/catalog";
import type { FulfillmentAdminContext } from "@/modules/fulfillment";
import { toAuditActor } from "@/modules/identity";
import type { Actor, SecurityContext } from "@/modules/identity";
import type { InventoryAdminContext } from "@/modules/inventory";
import type { NotificationsAdminContext } from "@/modules/notifications";
import type { OrdersAdminContext, RefundAdmin } from "@/modules/orders";
import type { PaymentsAdminContext } from "@/modules/payments";
import type { SupplierAdminContext } from "@/modules/suppliers";
import type { WalletAdminContext } from "@/modules/wallet";
import { DomainError, isDomainError } from "@/platform/errors";
import { getLogger } from "@/platform/logging";
import { consumeRateLimit } from "@/platform/ratelimit";
import type { AppRuntime } from "./runtime";

export const PROD_SESSION_COOKIE = "__Host-session";
export const DEV_SESSION_COOKIE = "gs_session";

export function sessionCookieName(isProd: boolean): string {
  return isProd ? PROD_SESSION_COOKIE : DEV_SESSION_COOKIE;
}

/** Parse a single named cookie from the Cookie header without regex backtracking. */
export function parseCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export function readSessionToken(req: Request, isProd: boolean): string | null {
  const cookie = req.headers.get("cookie");
  return parseCookie(cookie, sessionCookieName(isProd)) ?? (isProd ? null : parseCookie(cookie, PROD_SESSION_COOKIE));
}

export function buildSessionCookie(token: string, expiresAt: Date, isProd: boolean): string {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  const attrs = [
    `${sessionCookieName(isProd)}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (isProd) attrs.push("Secure");
  return attrs.join("; ");
}

export function buildClearSessionCookie(isProd: boolean): string {
  const attrs = [`${sessionCookieName(isProd)}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (isProd) attrs.push("Secure");
  return attrs.join("; ");
}

/**
 * HTTP-1 CSRF defense for cookie-authenticated mutations:
 *  - Rejects `Sec-Fetch-Site: cross-site`.
 *  - Requires `Origin` (or `Referer` fallback) to match the request host/origin when present,
 *    and requires at least one of `Origin` / `Referer` / `X-Requested-With` on browser-mutating calls.
 */
export function assertSameOriginCsrf(req: Request, allowedOrigin?: string): void {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;

  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite.toLowerCase() === "cross-site") {
    throw new DomainError("AUTH_FORBIDDEN", "cross-site state-changing request blocked (CSRF)");
  }

  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");

  const expectedHost = allowedOrigin ? new URL(allowedOrigin).host : host;
  if (origin) {
    let originHost: string;
    try {
      originHost = new URL(origin).host;
    } catch {
      throw new DomainError("AUTH_FORBIDDEN", "malformed Origin header");
    }
    if (expectedHost && originHost.toLowerCase() !== expectedHost.toLowerCase()) {
      throw new DomainError("AUTH_FORBIDDEN", "Origin mismatch (CSRF)");
    }
    return;
  }

  if (referer) {
    let refHost: string;
    try {
      refHost = new URL(referer).host;
    } catch {
      throw new DomainError("AUTH_FORBIDDEN", "malformed Referer header");
    }
    if (expectedHost && refHost.toLowerCase() !== expectedHost.toLowerCase()) {
      throw new DomainError("AUTH_FORBIDDEN", "Referer mismatch (CSRF)");
    }
    return;
  }

  // Non-browser API clients without cookies may omit Origin; cookie-bearing mutations MUST present Origin or Referer.
  if (req.headers.get("cookie")) {
    throw new DomainError("AUTH_FORBIDDEN", "Origin or Referer header required for cookie-authenticated mutation (CSRF)");
  }
}

/** Derive a privacy-preserving client key from request headers for rate limiting & SecurityContext. */
export function extractSecurityContext(req: Request): SecurityContext {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  const rawIp = forwarded || realIp || "unknown";
  const clientKey = createHash("sha256").update(`ip:${rawIp}`).digest("hex").slice(0, 32);
  const userAgent = (req.headers.get("user-agent") ?? "unknown").slice(0, 200);
  return { clientKey, userAgent };
}

export async function enforceRouteRateLimit(
  rt: AppRuntime,
  req: Request,
  opts: { scope: string; limit: number; windowSeconds: number },
): Promise<void> {
  const ctx = extractSecurityContext(req);
  const rl = await consumeRateLimit(
    rt.db,
    { bucket: `http:${opts.scope}:${ctx.clientKey}`, limit: opts.limit, windowSeconds: opts.windowSeconds },
    rt.clock,
  );
  if (!rl.allowed) {
    throw new DomainError("RATE_LIMITED", "too many requests, please retry later");
  }
}

export async function requireActor(req: Request, rt: AppRuntime): Promise<Actor> {
  const token = readSessionToken(req, rt.env.NODE_ENV === "production");
  if (!token) throw new DomainError("AUTH_UNAUTHENTICATED", "authentication required");
  const actor = await rt.identity.authenticate(token);
  if (!actor) throw new DomainError("AUTH_UNAUTHENTICATED", "session expired or invalid");
  return actor;
}

export async function requireCustomer(req: Request, rt: AppRuntime): Promise<Actor> {
  const actor = await requireActor(req, rt);
  if (actor.kind !== "CUSTOMER") throw new DomainError("AUTH_FORBIDDEN", "customer session required");
  return actor;
}

export async function requireStaff(req: Request, rt: AppRuntime, permission?: string): Promise<Actor> {
  const actor = await requireActor(req, rt);
  if (actor.kind !== "STAFF") throw new DomainError("AUTH_FORBIDDEN", "staff session required");
  if (permission) {
    await rt.identity.authorize(actor, permission);
  } else if (!actor.mfaVerifiedAt) {
    throw new DomainError("AUTH_MFA_REQUIRED", "staff MFA verification required");
  }
  return actor;
}

export function buildAdminContexts(actor: Actor, rt: AppRuntime) {
  const auditActor = toAuditActor(actor);
  const authorize = (permission: string) => rt.identity.authorize(actor, permission);

  const catalog: CatalogAdminContext = {
    db: rt.db,
    clock: rt.clock,
    actor: auditActor,
    authorize,
    usage: rt.usageProbes,
  };
  const inventory: InventoryAdminContext = {
    db: rt.db,
    clock: rt.clock,
    keys: rt.keys,
    actor: auditActor,
    authorize,
  };
  const ordersRead: OrdersAdminContext = { db: rt.db, authorize };
  const refundAdmin: RefundAdmin = { actor: auditActor, authorize };
  const fulfillment: FulfillmentAdminContext = {
    db: rt.db,
    clock: rt.clock,
    keys: rt.keys,
    actor: auditActor,
    authorize,
  };
  const payments: PaymentsAdminContext = { db: rt.db, authorize };
  const wallet: WalletAdminContext = {
    db: rt.db,
    clock: rt.clock,
    actor: auditActor,
    authorize,
  };
  const suppliers: SupplierAdminContext = {
    db: rt.db,
    clock: rt.clock,
    keys: rt.keys,
    actor: auditActor,
    authorize,
  };
  const notifications: NotificationsAdminContext = { db: rt.db, authorize };

  return { auditActor, authorize, catalog, inventory, ordersRead, refundAdmin, fulfillment, payments, wallet, suppliers, notifications };
}

export function parsePagination(url: URL, defaultLimit = 24, maxLimit = 100): { limit: number; after?: string } {
  const rawLimit = Number(url.searchParams.get("limit") ?? defaultLimit);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), maxLimit) : defaultLimit;
  const after = url.searchParams.get("after")?.trim() || undefined;
  return after ? { limit, after } : { limit };
}

export async function readJsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new DomainError("INVALID_ARGUMENT", "request body must be valid JSON");
  }
}

export function jsonResponse(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(extraHeaders);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  return Response.json(data, { status, headers });
}

const DOMAIN_STATUS_MAP: Record<string, number> = {
  AUTH_UNAUTHENTICATED: 401,
  AUTH_FORBIDDEN: 403,
  AUTH_MFA_REQUIRED: 403,
  AUTH_STEP_UP_REQUIRED: 403,
  RATE_LIMITED: 429,
  INVALID_ARGUMENT: 400,
  PHONE_INVALID: 400,
  CATALOG_INVALID: 400,
  INVENTORY_INVALID: 400,
  ORDER_INVALID: 400,
  REFUND_INVALID: 400,
  WALLET_INVALID: 400,
  PAYMENT_INVALID: 400,
  SUPPLIER_INVALID: 400,
  FULFILLMENT_INVALID: 400,
  SETTINGS_INVALID: 400,
  LEDGER_INVALID: 400,
  MFA_STATE_INVALID: 400,
  CATALOG_NOT_FOUND: 404,
  INVENTORY_NOT_FOUND: 404,
  ORDER_NOT_FOUND: 404,
  REFUND_NOT_FOUND: 404,
  PAYMENT_NOT_FOUND: 404,
  SUPPLIER_NOT_FOUND: 404,
  FULFILLMENT_NOT_FOUND: 404,
  IDENTITY_NOT_FOUND: 404,
  CATALOG_CONFLICT: 409,
  CATALOG_VARIANT_IN_USE: 409,
  IDENTITY_CONFLICT: 409,
  IDEMPOTENCY_CONFLICT: 409,
  SETTINGS_STALE: 409,
  INVENTORY_INSUFFICIENT: 409,
  INSUFFICIENT_FUNDS: 409,
  CATALOG_NOT_SELLABLE: 422,
  ORDER_EXPIRED: 422,
  REFUND_BLOCKED: 422,
  WALLET_LIMIT_EXCEEDED: 422,
  ORDER_ACCOUNTING_NOT_CONFIGURED: 503,
  ORDER_RESERVATION_TTL_NOT_CONFIGURED: 503,
  ORDER_REFUND_POLICY_NOT_CONFIGURED: 503,
  PAYMENT_GATEWAY_NOT_CONFIGURED: 503,
  SMS_PROVIDER_NOT_CONFIGURED: 503,
  KEY_PROVIDER_NOT_CONFIGURED: 503,
  SUPPLIER_ADAPTER_NOT_CONFIGURED: 503,
  CATALOG_USAGE_UNKNOWN: 503,
};

export function mapDomainErrorToHttp(error: unknown): { status: number; body: { error: { code: string; message: string } } } {
  if (isDomainError(error)) {
    const status = DOMAIN_STATUS_MAP[error.code] ?? 400;
    return { status, body: { error: { code: error.code, message: error.message } } };
  }
  return { status: 500, body: { error: { code: "INTERNAL_ERROR", message: "an unexpected error occurred" } } };
}

/** Standard wrapper for API route handlers: enforces CSRF on mutations, maps DomainErrors safely, never leaks internals. */
export async function handleApiRoute(req: Request, fn: () => Promise<Response>, opts: { skipCsrf?: boolean } = {}): Promise<Response> {
  try {
    if (!opts.skipCsrf) assertSameOriginCsrf(req);
    return await fn();
  } catch (error) {
    const mapped = mapDomainErrorToHttp(error);
    if (mapped.status >= 500) {
      getLogger().error("api route unhandled error", {
        method: req.method,
        path: new URL(req.url).pathname,
        errorName: error instanceof Error ? error.name : "unknown",
      });
    }
    return jsonResponse(mapped.body, mapped.status);
  }
}
