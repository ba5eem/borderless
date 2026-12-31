#!/usr/bin/env bash
# Upgrade test (#145): a database migrated, and seeded with the browser fixture where that
# commit has one, by an earlier commit is migrated forward by this checkout, then read through
# the API. Run from the repository root with DATABASE_URL set to a database whose user may
# create databases.
#
#   .github/scripts/upgrade-check.sh [earlier commit]   (default: HEAD~1)
set -euo pipefail

base=${1:-}
if [ -z "$base" ] || [ "$base" = 0000000000000000000000000000000000000000 ] || ! git cat-file -e "$base^{commit}" 2>/dev/null; then
  base=$(git rev-parse HEAD~1)
fi
root=$(git rev-parse --show-toplevel)
old=$(mktemp -d)
db="borderless_upgrade_$$"
url=$(node -e 'const u = new URL(process.env.DATABASE_URL); u.pathname = "/" + process.argv[1]; console.log(u.href)' "$db")
cleanup() {
  git -C "$root" worktree remove --force "$old" >/dev/null 2>&1 || true
  psql "$DATABASE_URL" -qc "DROP DATABASE IF EXISTS $db" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "Previous schema: $(git log -1 --format='%h %s' "$base")"
git worktree add --detach "$old" "$base" >/dev/null 2>&1
ln -s "$root/scanner/node_modules" "$old/scanner/node_modules"
psql "$DATABASE_URL" -qc "CREATE DATABASE $db"

seeded=0
seed=$(cd "$old/scanner" && ls browser/seed.ts browser/seed.js 2>/dev/null | head -1 || true)
if [ -n "$seed" ]; then
  (cd "$old/scanner" && DATABASE_URL="$url" node "$seed")
  seeded=1
else
  (cd "$old/scanner" && DATABASE_URL="$url" node src/cli.js migrate)
fi

cd "$root/scanner"
DATABASE_URL="$url" node src/cli.js migrate
DATABASE_URL="$url" node src/cli.js status
files=$(ls db/migrations/*.sql | wc -l)
recorded=$(psql "$url" -Atc 'SELECT count(*) FROM schema_migrations')
if [ "$files" != "$recorded" ]; then echo "Expected $files migrations recorded, found $recorded" >&2; exit 1; fi
DATABASE_URL="$url" node "$root/.github/scripts/api-smoke.mjs" "$seeded"
echo "Upgrade from $(git rev-parse --short "$base") is fine ($recorded migrations)."
