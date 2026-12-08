#!/usr/bin/env bash
set -euo pipefail

# Isolated PostgreSQL restore verification drill (Phase 5/6).
# Verifies backup checksum, restores into a fresh temporary database, and checks critical table integrity.
# Usage: ADMIN_DATABASE_URL=... BACKUP_FILE=/var/backups/giftcard/giftcard_....dump ./scripts/restore-drill.sh

: "${ADMIN_DATABASE_URL:?ADMIN_DATABASE_URL (superuser/createdb) is required}"
: "${BACKUP_FILE:?BACKUP_FILE path is required}"

if [ -f "${BACKUP_FILE}.sha256" ]; then
  sha256sum -c "${BACKUP_FILE}.sha256"
fi

DRILL_DB="giftcard_restore_drill_$(date -u +%Y%m%d%H%M%S)"
trap 'psql "${ADMIN_DATABASE_URL}" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"${DRILL_DB}\";" >/dev/null 2>&1 || true' EXIT

psql "${ADMIN_DATABASE_URL}" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"${DRILL_DB}\";"
DRILL_URL="${ADMIN_DATABASE_URL%/*}/${DRILL_DB}"

pg_restore --dbname="${DRILL_URL}" --no-owner --no-acl --exit-on-error "${BACKUP_FILE}"

psql "${DRILL_URL}" -v ON_ERROR_STOP=1 -c "
  SELECT
    (SELECT count(*) FROM ledger_transactions) AS ledger_txns,
    (SELECT count(*) FROM orders) AS orders_count,
    (SELECT count(*) FROM audit_logs) AS audit_count,
    (SELECT count(*) FROM operational_job_locks) AS job_locks_count;
"

echo "Restore drill PASSED on isolated database ${DRILL_DB}."
