# ARCHITECTURE.md

Status: **v0.3 — Phase 2a scaffold implemented (structure only); decisions D1–D7 + 2026-11-01 decisions in `DECISIONS.md`.** Repository state at time of writing: **empty (no commits, no files)**, so this is a greenfield proposal, not an adaptation of existing code.

## 1. Style: modular monolith — verdict
Suitable. One deployable Next.js app + one worker process from the **same codebase and database**. No microservices, no message broker. Justification: single team, single vendor, strong transactional needs (order+payment+ledger+inventory in one DB transaction) which a distributed design would make harder, not easier.

## 2. Process model (no Docker required)

```
            ┌──────────────────────────┐        ┌──────────────────────┐
 Browser ──▶│ web  (Next.js, Node)     │        │ worker (Node script) │
            │  UI + server actions +   │        │  outbox consumer     │
            │  route handlers          │        │  reservation sweeper │
            └───────────┬──────────────┘        │  supplier sync/retry │
                        │                       │  reconciliation jobs │
                        ▼                       └──────────┬───────────┘
                  PostgreSQL  ◀──────────────────────────────┘
                  (source of truth, outbox, locks, rate-limit counters if needed)
```
- **No Docker, no Redis (decision D7).** Run via `systemd`/PM2 behind a reverse proxy. Next.js `output: 'standalone'`. **Final VPS/provider selection and KEK custody method are NOT decided — they require review and approval** (see `OPEN_QUESTIONS.md` D8); nothing in the design depends on a specific provider.
- **Hosting caveat:** Iran-market stores typically need domestic hosting (latency, gateway callbacks, regulatory/e-Namad expectations). This rules out assuming Vercel, hosted Sentry, or S3/R2 by default. Defaults chosen below are self-hostable.
- Background jobs: **Postgres outbox + polling worker (`FOR UPDATE SKIP LOCKED`)**. No Redis/BullMQ in v1. Revisit only if measured throughput requires it.
- Rate limiting: Postgres- or in-process-backed limiter (single instance) behind an interface. Redis is out of scope for v1; revisit only with measured need.
- Object storage: local disk behind a storage interface for v1 (ticket attachments, product images); S3-compatible (e.g. self-hosted MinIO) when needed. Files are served through authenticated routes or signed URLs, never from a public bucket for attachments.
- Error monitoring: structured logs + a pluggable reporter; Sentry (self-hosted or SaaS) is an option, not a given **[OPEN]**.

## 3. Proposed repository layout (not created yet)

```
src/
  app/                       # Next.js routes ONLY: thin, no business logic
    (store)/…  (customer)/…  (auth)/…  admin/…  api/…
  modules/
    identity/    catalog/    inventory/   pricing/     cart/
    orders/      payments/   ledger/      wallet/      fulfillment/
    suppliers/   promotions/ support/     notifications/ audit/ fraud/
      ├─ index.ts            # PUBLIC API: the only importable surface
      ├─ domain/             # entities, value objects, state machines, pure rules
      ├─ application/        # use cases (services), take a Tx + deps
      ├─ infra/              # repositories (SQL), adapters
      └─ schemas.ts          # Zod
  platform/                  # db (Drizzle pool, tx helper), money, crypto, idempotency, outbox, logger, config, authz
                             #   money/: Rial<->Toman conversion + formatting — the ONLY place the two units meet
  worker/                    # worker entrypoint + job registry
  ui/                        # presentational components, design system (no domain logic)
db/
  migrations/                # reviewed SQL: drizzle-generated + custom (CHECKs, triggers, functions, grants)
                             # platform tables: src/platform/db/schema/; module tables: src/modules/<m>/infra/schema.ts
  seed/
tests/ (unit, integration, concurrency, e2e)
docs/
```

### Boundary rules (enforced in CI by `dependency-cruiser` or `eslint-plugin-boundaries`)
1. A module may import another module **only through its `index.ts`**.
2. `app/` and `ui/` never import `infra/` or SQL; they call use cases.
3. `ui/` components receive data via props; no DB, no fetch of domain data inside presentational components.
4. Cross-module *writes* happen either (a) via the other module's use case inside the **same transaction** passed in, or (b) asynchronously via outbox events. No module touches another module's tables.
5. Dependency direction is the machine-enforced matrix in `architecture/module-deps.cjs` (single source of truth for `.dependency-cruiser.cjs` and the tests). Notable: `audit` imports no other module and `ledger` imports only `audit`; `payments → {ledger, audit}` (it never imports `orders`; payment results reach orders via outbox events — this resolves the earlier `payments ↔ orders` cycle risk); `wallet → {ledger, payments, audit}`; `fulfillment → {inventory, suppliers, ledger, catalog, audit}`; `orders` is the orchestrating module with the widest list; `support → {identity, orders, notifications, audit}`. `platform` imports no module; `ui` imports no module/DB/config; `app` never touches `platform/db`. Cycles are errors. **Table ownership:** each module's Drizzle tables live in its private `infra/schema.ts`; other modules cannot import them (they go through the owner's `index.ts`). Changing the matrix requires an architecture review (it is a test-covered file).

## 4. Transaction & unit-of-work pattern
- `withTransaction(async tx => …)` in `platform/db` (isolation `READ COMMITTED` default; `SERIALIZABLE` not required because correctness relies on row locks, unique constraints and conditional updates, which are simpler to reason about and test).
- Use cases take `tx`; they never open their own transaction when called from another use case.
- Critical operations and their single transaction scope:
  - **Checkout:** price & discount recompute → create order+items → reserve stock → redeem code reservation → create payment (INITIATED) → outbox.
  - **Payment success:** conditional payment transition → reservation ACTIVE→CONSUMED (if LATE: ledger→suspense, order ON_HOLD, stop) → ledger posting → order→PAID → create fulfillment tasks → outbox.
  - **Delivery (auto code):** re-check payment → code RESERVED→SOLD → delivery row → fulfillment COMPLETED → ledger revenue/COGS → outbox notification.
  - **Wallet debit/credit:** ledger transaction with idempotency key.
- External calls (gateway, supplier, SMS) are **never made inside a DB transaction**. Pattern: persist intent (status `SUBMITTING`/outbox) → commit → call → record result in a new transaction.

## 5. Idempotency
- Inbound HTTP mutations that create money-affecting state accept an `Idempotency-Key`; stored in `idempotency_keys` with request hash.
- Gateway callbacks: dedupe via `payment_events(gateway,event_key)` and the conditional state transition.
- Outbound supplier calls: idempotency key generated and persisted *before* the first attempt; reused on retries (when the supplier supports it; otherwise `UNKNOWN` handling applies).
- Ledger: business-derived `idempotency_key` UNIQUE.

## 5a. Money units (decision D1)
Domain code, SQL, ledger, payments and adapters use **integer Rial** only. Toman appears in exactly two places: UI formatting (`rial / 10`) and admin/customer input that is converted to Rial at the boundary (`tomanToRial`). Prices are multiples of 10 Rial so display is exact. Lint rule: no `/ 10` or `* 10` money arithmetic outside `platform/money`; branded type `Rial` (distinct from plain `number`/`bigint`) prevents accidental unit mixing. API/DB JSON money fields are named `amountRial` explicitly.

## 5b. Payment method rule (decision D6)
Checkout selects exactly one of `WALLET` or `GATEWAY`. No split payments in v1. Wallet payment = one ledger transaction inside the order-paid transaction; gateway payment = payment adapter flow. Wallet top-up is a separate payment purpose.

## 6. Adapters (ports & adapters)

```ts
interface PaymentGateway {            // concrete gateway chosen later
  createPayment(i: CreatePaymentInput): Promise<CreatePaymentResult>;
  verifyPayment(i: VerifyInput): Promise<VerifyResult>;     // server-to-server
  refund?(i: RefundInput): Promise<RefundResult>;           // optional capability
  readonly capabilities: { refund: boolean; webhook: boolean; … };
}
interface SupplierAdapter {           // shape finalised only after real docs
  readonly key: string;
  readonly capabilities: SupplierCapabilities;              // explicit, never assumed
  syncCatalog?(): …; getAvailability?(): …;
  submitOrder(i: SubmitInput): Promise<SubmitResult>;       // result: CONFIRMED|REJECTED|UNKNOWN
  queryOrder?(ref: string): Promise<QueryResult>;
}
```
```ts
interface SmsProvider {               // provider NOT selected (decision D3)
  send(i: { to: string; template: string; params: Record<string,string> }): Promise<SendResult>;
}
```
All three interfaces are **hypotheses**; they are revisited when real documentation/provider choice arrives. **No gateway, supplier or SMS API is implemented or assumed** (decisions D3–D5). Only clearly labelled test doubles (`TestGateway`, `TestSupplier`, `TestSms`) exist for automated tests; the composition root refuses to start in production if one is configured. Supplier scope in v1 includes the *architecture* (adapter framework, mapping tables, retry/UNKNOWN handling, reconciliation, manual fallback); any real supplier integration waits for its authoritative documentation.

## 7. AuthN / AuthZ
- **Mobile OTP is the primary registration/login method (decision D3).** Module `identity` exposes `requestOtp / verifyOtp`; identities are modelled as `user_identities` (PHONE now, EMAIL attachable later without redesign). Server-side sessions. Auth.js vs a small custom session/OTP module is decided at scaffold time: Auth.js's custom-credentials flow for OTP is possible but the OTP, rate-limit and session tables are our own either way; the leaning is a small custom module to avoid fighting the library, **to be confirmed**.
- Authorization via a single `authorize(actor, permission, resource?)` function in `platform/authz`; called in every use case entry, not in UI. Customer-facing repositories require `userId`.
- Admin area in a separate route group + separate layout + stricter middleware (2FA required, shorter session, optional IP allowlist).

## 8. Frontend
- Next.js App Router; server components by default; client components only for interaction.
- RTL-first (`dir="rtl"`, logical CSS properties `ms-/me-/ps-/pe-`), Jalali dates and Persian digits handled in a formatting layer (`ui/format`). Money formatting: integer → Persian-digit grouped string + «تومان».
- Design system: tokens in CSS variables mapped into Tailwind; shadcn/ui primitives. **Final visual design deferred to Phase 5** until all six references arrive (`DESIGN_REFERENCES.md`).

## 9. Observability
Structured JSON logs with correlation id (request/order/payment ids), secret redaction at the logger level, metrics for: reservation conflicts, expired reservations, payment verify failures, supplier UNKNOWN count, ledger drift, outbox lag. Alerts on ledger drift ≠ 0 and outbox lag.

## 10. Evaluation vs. "actual project"
The repository is empty, so there is nothing to conflict with. ORM = Drizzle (decided); the rest of the stack remains a recommendation to confirm (see `TECH_STACK.md`). Risks of the chosen approach:
| Risk | Mitigation |
|---|---|
| ORM can't express every constraint/trigger | Drizzle for typed access + reviewed SQL migrations for CHECK/trigger/function/grants + schema-drift CI check (decision D2) |
| Triggers hide logic from app devs | every trigger documented in DATABASE_DESIGN + tested directly with SQL tests |
| Single Postgres is a SPOF | managed backups + PITR, documented restore drill |
| Polling outbox latency | poll interval 1–2 s + `LISTEN/NOTIFY` wake-up optional |

## 11. Out of scope for v1 (explicit)
Marketplace/vendors, microservices, Kubernetes, Docker requirement, event streaming, search engine (use Postgres FTS/`pg_trgm`), multi-currency FX, mobile app.

## 12. Admin settings ownership (approved 2026-11-11, ADM-1 — foundation, B3 and B5 implemented in P1-A)
Configuration is owned by the module it governs (e.g. orders: reservation TTL; wallet: top-up limits; payments/suppliers/notifications: provider activation and priority) and exposed through ONE future admin interface. There is no global generic settings table. Details and invariants: `docs/ADMIN_SETTINGS_ARCHITECTURE.md`.

**As built in P1-A (2026-11-02).** `orders` owns `order_settings_versions` (reservation TTL) and `wallet` owns `wallet_limit_versions` (top-up limits). `platform/settings` contains only shared mechanics (typed parsing, mandatory reason) and no storage. Reads happen inside the consumer's own transaction (checkout reads the TTL; a top-up reads the limits), so the value used and the value recorded on the order / top-up cannot diverge. Orders additionally snapshot, at checkout, the refund policy version, the reservation TTL with its settings version and the fulfilment-compatibility rows in `orders.refund_policy_version` / `orders.policy_snapshot` (immutable); refund evaluation reads the order's recorded version. The wallet daily limit is computed per user over the Asia/Tehran calendar day under a per-user advisory lock.

## 13. Catalog, fulfilment compatibility and inventory expiry (P1-B, as built)
- **Fulfilment matrix (C-2).** `product_type_fulfillment` is data, changed only by migration and mirrored in `FULFILLMENT_COMPATIBILITY` (a test pins code, table and the approved matrix together). The variants trigger enforces it on insert, on any method change and when a variant is published.
- **Protected method change.** `catalog` may not import the modules that hold variant-bound facts, so `changeFulfillmentMethod` takes **injected read-only probes** (`inventoryVariantUsage`, `fulfillmentVariantUsage`, `supplierVariantUsage`, `orderVariantUsage`, each owned and exported by its module); a missing probe fails closed. The change is written to `variant_fulfillment_changes` before the variant row changes and the trigger refuses a method change without a matching row of the same transaction. `reserve` takes the variant row `FOR SHARE`, so checkout and the change serialise.
- **Games / platforms / regions (B1).** Catalog-owned tables `games`, `platforms`, `game_platforms`, `game_platform_regions` (append-only relationships); `products.game_id`, `product_variants.platform_id`. Relationship rules live in the variants/products triggers (`PC005`).
- **Game accounts (B2).** `game_account_attributes` holds only typed public descriptors; credentials never enter the catalog (sealed in inventory / fulfilment secrets). The public flat `attrs` refuses credential-like names. `VariantSnapshot` additionally carries `game`, `platform` and `accountAttributes`, which new orders snapshot.
- **Code expiry (OPS-2).** `digital_codes.expires_at` / `inventory_batches.expires_at` (optional). The guard trigger enforces: no expired import, reservation only across the hold, sale only if valid at consumption, EXPIRED only after the expiry (from AVAILABLE/QUARANTINED, terminal). `expireDueCodes` (SKIP LOCKED, movement per code, audited) is worker-callable; `availability` follows the injected clock. SOLD/RESERVED codes are never touched by the sweeper.

## 14. Financial approval thresholds and refund review workflows (P1-C, as built)
- **Financial approval thresholds (B10 — implemented).** Module-owned, versioned settings for financial approvals: `wallet_adjustment_threshold_versions` in `wallet` and `refund_threshold_versions` in `orders`. Strict two-person approval floor is mandatory and non-configurable (`auto_approval_allowed = false` database check and Zod literal). Requester and decider must be different administrators (`decided_by <> requested_by`). Operations exceeding the configured threshold require elevated approval permissions (`wallet.adjust.approve_tier2`, `orders.refunds.approve_tier2`). Changes to threshold settings are themselves versioned, audited, stale-checked, and require two distinct administrators. Seed v1 starts at `0` Rial (fail-closed: all adjustments and refunds require Tier-2 two-person approval until production threshold amounts are approved).
- **Refund review workflows (B12 — implemented; legal policy remains non-final).** Explicit review flows distinguishing `ELIGIBLE`, `REVIEW_REQUIRED`, `OVERRIDE_REQUIRED`, and `DENIED` cases (monotonic precedence: `DENIED > OVERRIDE_REQUIRED > REVIEW_REQUIRED > ELIGIBLE`). Supports all approved manual-review reasons (`DEFECTIVE_PRODUCT`, `INCORRECT_PRODUCT`, `MISREPRESENTED_PRODUCT`, `DUPLICATE_PAYMENT`, `SUPPLIER_FAILURE`, `SUPPLIER_UNKNOWN`, `FRAUD_REVIEW`, `FULFILLMENT_FAILURE`, `CUSTOMER_DISPUTE`, `REVEALED_DISPUTE`). Holds (`FRAUD_REVIEW`, `FULFILLMENT_FAILED`, `SUPPLIER_UNKNOWN`, `PAYMENT_NEEDS_REVIEW`) route through manual review with sanitized opaque evidence references (never credentials or codes) and reason codes, never automatically approved. Delivered/revealed item restrictions and order-time policy snapshots are preserved; `temporary-0` remains non-final.
- **Refund execution safety (B13 — implemented; real gateway adapter remains blocked on X1).** Strict three-phase protocol: intent persisted before gateway call; external gateway calls strictly outside database transactions; gateway acceptance treated strictly as acceptance; finalization requires verified exact amount, currency (`IRR`), and matching reference; ambiguous outcomes remain unresolved with verify-only retry (no blind resend unless provider idempotency is explicitly guaranteed); manual investigation supported via audited `recordGatewayRefundInvestigation`; retries and duplicate callbacks cannot create duplicate ledger postings.
- **P1-B finalized decisions (approved in DECISIONS seventeenth review; catalog/inventory implementation deferred out of P1-C to keep unrelated modules untouched).** `C-2b` (flexible supplier fulfillment) and `OPS-2c` (post-sale expiry manual review via B12, no auto-void/refund) are satisfied. `B2-STOCK` (dual preloaded vs per-order game-account inventory models), `C-2c` (blocking new sales of grandfathered published incompatible variants at query time; re-publication is already blocked in 0027), `B2-LEGAL` (server-side gate blocking `GAME_ACCOUNT` publication/sale until legal review is recorded), `OPS-2a` (customer expiry visibility), and `OPS-2b` (supplier replacement code workflow) are recorded as approved requirements pending a dedicated catalog/inventory follow-up.

