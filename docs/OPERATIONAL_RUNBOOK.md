# Operational Runbook — Backup, Rotation, Monitoring & Incident Recovery

## 1. PostgreSQL Backup & Restore Drill
- **Daily automated backup:** Run `./scripts/backup-postgres.sh` via systemd timer or cron with read-only dump credentials; ship encrypted `.dump` and `.dump.sha256` off-host to isolated backup storage.
- **Monthly restore drill (mandatory before launch & recurring):** Run `./scripts/restore-drill.sh` against a disposable test database, confirm SHA-256 verification, zero `pg_restore` errors, and verify `ledger_transactions`, `orders`, `audit_logs`, and `operational_job_locks`.
- **No deletion / purge (P-7):** Financial, audit, and secret-access records are append-only and never purged until RET-1 legal/accounting periods are explicitly approved.

## 2. Cryptographic Key & Secret Rotation (D8)
- **KEK rotation (envelope encryption):**
  1. Provision new KEK version `v(N+1)` in KMS / Secret Manager (never store KEKs in PostgreSQL or admin UI).
  2. Re-run `SEC-KAT` known-answer tests against the production `KeyProvider` before enabling `v(N+1)`.
  3. Set `v(N+1)` as active sealing version while keeping `vN` decrypt-capable.
  4. Run the background re-wrap job over `digital_codes`, `delivery_secrets`, `supplier_credentials`, `supplier_order_secrets`, and `admin_totp`.
  5. Retire `vN` ONLY after confirming zero rows still reference `vN`.
- **HMAC Pepper rotation (code duplicate fingerprinting):**
  1. Add pepper version `v(N+1)` alongside `vN`.
  2. Duplicate checks automatically compute fingerprints across all configured versions (`fingerprintsAllVersions`), preserving duplicate rejection seamlessly across rotations.
- **Session / API / Provider credentials:** Rotate provider credentials via `setSupplierCredentials` (write-only, previous row marked `REPLACED`); never log or display plaintext credentials.

## 3. Monitoring & Alerting Thresholds
Poll `GET /api/health` (liveness), `GET /api/ready` (DB readiness), and `GET /api/admin/jobs` / `DAILY_RECONCILIATION` findings:
- **CRITICAL (page on-call immediately):**
  - Any `LEDGER_INTEGRITY`, `INVENTORY_INTEGRITY`, `TOPUPS_INCOMPLETE`, or `PAID_ORDER_POSTING` (`CANCELLED` paid order without `COMPLETED` refund) finding from `DAILY_RECONCILIATION`.
  - `outbox.dead > 0` (dead-lettered transactional outbox events).
  - `GET /api/ready` returning `503`.
- **WARN (investigate within 1 hour):**
  - Any critical operational job with `consecutiveFailures >= 3`.
  - `outbox.oldestPendingSeconds > 900`.
  - Aged open `order_holds` (`LATE_PAYMENT_NO_RESERVATION`, `PAYMENT_NEEDS_REVIEW`, `SUPPLIER_UNKNOWN`) or `PROCESSING` gateway refunds past 15 minutes.

## 4. Incident & Recovery Playbooks
- **Late payment hold (`LATE_PAYMENT_NO_RESERVATION`, D9):** Money is parked safely in `SUSPENSE_UNRESOLVED_RECEIPTS`; no code was delivered. Admin inspects stock and either resolves via `POST /api/admin/orders/holds/[id]/resolve` (`RE_RESERVE`) or opens a refund from suspense (`B12`/`B13`). Never extend expired reservations.
- **Ambiguous gateway refund (`PROCESSING` + `UNKNOWN`/`ACCEPTED`, B13):** Never blindly re-submit a gateway refund. Verify settlement directly in the payment provider's merchant portal, then record the verified outcome (`CONFIRMED` with exact Rial amount, `IRR`, and provider reference — or `REJECTED`) via `POST /api/admin/refunds/[id]` (`action: "investigate"`).
- **Ambiguous supplier order (`UNKNOWN` / `SUBMITTING`, X3):** Never submit a duplicate order to a second supplier. Use `reconcileSupplierOrder` (status query) or manual resolution (`resolveSupplierOrderManually`) after verifying with the supplier.
- **Staff lost MFA device (B14):** Never bypass TOTP or disable MFA. Initiate the two-person audited MFA recovery workflow (`requestMfaRecovery` -> independent `approveMfaRecovery` -> `completeMfaRecovery`), which revokes all active sessions and requires fresh TOTP enrollment.
- **Dead-lettered outbox event:** Inspect `outbox_events.last_error` (redacted error classification), fix the underlying handler/provider issue, and never manually delete outbox rows (P-7).
