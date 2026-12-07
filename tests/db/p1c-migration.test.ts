import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createTestDatabase, pgCode } from "../helpers/db";
import type { TestDatabase } from "../helpers/db";

/**
 * Migrations 0028/0029 add B10 financial approval thresholds and B12 review columns to wallet_adjustments and refunds.
 * This suite builds a database at the state of migration 0027, populates it with historical wallet adjustments and refunds,
 * applies 0028 + 0029, and proves that NOTHING historical is rewritten while fail-closed defaults and new guards apply going forward.
 */
const dir = path.resolve(process.cwd(), "db/migrations");
const chunks = (file: string) => readFileSync(path.join(dir, file), "utf8").split("--> statement-breakpoint").map((c) => c.trim()).filter(Boolean);
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

let t: TestDatabase | undefined;
afterAll(async () => { await t?.drop(); });

async function apply(db: TestDatabase, names: string[]): Promise<void> {
  for (const n of names) for (const c of chunks(n)) await db.pool.query(c);
}
const id = (n: number) => `0190c000-0000-7000-8000-${String(n).padStart(12, "0")}`;

describe("migration 0028/0029 on a populated database (0027 baseline)", () => {
  it("preserves historical wallet_adjustments and refunds cleanly, seeds fail-closed v1 thresholds, and enforces new guards", async () => {
    t = await createTestDatabase({ migrate: false });
    const upTo0027 = files.filter((f) => f < "0028");
    expect(upTo0027.at(-1)).toBe("0027_p1b_catalog_inventory_guards.sql");
    await apply(t, upTo0027);

    const c = await t.pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('app.actor_id', 'legacy-admin', true), set_config('app.reason', 'pre-p1c historical data', true)");
      await c.query(`insert into brands (id, slug, name, created_at, updated_at) values ('${id(1)}', 'legacy-b', 'Legacy', now(), now())`);
      await c.query(`insert into categories (id, slug, name, created_at, updated_at) values ('${id(2)}', 'legacy-c', 'Legacy', now(), now())`);
      await c.query(`insert into products (id, type, brand_id, category_id, slug, name, status, created_at, updated_at) values ('${id(3)}', 'DIGITAL_SERVICE', '${id(1)}', '${id(2)}', 'legacy-p', 'Legacy P', 'DRAFT', now(), now())`);
      await c.query(`insert into product_variants (id, product_id, sku, name, fulfillment_method, price, status, availability, created_at, updated_at) values ('${id(4)}', '${id(3)}', 'LEGACY-SKU', 'Legacy V', 'MANUAL', 1000000, 'DRAFT', 'AVAILABLE', now(), now())`);
      await c.query(
        `insert into orders (id, number, user_ref, payment_method, total, pricing_version, refund_policy_version, policy_snapshot, idempotency_key, request_hash, expires_at, created_at, updated_at)
         values ('${id(10)}', 'LEG-P1C-1', 'legacy-user', 'WALLET', 1000000, 'pv-1', 'temporary-0', '{"refundPolicyVersion":"temporary-0","backfilled":false,"reservationTtlSeconds":900}'::jsonb, 'leg-p1c-1', decode('01', 'hex'), now() + interval '15 minutes', now(), now())`,
      );
      await c.query(
        `insert into order_items (id, order_id, line_no, variant_id, quantity, unit_price, line_total, snapshot, created_at)
         values ('${id(11)}', '${id(10)}', 1, '${id(4)}', 1, 1000000, 1000000, '{"fulfillmentMethod":"MANUAL","productType":"DIGITAL_SERVICE","name":"Legacy V"}'::jsonb, now())`,
      );
      await c.query(
        `insert into wallet_adjustments (id, user_ref, direction, amount, reason, status, requested_by, created_at)
         values ('${id(20)}', 'legacy-user', 'CREDIT', 500000, 'pre-p1c historical adjustment', 'REQUESTED', 'legacy-req', now())`,
      );
      await c.query(
        `insert into refunds (id, order_id, source, requested_by, requester_type, reason_code, amount, destination, status, policy_version, eligibility_snapshot, decision, request_hash, created_at, updated_at)
         values ('${id(30)}', '${id(10)}', 'ORDER_PAYMENT', 'legacy-req', 'ADMIN', 'CUSTOMER_REQUEST', 1000000, 'WALLET', 'REQUESTED', 'temporary-0', '{"policyVersion":"temporary-0","items":[]}'::jsonb, 'ELIGIBLE', decode(repeat('ab', 32), 'hex'), now(), now())`,
      );
      await c.query(
        `insert into refund_items (id, refund_id, order_item_id, amount, disclosure_state)
         values ('${id(31)}', '${id(30)}', '${id(11)}', 1000000, 'NOT_DELIVERED')`,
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

    const beforeAdj = await q("select to_jsonb(a) as j from wallet_adjustments a where id = $1", [id(20)]);
    const beforeRef = await q("select to_jsonb(r) as j from refunds r where id = $1", [id(30)]);

    await apply(t, ["0028_p1c_thresholds_refund_tables.sql", "0029_p1c_thresholds_refund_guards.sql"]);

    // 1. Existing rows kept intact with NULL threshold_version and fail-closed default TIER_2
    const afterAdj = await q("select to_jsonb(a) - 'threshold_version' - 'tier' as j, threshold_version, tier from wallet_adjustments a where id = $1", [id(20)]);
    expect(afterAdj[0]!.j).toEqual(beforeAdj[0]!.j);
    expect(afterAdj[0]!.threshold_version).toBeNull();
    expect(afterAdj[0]!.tier).toBe("TIER_2");

    const afterRef = await q("select to_jsonb(r) - 'threshold_version' - 'tier' - 'evidence_references' - 'review_reason' as j, threshold_version, tier, evidence_references, review_reason from refunds r where id = $1", [id(30)]);
    expect(afterRef[0]!.j).toEqual(beforeRef[0]!.j);
    expect(afterRef[0]!.threshold_version).toBeNull();
    expect(afterRef[0]!.tier).toBe("TIER_2");
    expect(afterRef[0]!.evidence_references).toEqual([]);
    expect(afterRef[0]!.review_reason).toBeNull();

    // 2. Seed v1 thresholds exist and are fail-closed (0 Rial, auto_approval_allowed = false)
    expect(await q("select approved_seq, requires_tier2_above_rial::int, auto_approval_allowed, status from wallet_adjustment_threshold_versions")).toEqual([
      { approved_seq: 1, requires_tier2_above_rial: 0, auto_approval_allowed: false, status: "APPROVED" },
    ]);
    expect(await q("select approved_seq, requires_tier2_above_rial::int, auto_approval_allowed, status from refund_threshold_versions")).toEqual([
      { approved_seq: 1, requires_tier2_above_rial: 0, auto_approval_allowed: false, status: "APPROVED" },
    ]);

    // 3. New immutability triggers freeze the new columns even on pre-P1-C rows
    expect(await err("update wallet_adjustments set tier = 'TIER_1' where id = $1", [id(20)])).toBe("PI001");
    expect(await err("update refunds set review_reason = 'FRAUD_REVIEW' where id = $1", [id(30)])).toBe("PI001");

    // 4. Owner received the 8 new permissions; override_revealed remains unseeded
    const ownerPerms = (await q<{ permission: string }>(
      `select rp.permission from role_permissions rp join roles r on r.id = rp.role_id
       where r.name = 'owner' and rp.permission in (
         'wallet.adjust.approve_tier2','wallet.settings.thresholds.read','wallet.settings.thresholds.request','wallet.settings.thresholds.approve',
         'orders.refunds.approve_tier2','orders.settings.thresholds.read','orders.settings.thresholds.request','orders.settings.thresholds.approve'
       ) order by rp.permission`,
    )).map((r) => r.permission);
    expect(ownerPerms).toHaveLength(8);
    expect(await q("select 1 from role_permissions where permission = 'orders.refunds.override_revealed'")).toEqual([]);
  }, 180_000);
});
