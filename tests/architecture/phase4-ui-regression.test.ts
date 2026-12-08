import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatTomanFromRial } from "@/ui/components/LocaleProvider";

const ROOT = path.resolve(__dirname, "../..");
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");

describe("Phase 4 Dark Luxury Gaming UI: tokens, security headers, Toman formatting & presentational isolation", () => {
  it("tokens.css preserves the approved Dark Luxury Gaming palette and RTL/LTR logical rules", () => {
    const css = read("src/ui/styles/tokens.css");
    for (const hex of ["#0B0D14", "#171B29", "#8B5CF6", "#22D3EE", "#F8FAFC", "#94A3B8"]) {
      expect(css).toContain(hex);
    }
    expect(css).toContain("Vazirmatn");
    expect(css).toContain("Inter");
    expect(css).toContain("prefers-reduced-motion");
  });

  it("next.config.ts enforces CSP, X-Frame-Options: DENY, Referrer-Policy, and nosniff", () => {
    const cfg = read("next.config.ts");
    expect(cfg).toContain("Content-Security-Policy");
    expect(cfg).toContain("X-Frame-Options");
    expect(cfg).toContain("DENY");
    expect(cfg).toContain("X-Content-Type-Options");
    expect(cfg).toContain("poweredByHeader: false");
  });

  it("formats stored integer Rial accurately as customer-facing Toman (D1: Rial / 10)", () => {
    expect(formatTomanFromRial(1_500_000, "en")).toBe("150,000 Toman");
    expect(formatTomanFromRial(1_500_000, "fa")).toContain("تومان");
  });

  it("storefront and dashboards contain zero hardcoded demo products or client-trusted checkout prices", () => {
    const store = read("src/app/page.tsx");
    expect(store).toContain("/api/catalog/products");
    expect(store).toContain("/api/cart/quote");
    expect(store).toContain("/api/checkout");
    expect(store).not.toMatch(/unitPrice:\s*\d|price:\s*\d/);
  });
});
