/**
 * Post-deployment HTTP smoke test (Phase 6).
 * Verifies liveness, readiness, catalog read, security headers, unauthenticated admin denial (401),
 * and cross-site CSRF rejection (403) without mutating production data.
 *
 * Usage: BASE_URL=https://store.example npm run ops:smoke
 */
async function main(): Promise<void> {
  const baseUrl = (process.env.BASE_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");

  const checks: { name: string; pass: boolean; detail: string }[] = [];

  const health = await fetch(`${baseUrl}/api/health`);
  checks.push({
    name: "GET /api/health",
    pass: health.status === 200 && health.headers.get("x-frame-options") === "DENY" && health.headers.get("x-content-type-options") === "nosniff",
    detail: `status=${health.status} xfo=${health.headers.get("x-frame-options")}`,
  });

  const ready = await fetch(`${baseUrl}/api/ready`);
  checks.push({
    name: "GET /api/ready",
    pass: ready.status === 200,
    detail: `status=${ready.status}`,
  });

  const catalog = await fetch(`${baseUrl}/api/catalog/products?limit=5`);
  checks.push({
    name: "GET /api/catalog/products",
    pass: catalog.status === 200,
    detail: `status=${catalog.status}`,
  });

  const adminUnauth = await fetch(`${baseUrl}/api/admin/overview`);
  checks.push({
    name: "GET /api/admin/overview (unauthenticated must be 401)",
    pass: adminUnauth.status === 401,
    detail: `status=${adminUnauth.status}`,
  });

  const csrfCrossSite = await fetch(`${baseUrl}/api/checkout`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://evil.invalid",
      "Sec-Fetch-Site": "cross-site",
      Cookie: "__Host-session=fake",
    },
    body: JSON.stringify({ paymentMethod: "WALLET", lines: [] }),
  });
  checks.push({
    name: "POST /api/checkout (cross-site CSRF must be 403)",
    pass: csrfCrossSite.status === 403,
    detail: `status=${csrfCrossSite.status}`,
  });

  console.log(JSON.stringify({ baseUrl, checks }, null, 2));
  if (checks.some((c) => !c.pass)) process.exit(1);
}

main().catch((e: unknown) => {
  console.error("smoke test failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
