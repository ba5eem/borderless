#!/usr/bin/env bash
# Pulls the latest code for the checked-out branch, applies migrations and restarts the web server.
#   sudo bash /opt/borderless/deploy/update.sh [--branch <branch>]
set -euo pipefail
APP_DIR=/opt/borderless
ENV_FILE=/etc/borderless/borderless.env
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
# Culture links, news feeds and headquarters: rewritten weekly by `cli.js enrich`, so kept
# outside the git checkout like job_boards.json. Seeded from the repo once.
DATA_DIR=/var/lib/borderless
grep -q "^COMPANY_LINKS_FILE=" "$ENV_FILE" || echo "COMPANY_LINKS_FILE=$DATA_DIR/company_links.json" >> "$ENV_FILE"
[ -f "$DATA_DIR/company_links.json" ] || install -o borderless -g borderless -m 0640 "$APP_DIR/data/company_links.json" "$DATA_DIR/company_links.json"
# The compiler is a dev dependency: it builds the web app, then goes.
install_code() { (cd "$APP_DIR/scanner" && npm ci --ignore-scripts --no-audit --no-fund && npm run --silent --if-present build:web && npm prune --omit=dev --ignore-scripts --no-audit --no-fund); }
if ! install_code; then
  echo "The new version does not install or build. Going back to ${old:0:7}." >&2
  git -C "$APP_DIR" reset -q --hard "$old"
  install_code || echo "Going back failed too: see the messages above." >&2
  exit 1
fi
sudo -u borderless bash -c "set -a; . $ENV_FILE; cd $APP_DIR/scanner && node src/cli.js migrate && node src/cli.js sync"

# Unit files may have changed too.
install -m 0644 "$APP_DIR"/deploy/systemd/*.service "$APP_DIR"/deploy/systemd/*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable -q --now borderless-daily.timer borderless-weekly.timer borderless-backup.timer
systemctl restart borderless-web.service
ok=0
for _ in 1 2 3 4 5; do
  if out="$(curl -sS --max-time 5 http://127.0.0.1:3000/health 2>/dev/null)"; then
    printf '%s\n' "${out:0:400}"
    ok=1
    break
  fi
  sleep 2
done
[ "$ok" -eq 1 ] || { echo "Web server did not answer /health on 127.0.0.1:3000" >&2; exit 1; }
