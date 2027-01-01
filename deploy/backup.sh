#!/usr/bin/env bash
# Dumps the Borderless database to /var/backups/borderless and keeps the last 14 days.
# Run by borderless-backup.timer. With a word, the dump gets it in its name, so that an extra one never
# replaces the day's own (#351): backup.sh before-1a2b3c4 -> borderless-YYYY-MM-DD-before-1a2b3c4.dump
# Restore with:
#   . deploy/pg-env.sh && pg_restore --clean --if-exists -d "$PGDATABASE" /var/backups/borderless/borderless-YYYY-MM-DD.dump
set -euo pipefail
umask 077
: "${DATABASE_URL:?DATABASE_URL is not set}"
dir="${BACKUP_DIR:-/var/backups/borderless}"
case "${1:-}" in *[!A-Za-z0-9-]*) echo "Only letters, digits and - can go in the name: $1" >&2; exit 2 ;; esac
out="$dir/borderless-$(TZ="${SCAN_TZ:-UTC}" date +%F)${1:+-$1}.dump"
trap 'rm -f "$out.tmp"' EXIT
# shellcheck source=deploy/pg-env.sh
. "$(dirname "${BASH_SOURCE[0]}")/pg-env.sh"
pg_dump --format=custom --file="$out.tmp"
mv "$out.tmp" "$out"
find "$dir" -name 'borderless-*.dump' -mtime +14 -delete
echo "Backed up to $out ($(du -h "$out" | cut -f1))"
