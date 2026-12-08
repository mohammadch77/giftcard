import { describe, expect, it } from "vitest";
import { DomainError } from "@/platform/errors";
import {
  PROD_SESSION_COOKIE,
  assertSameOriginCsrf,
  buildClearSessionCookie,
  buildSessionCookie,
  extractSecurityContext,
  mapDomainErrorToHttp,
  parseCookie,
  parsePagination,
  readSessionToken,
} from "@/server/http";
import { createFullPermissionCatalog } from "@/server/runtime";

describe("Phase 3 HTTP security: cookies, CSRF, error mapping, pagination", () => {
  it("builds __Host-session with HttpOnly, Secure, SameSite=Lax in production and parses cookies safely", () => {
    const exp = new Date(Date.now() + 3600_000);
    const prodCookie = buildSessionCookie("tok_abc123", exp, true);
    expect(prodCookie).toContain(`${PROD_SESSION_COOKIE}=tok_abc123`);
    expect(prodCookie).toContain("HttpOnly");
    expect(prodCookie).toContain("Secure");
    expect(prodCookie).toContain("SameSite=Lax");
    expect(prodCookie).toContain("Path=/");

    const cleared = buildClearSessionCookie(true);
    expect(cleared).toContain("Max-Age=0");
    expect(cleared).toContain("Secure");

    expect(parseCookie("a=1; __Host-session=hello%20world; b=2", "__Host-session")).toBe("hello world");
    expect(parseCookie(null, "__Host-session")).toBeNull();

    const req = new Request("https://store.example/api/auth/me", {
      headers: { cookie: "__Host-session=secret_tok" },
    });
    expect(readSessionToken(req, true)).toBe("secret_tok");
  });

  it("enforces same-origin CSRF on state-changing requests and allows safe GET requests", () => {
    const safeGet = new Request("https://store.example/api/catalog/products", {
      method: "GET",
      headers: { "sec-fetch-site": "cross-site", host: "store.example" },
    });
    expect(() => assertSameOriginCsrf(safeGet)).not.toThrow();

    const crossSite = new Request("https://store.example/api/checkout", {
      method: "POST",
      headers: { host: "store.example", "sec-fetch-site": "cross-site", origin: "https://evil.example", cookie: "__Host-session=abc" },
    });
    expect(() => assertSameOriginCsrf(crossSite)).toThrow(/CSRF/);

    const badOrigin = new Request("https://store.example/api/checkout", {
      method: "POST",
      headers: { host: "store.example", origin: "https://evil.example", cookie: "__Host-session=abc" },
    });
    expect(() => assertSameOriginCsrf(badOrigin)).toThrow(/Origin mismatch/);

    const missingOriginWithCookie = new Request("https://store.example/api/checkout", {
      method: "POST",
      headers: { host: "store.example", cookie: "__Host-session=abc" },
    });
    expect(() => assertSameOriginCsrf(missingOriginWithCookie)).toThrow(/Origin or Referer header required/);

    const validSameOrigin = new Request("https://store.example/api/checkout", {
      method: "POST",
      headers: { host: "store.example", origin: "https://store.example", "sec-fetch-site": "same-origin", cookie: "__Host-session=abc" },
    });
    expect(() => assertSameOriginCsrf(validSameOrigin)).not.toThrow();
  });

  it("maps DomainErrors to exact HTTP statuses and never leaks unexpected internal error messages", () => {
    expect(mapDomainErrorToHttp(new DomainError("AUTH_UNAUTHENTICATED", "login")).status).toBe(401);
    expect(mapDomainErrorToHttp(new DomainError("AUTH_FORBIDDEN", "denied")).status).toBe(403);
    expect(mapDomainErrorToHttp(new DomainError("AUTH_STEP_UP_REQUIRED", "step up")).status).toBe(403);
    expect(mapDomainErrorToHttp(new DomainError("ORDER_NOT_FOUND", "missing")).status).toBe(404);
    expect(mapDomainErrorToHttp(new DomainError("IDEMPOTENCY_CONFLICT", "conflict")).status).toBe(409);
    expect(mapDomainErrorToHttp(new DomainError("CATALOG_NOT_SELLABLE", "blocked")).status).toBe(422);
    expect(mapDomainErrorToHttp(new DomainError("RATE_LIMITED", "slow down")).status).toBe(429);
    expect(mapDomainErrorToHttp(new DomainError("ORDER_ACCOUNTING_NOT_CONFIGURED", "D10")).status).toBe(503);

    const unknown = mapDomainErrorToHttp(new Error("password=secret-db-connection-string"));
    expect(unknown.status).toBe(500);
    expect(unknown.body.error.code).toBe("INTERNAL_ERROR");
    expect(unknown.body.error.message).not.toContain("secret-db-connection-string");
  });

  it("bounds pagination, hashes client IP for SecurityContext, and registers all module permissions", () => {
    expect(parsePagination(new URL("https://x.test/a?limit=9999"), 20, 100)).toEqual({ limit: 100 });
    expect(parsePagination(new URL("https://x.test/a?limit=-5"), 20, 100)).toEqual({ limit: 1 });
    expect(parsePagination(new URL("https://x.test/a?limit=15&after=abc"), 20, 100)).toEqual({ limit: 15, after: "abc" });

    const ctx = extractSecurityContext(new Request("https://x.test/", { headers: { "x-forwarded-for": "198.51.100.42", "user-agent": "TestBrowser/1.0" } }));
    expect(ctx.clientKey).not.toContain("198.51.100.42");
    expect(ctx.clientKey).toHaveLength(32);

    const catalog = createFullPermissionCatalog();
    expect(catalog.get("catalog.legal.record")?.sensitive).toBe(true);
    expect(catalog.get("inventory.codes.replace")?.sensitive).toBe(true);
    expect(catalog.get("notifications.read")?.sensitive).toBe(false);
    expect(catalog.get("orders.refunds.approve_tier2")?.sensitive).toBe(true);
  });
});
