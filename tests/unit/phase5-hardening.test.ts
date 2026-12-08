import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");

describe("Phase 5 & 6 hardening and deployment readiness invariants", () => {
  it("preserves D7: zero Dockerfiles, docker-compose files, or Redis dependencies in the repository", () => {
    for (const forbidden of ["Dockerfile", "docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml"]) {
      expect(existsSync(path.join(ROOT, forbidden)), `${forbidden} must not exist (D7)`).toBe(false);
    }
    const pkg = JSON.parse(read("package.json")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
    expect(Object.keys(allDeps).some((k) => /redis|ioredis|bullmq/i.test(k))).toBe(false);
  });

  it("systemd units enforce process hardening and run both web and worker", () => {
    const web = read("deploy/systemd/giftcard-web.service");
    const worker = read("deploy/systemd/giftcard-worker.service");
    for (const unit of [web, worker]) {
      expect(unit).toContain("NoNewPrivileges=true");
      expect(unit).toContain("ProtectSystem=strict");
      expect(unit).toContain("PrivateTmp=true");
      expect(unit).toContain("NODE_ENV=production");
    }
    expect(web).toContain(".next/standalone/server.js");
    expect(worker).toContain("npm run worker");
  });

  it("nginx config enforces TLS 1.2/1.3, HSTS, rate limiting, and hides server tokens", () => {
    const nginx = read("deploy/nginx/giftcard.conf");
    expect(nginx).toContain("TLSv1.2 TLSv1.3");
    expect(nginx).toContain("Strict-Transport-Security");
    expect(nginx).toContain("limit_req_zone");
    expect(nginx).toContain("server_tokens off");
  });

  it("backup, restore-drill, readiness validator, smoke test, and runbooks exist with safety checks", () => {
    expect(read("scripts/backup-postgres.sh")).toContain("pg_dump --dbname=");
    expect(read("scripts/restore-drill.sh")).toContain("pg_restore");
    expect(read("scripts/verify-prod-readiness.ts")).toContain("Asia/Tehran");
    expect(read("scripts/verify-prod-readiness.ts")).toContain("getActiveAccountingPolicy");
    expect(read("scripts/smoke-test.ts")).toContain("/api/ready");
    expect(read("scripts/smoke-test.ts")).toContain("cross-site");
    expect(read("docs/OPERATIONAL_RUNBOOK.md")).toContain("KEK rotation");
    expect(read("docs/DEPLOYMENT_LAUNCH_CHECKLIST.md")).toContain("d10-provisional-0");
  });
});
