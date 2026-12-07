#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${1:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "${BACKUP_DIR}"
OUT_FILE="${BACKUP_DIR}/alder_barbershop_${TIMESTAMP}.dump"

if [[ -n "${DATABASE_URL:-}" ]]; then
  pg_dump --format=custom --no-owner --no-privileges --file="${OUT_FILE}" "${DATABASE_URL}"
elif [[ -n "${PGHOST:-}" && -n "${PGDATABASE:-}" && -n "${PGUSER:-}" ]]; then
  pg_dump --format=custom --no-owner --no-privileges --file="${OUT_FILE}"
else
  echo "Error: Set DATABASE_URL or PGHOST/PGDATABASE/PGUSER/PGPASSWORD before running backup-db.sh." >&2
  exit 1
fi

echo "Backup written to ${OUT_FILE}"
