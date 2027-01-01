#!/usr/bin/env bash
# Puts a dump of backup.sh in the place of the live database (deploy/README.md, "Restoring for real").
#   on a server with systemd, as root:   bash /opt/borderless/deploy/restore.sh /var/backups/borderless/<dump>
#   with Docker, in a `cron` container:  bash /app/deploy/restore.sh /backups/<dump>
# Stop the site and its jobs first. The dump goes into a new, empty database, which takes the name of the live one
# only once everything is in it. pg_restore --clean into the live one drops only what the dump knows, so the
# tables of a newer version keep the old ones from going, and old and new data end up mixed (#479).
# Until that moment nothing has changed. The database from before stays, under another name, until you drop it.
set -euo pipefail
dump="${1:-}"
[ -n "$dump" ] && [ $# -eq 1 ] || { echo "usage: $0 <dump>" >&2; exit 2; }
[ -r "$dump" ] || { echo "No such dump, or it cannot be read: $dump" >&2; exit 2; }
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Only this line of the settings: the others need not be words that bash can read, such as MAIL_FROM=Name <address>.
env_file=/etc/borderless/borderless.env
if [ -z "${DATABASE_URL:-}" ] && [ -r "$env_file" ]; then DATABASE_URL="$(sed -n 's/^DATABASE_URL=//p' "$env_file" | tail -n 1 | sed -E "s/^(['\"])(.*)\1\$/\2/")"; export DATABASE_URL; fi
# shellcheck source=deploy/pg-env.sh
. "$here/pg-env.sh"
live="$PGDATABASE" stamp="$(date -u +%Y%m%d_%H%M%S)"
new="${live}_restore_$stamp" old="${live}_before_$stamp"
q() { psql -qXAt -v ON_ERROR_STOP=1 "$@"; }
# Making and renaming databases: the app's own role may do that with Docker; with systemd `postgres` does.
if [ "$(q -d "$live" -c 'SELECT rolsuper OR rolcreatedb FROM pg_roles WHERE rolname = current_user')" = t ]; then admin() { q -d postgres "$@"; }
else admin() { (cd / && sudo -u postgres psql -qXAt -v ON_ERROR_STOP=1 -p "${PGPORT:-5432}" -d postgres "$@"); }; fi
id() { printf '"%s"' "${1//\"/\"\"}"; }
text() { printf "'%s'" "${1//\'/\'\'}"; }

made='' closed=''
undo() {
  local code=$?
  [ -z "$closed" ] || admin -c "ALTER DATABASE $(id "$live") ALLOW_CONNECTIONS true" || echo "$live still refuses connections: ALTER DATABASE $(id "$live") ALLOW_CONNECTIONS true" >&2
  [ -z "$made" ] || admin -c "DROP DATABASE IF EXISTS $(id "$new")" || echo "Could not drop $new." >&2
  [ "$code" = 0 ] || echo "Not restored. The live database is as it was." >&2
}
trap undo EXIT

pg_restore --list "$dump" > /dev/null # is it a dump at all?
admin -c "CREATE DATABASE $(id "$new") OWNER $(id "$PGUSER") TEMPLATE template0 ENCODING 'UTF8'"
made=1
echo "Restoring $dump into $new"
pg_restore --no-owner --no-privileges --exit-on-error -d "$new" "$dump"
[ "$(q -d "$new" -c 'SELECT count(*) FROM schema_migrations')" -gt 0 ] # of this app, and not empty
# The dump can be older than the code.
(cd "$here/../scanner" && DATABASE_URL="$(node -e 'const u = new URL(process.env.DATABASE_URL); u.pathname = `/${encodeURIComponent(process.argv[1])}`; console.log(u.href)' "$new")" node src/cli.js migrate)
# When the backup and the weekly re-check last ran is about this server, not about the data in the dump (#480).
if jobs="$(q -d "$live" -c "SELECT format('INSERT INTO job_runs VALUES (%L, %L, %L) ON CONFLICT (job) DO UPDATE SET ok_at = EXCLUDED.ok_at, watched_since = EXCLUDED.watched_since;', job, ok_at, watched_since) FROM job_runs" 2> /dev/null)"; then q -d "$new" -c "$jobs"; fi

# The swap: nobody gets in, whoever is still in goes, and both names change together or not at all.
admin -c "ALTER DATABASE $(id "$live") ALLOW_CONNECTIONS false"
closed=1
admin -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ($(text "$live"), $(text "$new"))" > /dev/null
admin -c "BEGIN; ALTER DATABASE $(id "$live") RENAME TO $(id "$old"); ALTER DATABASE $(id "$new") RENAME TO $(id "$live"); COMMIT"
made='' closed=''
admin -c "ALTER DATABASE $(id "$old") ALLOW_CONNECTIONS true" || true
echo "Restored. $live is now what was in the dump, brought up to date."
echo "The one from before is $old. When you no longer need it: DROP DATABASE $(id "$old")"
