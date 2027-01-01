#!/usr/bin/env bash
# Pulls the latest code for the checked-out branch, applies migrations and restarts the web server.
# Visitors notice nothing (#325): the new version first starts beside the old one, on port 3001. Only
# when it is ready is the old one restarted, while Caddy sends visitors to 3001. If it does not get
# ready, the old version goes on running and the code goes back.
#   sudo bash /opt/borderless/deploy/update.sh [--branch <branch>]
set -euo pipefail
APP_DIR=/opt/borderless
ENV_FILE=/etc/borderless/borderless.env
DATA_DIR=/var/lib/borderless
[ "$(id -u)" -eq 0 ] || { echo "Run as root (sudo)." >&2; exit 1; }
BRANCH="$(git -C "$APP_DIR" rev-parse --abbrev-ref HEAD)"
while [ $# -gt 0 ]; do
  case "$1" in
    --branch) [ $# -ge 2 ] || { echo "--branch requires a value" >&2; exit 2; }; BRANCH="$2"; shift 2 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

# Checked before the code changes, so a Node that is too old leaves the running version alone.
node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1)' \
  || { echo "Node 22.18 or newer is needed (this is $(node --version)): apt-get update && apt-get install nodejs" >&2; exit 1; }

# A scan holds this lock and the lists are merged under it (below): wait now, while nothing has changed yet.
if [ -d "$DATA_DIR" ] && ! flock -n "$DATA_DIR" true; then
  echo "A scan is running: waiting until it ends, at most an hour."
  flock -w 3600 "$DATA_DIR" true || { echo "The scan is still running. Nothing was changed: try again later." >&2; exit 1; }
fi

# The commit to go back to if this one does not build. Set already when the script has restarted itself (below).
old="${BORDERLESS_UPDATE_FROM:-$(git -C "$APP_DIR" rev-parse HEAD)}"
git -C "$APP_DIR" fetch -q origin "$BRANCH"
git -C "$APP_DIR" checkout -q -B "$BRANCH" FETCH_HEAD
# The new code may come with a new update.sh. bash would go on with the old text, so start the new one.
if [ -z "${BORDERLESS_UPDATE_FROM:-}" ] && ! git -C "$APP_DIR" diff --quiet "$old" HEAD -- deploy/update.sh; then
  BORDERLESS_UPDATE_FROM="$old" exec bash "$APP_DIR/deploy/update.sh" --branch "$BRANCH"
fi
echo "Code: ${old:0:7} -> $(git -C "$APP_DIR" rev-parse --short HEAD) ($BRANCH)"

# Owner sign-in (milestone 6). Fill these in by hand: sudoedit /etc/borderless/borderless.env
for key in ADMIN_EMAIL MAIL_FROM RESEND_API_KEY; do
  grep -q "^$key=" "$ENV_FILE" || echo "$key=" >> "$ENV_FILE"
done
# Bad listings reported from the app become GitHub issues (deploy/README.md). Optional.
grep -q "^GITHUB_TOKEN=" "$ENV_FILE" || echo "GITHUB_TOKEN=" >> "$ENV_FILE"
# The address people reach the site at, for the pictures in those issues (#343): the domain Caddy serves.
if ! grep -q "^SITE_URL=" "$ENV_FILE" && [ -f /etc/caddy/Caddyfile ]; then
  domain="$(sed -nE 's/^([A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+) \{$/\1/p' /etc/caddy/Caddyfile | head -n 1)"
  [ -z "$domain" ] || echo "SITE_URL=https://$domain" >> "$ENV_FILE"
fi
# Culture links, news feeds and headquarters: rewritten weekly by `cli.js enrich`, so kept
# outside the git checkout like job_boards.json. Seeded from the repo once.
grep -q "^COMPANY_LINKS_FILE=" "$ENV_FILE" || echo "COMPANY_LINKS_FILE=$DATA_DIR/company_links.json" >> "$ENV_FILE"
[ -f "$DATA_DIR/company_links.json" ] || install -o borderless -g borderless -m 0640 "$APP_DIR/data/company_links.json" "$DATA_DIR/company_links.json"
# The compiler is a dev dependency: it builds the web app, then goes.
install_code() { (cd "$APP_DIR/scanner" && npm ci --ignore-scripts --no-audit --no-fund && npm run --silent --if-present build:web && npm prune --omit=dev --ignore-scripts --no-audit --no-fund); }
# The server keeps its own lists, rewritten by the weekly re-check: what changed in the repository goes into
# them, as in deploy/docker/autodeploy.sh (#364). Scans hold the lock on the folder (the systemd units), so
# none reads or rewrites a list meanwhile.
lists="$(mktemp -d)"
trap 'rm -rf "$lists"' EXIT
merge_lists() {
  local f n
  for f in job_boards company_links; do
    [ -f "$DATA_DIR/$f.json" ] && git -C "$APP_DIR" cat-file -e "$old:data/$f.json" 2>/dev/null || continue
    ! git -C "$APP_DIR" diff --quiet "$old" HEAD -- "data/$f.json" || continue
    git -C "$APP_DIR" show "$old:data/$f.json" > "$lists/base.json" || return 1
    flock -n "$DATA_DIR" true || echo "A scan is running: waiting until it ends, at most an hour."
    n="$(flock -w 3600 "$DATA_DIR" bash -c 'cp -p "$1" "$2" && node "$3" "$4" "$5" "$1"' bash \
      "$DATA_DIR/$f.json" "$lists/$f.before" "$APP_DIR/scripts/merge-list.ts" "$lists/base.json" "$APP_DIR/data/$f.json")" || return 1
    echo "$f: $n companies updated in the server's list"
  done
}
install_units() { install -m 0644 "$APP_DIR"/deploy/systemd/*.service "$APP_DIR"/deploy/systemd/*.timer /etc/systemd/system/ && systemctl daemon-reload; }
go_back() { # $1 what happened. The web server was not touched: it still runs the old version.
  local f
  echo "$1 Going back to ${old:0:7}." >&2
  for f in job_boards company_links; do
    [ ! -f "$lists/$f.before" ] || { cp -p "$lists/$f.before" "$DATA_DIR/$f.json.new" && mv -f "$DATA_DIR/$f.json.new" "$DATA_DIR/$f.json"; } || echo "Could not put the old $f list back." >&2
  done
  git -C "$APP_DIR" reset -q --hard "$old"
  install_code || echo "Going back failed too: see the messages above." >&2
}
install_code || { go_back 'The new version does not install or build.'; exit 1; }
merge_lists || { go_back "The server's company lists could not be updated."; exit 1; }
sudo -u borderless bash -c "set -a; . $ENV_FILE; cd $APP_DIR/scanner && node src/cli.js migrate && node src/cli.js sync" \
  || { go_back 'The database could not be brought up to date.'; exit 1; } # a migration leaves the old version working

# Unit files may have changed too.
install_units
systemctl enable -q --now borderless-daily.timer borderless-weekly.timer borderless-backup.timer

ready() { # $1 the port: until the version there says it can answer visitors
  local i
  for ((i = 0; i < ${TRIES:-60}; i++)); do
    curl -sf --max-time 5 -o /dev/null "http://127.0.0.1:$1/ready" && return 0
    sleep 1
  done
  return 1
}
systemctl restart borderless-web-next.service
if ! ready 3001; then
  journalctl -u borderless-web-next -n 40 --no-pager >&2 || true
  systemctl stop borderless-web-next.service
  go_back 'The new version does not start.'
  install_units
  exit 1
fi
systemctl restart borderless-web.service
if ! ready 3000; then
  echo "The new version started on port 3001 but not on 3000: 3001 is left running and answers visitors. See: journalctl -u borderless-web" >&2
  exit 1
fi
systemctl stop borderless-web-next.service
out=$(curl -sS --max-time 5 http://127.0.0.1:3000/health || true)
printf '%s\n' "${out:0:400}"
if [ -f /etc/caddy/Caddyfile ] && ! grep -q '127.0.0.1:3001' /etc/caddy/Caddyfile; then
  echo "Caddy does not know port 3001 yet, so visitors saw this restart. Do this once: $APP_DIR/deploy/README.md, \"Updates without a gap\""
fi
