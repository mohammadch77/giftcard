import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createTestDatabase, pgCode } from "../helpers/db";
import type { TestDatabase } from "../helpers/db";

/**
 * Migrations 0030/0031 add B2-STOCK (account_strategy), B2-LEGAL (catalog_legal_clearances),
 * OPS-2b (digital_codes.source + replaces_code_id), and P1-D (accounting_policy_versions).
 * This suite builds a populated database at migration 0029, upgrades through 0030 + 0031, and proves:
 *  - Existing GAME_ACCOUNT variants get account_strategy backfilled without rewriting any other column.
 *  - Existing digital_codes get source = 'IMPORT' and replaces_code_id = NULL without modifying code bytes.
 *  - d10-provisional-0 is seeded unapproved and fails closed.
 *  - B2-LEGAL closes GAME_ACCOUNT publication until explicit clearance is recorded.
 */
const dir = path.resolve(process.cwd(), "db/migrations");
const chunks = (file: string) => readFileSync(path.join(dir, file), "utf8").split("--> statement-breakpoint").map((c) => c.trim()).filter(Boolean);
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

let t: TestDatabase | undefined;
afterAll(async () => {
  await t?.drop();
});

async function apply(db: TestDatabase, names: string[]): Promise<void> {
  for (const n of names) for (const c of chunks(n)) await db.pool.query(c);
}
const id = (n: number) => `0190d000-0000-7000-8000-${String(n).padStart(12, "0")}`;

describe("migration 0030/0031 on a populated database (0029 baseline)", () => {
  it("backfills game-account strategy and code source cleanly, seeds d10-provisional-0, and enforces new guards", async () => {
    t = await createTestDatabase({ migrate: false });
    const upTo0029 = files.filter((f) => f < "0030");
    expect(upTo0029.at(-1)).toBe("0029_p1c_thresholds_refund_guards.sql");
    await apply(t, upTo0029);

    const c = await t.pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('app.actor_id', 'legacy-admin', true), set_config('app.reason', 'pre-p1d historical data', true)");
      await c.query(`insert into brands (id, slug, name, created_at, updated_at) values ('${id(1)}', 'legacy-b', 'Legacy', now(), now())`);
      await c.query(`insert into categories (id, slug, name, created_at, updated_at) values ('${id(2)}', 'legacy-c', 'Legacy', now(), now())`);
      await c.query(`insert into games (id, slug, name, created_at, updated_at) values ('${id(3)}', 'legacy-game', 'Legacy Game', now(), now())`);
      await c.query(`insert into platforms (id, slug, name, created_at, updated_at) values ('${id(4)}', 'legacy-plat', 'Legacy Plat', now(), now())`);
      await c.query(`insert into game_platforms (game_id, platform_id, created_at) values ('${id(3)}', '${id(4)}', now())`);
      await c.query(
        `insert into products (id, type, brand_id, category_id, game_id, slug, name, status, created_at, updated_at)
         values ('${id(5)}', 'GAME_ACCOUNT', '${id(1)}', '${id(2)}', '${id(3)}', 'legacy-ga', 'Legacy GA', 'DRAFT', now(), now())`,
      );
      await c.query(
        `insert into product_variants (id, product_id, sku, name, platform_id, fulfillment_method, price, status, availability, created_at, updated_at)
         values ('${id(6)}', '${id(5)}', 'LEGACY-GA-V', 'Legacy GA V', '${id(4)}', 'MANUAL', 1000000, 'DRAFT', 'AVAILABLE', now(), now())`,
      );
      await c.query(
        `insert into products (id, type, brand_id, category_id, slug, name, status, created_at, updated_at)
         values ('${id(7)}', 'GIFT_CARD', '${id(1)}', '${id(2)}', 'legacy-gc', 'Legacy GC', 'DRAFT', now(), now())`,
      );
      await c.query(
        `insert into product_variants (id, product_id, sku, name, fulfillment_method, price, status, availability, created_at, updated_at)
         values ('${id(8)}', '${id(7)}', 'LEGACY-GC-V', 'Legacy GC V', 'AUTO_CODE', 500000, 'DRAFT', 'AVAILABLE', now(), now())`,
      );
      await c.query(
        `insert into inventory_batches (id, variant_id, code_count, duplicate_count, created_by, created_at)
         values ('${id(9)}', '${id(8)}', 1, 0, 'legacy-admin', now())`,
      );
      await c.query(
        `insert into digital_codes (id, variant_id, batch_id, code_fp, hmac_version, payload_kind, sealed, status, created_at, updated_at)
         values ('${id(10)}', '${id(8)}', '${id(9)}', decode(repeat('11', 32), 'hex'), 1, 'CODE', decode('aabbcc', 'hex'), 'AVAILABLE', now(), now())`,
      );
      await c.query("commit");
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }

    const q = async <T = Record<string, unknown>>(s: string, p: unknown[] = []) => (await t!.pool.query(s, p)).rows as T[];
    const err = (s: string, p: unknown[] = []) => t!.pool.query(s, p).then(() => "ok", (e: unknown) => pgCode(e));

    const beforeGa = await q("select to_jsonb(v) as j from product_variants v where id = $1", [id(6)]);
    const beforeGc = await q("select to_jsonb(v) as j from product_variants v where id = $1", [id(8)]);
    const beforeCode = await q("select to_jsonb(c) as j from digital_codes c where id = $1", [id(10)]);

    await apply(t, ["0030_p1d_followups_accounting_tables.sql", "0031_p1d_followups_accounting_guards.sql"]);

    // 1. Existing GAME_ACCOUNT variant backfilled to PER_ORDER_CREATION; GIFT_CARD remains NULL; nothing else rewritten
    const afterGa = await q("select to_jsonb(v) - 'account_strategy' as j, account_strategy from product_variants v where id = $1", [id(6)]);
    expect(afterGa[0]!.j).toEqual(beforeGa[0]!.j);
    expect(afterGa[0]!.account_strategy).toBe("PER_ORDER_CREATION");

    const afterGc = await q("select to_jsonb(v) - 'account_strategy' as j, account_strategy from product_variants v where id = $1", [id(8)]);
    expect(afterGc[0]!.j).toEqual(beforeGc[0]!.j);
    expect(afterGc[0]!.account_strategy).toBeNull();

    // 2. Existing digital_codes row gets source = 'IMPORT', replaces_code_id = NULL; original payload untouched
    const afterCode = await q("select to_jsonb(c) - 'source' - 'replaces_code_id' as j, source, replaces_code_id from digital_codes c where id = $1", [id(10)]);
    expect(afterCode[0]!.j).toEqual(beforeCode[0]!.j);
    expect(afterCode[0]!.source).toBe("IMPORT");
    expect(afterCode[0]!.replaces_code_id).toBeNull();

    // 3. d10-provisional-0 seeded as active, PROVISIONAL, unapproved
    expect(await q("select version, status, accountant_approved, active from accounting_policy_versions")).toEqual([
      { version: "d10-provisional-0", status: "PROVISIONAL", accountant_approved: false, active: true },
    ]);

    // 4. B2-LEGAL: publishing the legacy GAME_ACCOUNT product fails closed until clearance is recorded
    expect(await err("select catalog_game_account_legally_cleared()")).toBe("ok");
    expect((await q<{ c: boolean }>("select catalog_game_account_legally_cleared() as c"))[0]!.c).toBe(false);
    const pubClient = await t.pool.connect();
    let pubCode: string | undefined = "ok";
    try {
      await pubClient.query("begin");
      await pubClient.query("select set_config('app.actor_id', 'test-admin', true), set_config('app.reason', 'attempt publish without clearance', true)");
      await pubClient.query("update products set status = 'PUBLISHED' where id = $1", [id(5)]);
      await pubClient.query("commit");
    } catch (e) {
      await pubClient.query("rollback");
      pubCode = pgCode(e);
    } finally {
      pubClient.release();
    }
    expect(pubCode).toBe("PC003");
  });
});
