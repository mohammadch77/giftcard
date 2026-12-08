import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (full.endsWith(".ts") || full.endsWith(".tsx")) out.push(full);
  }
  return out;
}

describe("Phase 3 API layer: boundary & authorization regression invariants", () => {
  const apiFiles = walk(path.join(ROOT, "src/app/api"));
  const adminApiFiles = apiFiles.filter((f) => f.includes(`${path.sep}admin${path.sep}`));

  it("no API route accesses platform/db or module internals directly", () => {
    expect(apiFiles.length).toBeGreaterThanOrEqual(25);
    for (const file of apiFiles) {
      const src = readFileSync(file, "utf8");
      const rel = path.relative(ROOT, file);
      expect(src, `${rel} imports platform/db`).not.toMatch(/from\s+["']@\/platform\/db/);
      expect(src, `${rel} imports module internals`).not.toMatch(/from\s+["']@\/modules\/[^"']+\/(domain|application|infra)/);
    }
  });

  it("every admin API route enforces staff authentication/authorization server-side", () => {
    expect(adminApiFiles.length).toBeGreaterThanOrEqual(18);
    for (const file of adminApiFiles) {
      const src = readFileSync(file, "utf8");
      const rel = path.relative(ROOT, file);
      expect(src, `${rel} must call handleApiRoute`).toContain("handleApiRoute");
      const hasStaffGuard = src.includes("requireStaff(") || (src.includes("requireActor(") && src.includes('actor.kind !== "STAFF"'));
      expect(hasStaffGuard, `${rel} must enforce staff auth`).toBe(true);
    }
  });

  it("C-2d: server composition root injects all four required catalog usage probes", () => {
    const rt = readFileSync(path.join(ROOT, "src/server/runtime.ts"), "utf8");
    expect(rt).toContain("inventoryVariantUsage");
    expect(rt).toContain("fulfillmentVariantUsage");
    expect(rt).toContain("supplierVariantUsage");
    expect(rt).toContain("orderVariantUsage");
  });
});
