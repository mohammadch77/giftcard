# Deployment & Production Launch Checklist (Phase 6)

Self-hosted deployment targeting Node.js >= 22, PostgreSQL >= 16 (with `tzdata >= 2022b` for fixed `Asia/Tehran +03:30`), systemd, and Nginx TLS reverse proxy. **No Docker and no Redis are required in production (D7).**

## 1. Server & Database Preparation
1. Provision PostgreSQL 16+ and verify `tzdata >= 2022b` (`SELECT timestamptz '2026-07-01 00:00:00+00' AT TIME ZONE 'Asia/Tehran'` must show `+03:30`, no DST).
2. Create least-privilege database roles (`giftcard_migrator` owner, `giftcard_app` non-superuser runtime role, `giftcard_ro` read-only reporting role) and register them in `platform_roles`.
3. Create `/etc/giftcard/env` (`chmod 600`, owned by `root:giftcard`) containing:
   - `NODE_ENV=production`
   - `DATABASE_URL` (runtime `giftcard_app` credentials)
   - `MIGRATION_DATABASE_URL` (used strictly during release migrations)
   - `KEY_PROVIDER` (production KMS / Secret Manager — `dev` and `none` are refused/fail-closed)
   - `PAYMENT_GATEWAY` (production X1 adapter), `SMS_PROVIDER` (production X2 adapter), `SUPPLIER_ADAPTERS` (production X3 adapters)
   - `LOG_LEVEL=info`, `OUTBOX_POLL_INTERVAL_MS=2000`, `OUTBOX_BATCH_SIZE=25`

## 2. Release & Rollout Procedure
1. Build release artifact (`npm ci && npm run build`) and deploy to `/opt/giftcard/releases/<sha>`, updating `/opt/giftcard/current` symlink.
2. Run forward-only database migrations:
   ```bash
   npm run db:migrate
   ```
   *(Migrations are strictly forward-only. Never edit or roll back applied migrations; database rollback is restore-from-backup only.)*
3. On first-ever bootstrap ONLY, create the initial `owner` staff user (zero hardcoded passwords — OTP + mandatory TOTP enrollment):
   ```bash
   npm run identity:bootstrap-owner -- --phone 09xxxxxxxxx
   ```
4. Run pre-flight readiness validator:
   ```bash
   npm run ops:verify-prod -- --strict
   ```
5. Install and start hardened systemd units (`deploy/systemd/giftcard-web.service` and `deploy/systemd/giftcard-worker.service`) and Nginx TLS config (`deploy/nginx/giftcard.conf`):
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now giftcard-web giftcard-worker
   sudo nginx -t && sudo systemctl reload nginx
   ```
6. Run post-deployment HTTP smoke tests:
   ```bash
   BASE_URL=https://store.example npm run ops:smoke
   ```
7. **Application rollback:** Point `/opt/giftcard/current` to the previous release directory and restart `giftcard-web` and `giftcard-worker` (safe whenever migrations are additive/backward-compatible).

## 3. Explicit Remaining External Launch Blockers (Must Be Resolved Before Public Commercial Launch)
These items are **intentionally fail-closed** in code and database migrations; none were bypassed or fabricated:

| Blocker | Current Fail-Closed State | Required Action Before Launch |
|---|---|---|
| **D10 Accounting Approval** | `accounting_policy_versions` active row is `'d10-provisional-0'` (`accountant_approved = false`). Checkout, prepayment settlement, delivery revenue recognition, and supplier COGS throw `ORDER_ACCOUNTING_NOT_CONFIGURED`. | Qualified Iranian accountant validates chart of accounts, Mode-B delivery recognition, VAT, COGS, and gateway fees; activate an `APPROVED` version with signed `accountant_reference` via migration. |
| **B2-LEGAL Game Accounts** | `catalog_legal_clearances` has no `CLEARED` entry; DB triggers & catalog queries block game-account publication and sales. | Legal counsel completes ToS/sanctions/account-sharing review; owner records explicit `CLEARED` entry with legal memo reference (`POST /api/admin/catalog/legal-clearance`). |
| **B12 Refund Terms & RET-1** | `refund_policy_versions` uses non-final `temporary-0`; no automatic purge exists (`P-7`). | Legal counsel finalizes digital-goods refund policy and statutory data retention windows. |
| **B10 Monetary Thresholds** | Wallet adjustment & refund thresholds are seeded at `0` Rial (`TIER_2` required for all amounts; `auto_approval_allowed = false`). | Business owner approves production Tier-2 thresholds via two-person `/api/admin/settings` workflow. |
| **D8 Production KMS** | `KEY_PROVIDER=none` fails closed (`KEY_PROVIDER_NOT_CONFIGURED`). | Select and configure production KMS / Secret Manager `KeyProvider` and re-run `SEC-KAT` tests. |
| **X1 Payment Gateway** | `PAYMENT_GATEWAY=none` (`NullPaymentGateway`) fails closed. | Complete merchant onboarding, obtain authoritative gateway API docs & sandbox, implement real `PaymentGateway` adapter (including verified refund capability). |
| **X2 SMS Provider** | `SMS_PROVIDER=none` (`NullSmsProvider`) fails closed. | Select primary + fallback Iranian SMS providers, implement `SmsProvider` adapter for OTP & B7 ready-notices. |
| **X3 Supplier Adapters** | `SUPPLIER_ADAPTERS=none` (empty registry) fails closed. | Obtain authoritative supplier API documentation (confirming idempotency & status-query semantics) and implement real `SupplierAdapter`s. |
| **B1 Launch Catalog & T2 Hosting** | Zero hardcoded products (by design); production server/domain not provisioned from this repo. | Provision production server/PostgreSQL/domain and load real launch catalog via `/admin`. |
