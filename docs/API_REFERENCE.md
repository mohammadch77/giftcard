# Gaming Store — API Reference (Phase 3)

All endpoints live under Next.js App Router (`src/app/api/**`), return JSON with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`, validate inputs strictly with Zod, and map domain errors without leaking internal details or secrets.

## Security & Conventions
- **Money:** All monetary fields in APIs are integer **Rial (`IRR`)**; UI displays Toman (`Rial / 10`).
- **Sessions & Cookies (`HTTP-1`):** Production uses `__Host-session` (`HttpOnly; Secure; SameSite=Lax; Path=/`); local development uses `gs_session` (`HttpOnly; SameSite=Lax; Path=/`). Tokens are rotated on staff MFA completion.
- **CSRF Protection:** All state-changing methods (`POST`/`PUT`/`PATCH`/`DELETE`) enforce same-origin `Origin`/`Referer` matching and reject `Sec-Fetch-Site: cross-site`.
- **Idempotency:** Checkout and wallet top-ups require `Idempotency-Key` header (min 8 chars).
- **Authorization:** Customer endpoints verify customer session + ownership (IDOR-safe). Admin endpoints enforce `STAFF` session, mandatory TOTP MFA (`B14`), granular RBAC permissions, and fresh step-up authentication on sensitive actions.

## Health & Readiness
| Method | Path | Description |
|---|---|---|
| `GET` | `/api/health` | Liveness check (no DB access, no secrets) |
| `GET` | `/api/ready` | Readiness check (verifies PostgreSQL connectivity) |

## Customer Endpoints
| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/auth/otp/request` | Public (rate-limited) | Request mobile OTP (`phone`) |
| `POST` | `/api/auth/otp/verify` | Public (rate-limited) | Verify 6-digit OTP and set session cookie |
| `POST` | `/api/auth/logout` | Session | Revoke current session and clear cookie |
| `GET` | `/api/auth/me` | Session | Current actor summary (`userId`, `kind`, `mfaVerified`, `roles`) |
| `GET` | `/api/catalog/products` | Public | Published, sellable variants (`brand`, `category`, `type`, `q`, `limit`, `after`) |
| `GET` | `/api/catalog/products/[id]` | Public | Single sellable variant snapshot & public attributes |
| `POST` | `/api/cart/quote` | Public | Authoritative server-side cart quote (never accepts client prices) |
| `POST` | `/api/checkout` | Customer | Create order (`WALLET` or `GATEWAY`, requires `Idempotency-Key`) |
| `GET` | `/api/orders` | Customer | Customer's own order history |
| `GET` | `/api/orders/[id]` | Customer | Single order + deliveries with OPS-2a trusted `expiresAt` (never secrets) |
| `POST` | `/api/orders/[id]/pay-wallet` | Customer | Settle a `WALLET` order (fails closed until D10 is approved) |
| `POST` | `/api/orders/[id]/cancel` | Customer | Cancel an unpaid `PENDING_PAYMENT` order |
| `POST` | `/api/orders/[id]/refund` | Customer | Request a refund review (B12) |
| `POST` | `/api/deliveries/[id]/reveal` | Customer | Rate-limited, audited on-site secret reveal (`B7`) |
| `GET` | `/api/wallet` | Customer | Wallet balance & active B5 top-up limits + daily usage |
| `POST` | `/api/wallet/topups` | Customer | Start a wallet top-up (`amountRial`, `Idempotency-Key`) |
| `GET` | `/api/notifications` | Customer | B7 in-app ready-notices (never codes/credentials) |
| `POST` | `/api/notifications/[id]/read` | Customer | Mark a ready-notice as read |
| `POST` | `/api/payments/callback` | Gateway trigger | Triggers server-to-server verification (`confirmGatewayPayment` / `completeTopUp`) |

## Admin Endpoints
All require authenticated `STAFF` session with verified TOTP MFA (except `/api/admin/auth/mfa` during enrollment/verification) plus granular module permissions.

| Method | Path | Permission | Description |
|---|---|---|---|
| `POST` | `/api/admin/auth/mfa` | Staff | TOTP MFA `enroll`, `confirm`, `verify`, `step_up` |
| `GET` | `/api/admin/overview` | `orders.read` | Operational overview (worker health, D10 status, legal clearance, queues) |
| `GET/POST` | `/api/admin/catalog/products` | `catalog.products.read` / `.manage` | List published & incompatible variants; create product |
| `POST` | `/api/admin/catalog/variants` | `catalog.products.manage` | Create variant (validates C-2 matrix & B2-STOCK strategy) |
| `POST` | `/api/admin/catalog/variants/[id]/fulfillment` | `catalog.fulfillment.change` (step-up) | Protected fulfillment-method change with all 4 usage probes (`C-2P`/`C-2d`) |
| `GET/POST` | `/api/admin/catalog/legal-clearance` | `catalog.products.read` / `catalog.legal.record` (step-up) | Read or record append-only `B2-LEGAL` game-account clearance |
| `POST` | `/api/admin/inventory/import` | `inventory.codes.import` | Encrypted code/account batch import (with optional OPS-2 expiry) |
| `POST` | `/api/admin/inventory/stock` | `inventory.stock.adjust` / `inventory.codes.manage` | Adjust manual stock or trigger code expiry sweeper |
| `POST` | `/api/admin/inventory/codes/[id]/replace` | `inventory.codes.replace` (step-up) | Create linked OPS-2b replacement code without altering expired/void original |
| `GET` | `/api/admin/orders/holds` | `orders.read` | List open order holds |
| `POST` | `/api/admin/orders/holds/[id]/resolve` | `orders.resolve_hold` (step-up) | Resolve eligible hold (`RE_RESERVE` or `KEEP_ON_HOLD`) |
| `GET` | `/api/admin/fulfillment/tasks` | `fulfillment.tasks.read` | List fulfillment tasks |
| `POST` | `/api/admin/fulfillment/tasks/[id]` | `fulfillment.tasks.manage` | `claim` or `complete` manual fulfillment task |
| `GET` | `/api/admin/refunds` | `orders.refunds.read` | List refunds by status |
| `GET/POST` | `/api/admin/refunds/[id]` | `orders.refunds.*` (step-up) | Inspect refund; `approve` (four-eyes + tier-2), `reject`, `execute`, `investigate` (B13) |
| `GET` | `/api/admin/payments/review` | `payments.read` | List payments in `NEEDS_REVIEW` |
| `GET/POST` | `/api/admin/suppliers` | `suppliers.read` / `suppliers.sync` | List suppliers & unresolved supplier orders; trigger catalog sync |
| `POST` | `/api/admin/wallet/adjustments` | `wallet.adjust.*` (step-up) | Two-person wallet adjustment `request` & `decide` |
| `GET/POST` | `/api/admin/settings` | Module settings permissions (step-up) | **ADM-1** unified API over typed module settings (B3 TTL, B5 limits, B10 thresholds) |
| `GET/POST` | `/api/admin/jobs` | `orders.reconciliation.read` / `.run` | Worker job health snapshot and authorized manual job execution (`ORD-1`) |
| `POST` | `/api/admin/reconciliation` | `orders.reconciliation.run` | Run OPS-3 read-only integrity reconciliation with `supplierUnresolved` wired |
| `GET` | `/api/admin/notifications` | `notifications.read` | Inspect B7 notification delivery records |
