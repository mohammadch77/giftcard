#!/usr/bin/env bash
set -euo pipefail

# PostgreSQL production backup script (Phase 5/6).
# Uses pg_dump custom format with SHA-256 manifest. Never prints DATABASE_URL.
# Usage: DATABASE_URL=... BACKUP_DIR=/var/backups/giftcard ./scripts/backup-postgres.sh

: "${DATABASE_URL:?DATABASE_URL is required}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/giftcard}"
mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/giftcard_${STAMP}.dump"

pg_dump --dbname="${DATABASE_URL}" --format=custom --no-owner --no-acl --file="${OUT_FILE}"
chmod 600 "${OUT_FILE}"
sha256sum "${OUT_FILE}" > "${OUT_FILE}.sha256"

echo "Backup written: ${OUT_FILE}"
