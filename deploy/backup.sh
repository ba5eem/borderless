#!/usr/bin/env bash
# Dumps the Borderless database to /var/backups/borderless and keeps the last 14 days.
# Run by borderless-backup.timer. Restore with:
#   pg_restore --clean --if-exists -d "$DATABASE_URL" /var/backups/borderless/borderless-YYYY-MM-DD.dump
set -euo pipefail
umask 077
: "${DATABASE_URL:?DATABASE_URL is not set}"
dir=/var/backups/borderless
out="$dir/borderless-$(date -u +%F).dump"
pg_dump --format=custom --file="$out.tmp" "$DATABASE_URL"
mv "$out.tmp" "$out"
find "$dir" -name 'borderless-*.dump' -mtime +14 -delete
echo "Backed up to $out ($(du -h "$out" | cut -f1))"
