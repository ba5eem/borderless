#!/usr/bin/env bash
# Dumps the Borderless database to /var/backups/borderless and keeps the last 14 days.
# Run by borderless-backup.timer. Restore with:
#   pg_restore --clean --if-exists -d "$DATABASE_URL" /var/backups/borderless/borderless-YYYY-MM-DD.dump
set -euo pipefail
umask 077
: "${DATABASE_URL:?DATABASE_URL is not set}"
dir="${BACKUP_DIR:-/var/backups/borderless}"
out="$dir/borderless-$(TZ="${SCAN_TZ:-UTC}" date +%F).dump"
trap 'rm -f "$out.tmp"' EXIT
# Pass credentials via libpq env vars so the password never appears in process arguments.
if [[ "$DATABASE_URL" =~ ^postgres(ql)?://([^:]+):([^@]+)@([^:/]+)(:([0-9]+))?/([^?]+) ]]; then
  PGUSER="${BASH_REMATCH[2]}" PGPASSWORD="${BASH_REMATCH[3]}" PGHOST="${BASH_REMATCH[4]}" \
    PGPORT="${BASH_REMATCH[6]:-5432}" PGDATABASE="${BASH_REMATCH[7]}" \
    pg_dump --format=custom --file="$out.tmp"
else
  pg_dump --format=custom --file="$out.tmp" "$DATABASE_URL"
fi
mv "$out.tmp" "$out"
find "$dir" -name 'borderless-*.dump' -mtime +14 -delete
echo "Backed up to $out ($(du -h "$out" | cut -f1))"
