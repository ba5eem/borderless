#!/usr/bin/env bash
# Sets up a fresh droplet to run Borderless. Safe to run again: each step checks first.
#
#   curl -fsSLO https://raw.githubusercontent.com/ba5eem/borderless/<branch>/deploy/setup.sh
#   sudo bash setup.sh [--branch <branch>] [--domain <name>]
#
# Without --branch it uses the repository's default branch.
#
# Supports Ubuntu 22.04 / 24.04 and Debian 12. Installs Node 22, PostgreSQL, Caddy (HTTPS),
# a firewall, and systemd timers for the hourly scan, the weekly board re-check and backups.
set -euo pipefail

BRANCH=
DOMAIN=borderless.cyclebyte.dev
REPO=https://github.com/ba5eem/borderless.git
APP_DIR=/opt/borderless
DATA_DIR=/var/lib/borderless
BACKUP_DIR=/var/backups/borderless
ENV_FILE=/etc/borderless/borderless.env

while [ $# -gt 0 ]; do
  case "$1" in
    --branch) [ $# -ge 2 ] || { echo "--branch requires a value" >&2; exit 2; }; BRANCH="$2"; shift 2 ;;
    --domain) [ $# -ge 2 ] || { echo "--domain requires a value" >&2; exit 2; }; DOMAIN="$2"; shift 2 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

case "$DOMAIN" in
  ''|*[!A-Za-z0-9.-]*) echo "Invalid domain: $DOMAIN" >&2; exit 2 ;;
esac

step() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
[ "$(id -u)" -eq 0 ] || { echo "Run as root (sudo)." >&2; exit 1; }
# shellcheck source=/dev/null
. /etc/os-release
case "$ID:$VERSION_ID" in
  ubuntu:22.04|ubuntu:24.04|debian:12) ;;
  *) echo "Untested system $PRETTY_NAME; continuing anyway." >&2 ;;
esac
export DEBIAN_FRONTEND=noninteractive

step "System packages"
apt-get update -q
apt-get install -y -q ca-certificates curl gnupg git ufw postgresql postgresql-contrib openssl

step "Swap (the scan holds a few thousand postings in memory)"
if [ "$(swapon --show --noheadings | wc -l)" -eq 0 ] && [ "$(awk '/MemTotal/ {print $2}' /proc/meminfo)" -lt 2000000 ]; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo "Added 1 GB swap."
else
  echo "Swap already present or enough memory."
fi

step "Node.js 22.18 or newer (it runs TypeScript)"
if ! command -v node >/dev/null || ! node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1)'; then
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update -q && apt-get install -y -q nodejs
fi
node --version

step "Caddy"
if ! command -v caddy >/dev/null; then
  apt-get install -y -q debian-keyring debian-archive-keyring apt-transport-https
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -q && apt-get install -y -q caddy
fi
caddy version

step "Service user and folders"
id borderless >/dev/null 2>&1 || useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin borderless
install -d -o borderless -g borderless -m 0750 "$DATA_DIR" "$BACKUP_DIR"
install -d -o root -g borderless -m 0750 /etc/borderless

step "Code"
if [ -d "$APP_DIR/.git" ]; then
  [ -n "$BRANCH" ] || BRANCH="$(git -C "$APP_DIR" rev-parse --abbrev-ref HEAD)"
  old="$(git -C "$APP_DIR" rev-parse HEAD)"
  git -C "$APP_DIR" fetch -q origin "$BRANCH"
  git -C "$APP_DIR" checkout -q -B "$BRANCH" FETCH_HEAD
  # As update.sh does (#496), and at once: the next update looks only at what changes after this commit.
  # shellcheck source=deploy/merge-lists.sh
  . "$APP_DIR/deploy/merge-lists.sh"
  lists="$(mktemp -d)"
  merge_lists "$old" "$lists" || { git -C "$APP_DIR" reset -q --hard "$old"; echo "The server's company lists could not be updated, so the code is back at ${old:0:7}. Run this again." >&2; exit 1; }
  rm -rf "$lists"
else
  git clone -q ${BRANCH:+--branch "$BRANCH"} "$REPO" "$APP_DIR"
fi
git -C "$APP_DIR" log -1 --format='%h %s (%D)'
# The compiler is a dev dependency: it builds the web app, then goes.
(cd "$APP_DIR/scanner" && npm ci --ignore-scripts --no-audit --no-fund && npm run --silent build:web && npm prune --omit=dev --ignore-scripts --no-audit --no-fund)

step "Database"
systemctl enable --now postgresql
if [ ! -f "$ENV_FILE" ]; then
  PW="$(openssl rand -hex 24)"
  if sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='borderless'" | grep -q 1; then
    sudo -u postgres psql -q <<SQL
ALTER ROLE borderless WITH LOGIN PASSWORD '$PW';
SQL
  else
    sudo -u postgres psql -q <<SQL
CREATE ROLE borderless WITH LOGIN PASSWORD '$PW';
SQL
  fi
  (
    umask 027
    cat > "$ENV_FILE" <<ENV
DATABASE_URL=postgres://borderless:$PW@127.0.0.1:5432/borderless
SCAN_TZ=Asia/Manila
JOB_BOARDS_FILE=$DATA_DIR/job_boards.json
COMPANY_LINKS_FILE=$DATA_DIR/company_links.json
PORT=3000
HOST=127.0.0.1
NODE_ENV=production
ENV
  )
  chown root:borderless "$ENV_FILE"; chmod 0640 "$ENV_FILE"
  echo "Wrote $ENV_FILE"
fi
# Culture links, news feeds and headquarters (written weekly by `cli.js enrich`), for installs older than them.
grep -q "^COMPANY_LINKS_FILE=" "$ENV_FILE" || echo "COMPANY_LINKS_FILE=$DATA_DIR/company_links.json" >> "$ENV_FILE"
# Owner sign-in (milestone 6). Fill these in by hand: sudoedit /etc/borderless/borderless.env
for key in ADMIN_EMAIL MAIL_FROM RESEND_API_KEY; do
  grep -q "^$key=" "$ENV_FILE" || echo "$key=" >> "$ENV_FILE"
done
# Bad listings reported from the app become GitHub issues (deploy/README.md). Optional.
grep -q "^GITHUB_TOKEN=" "$ENV_FILE" || echo "GITHUB_TOKEN=" >> "$ENV_FILE"
# The address people reach the site at, for the pictures in those issues (#343).
grep -q "^SITE_URL=" "$ENV_FILE" || echo "SITE_URL=https://$DOMAIN" >> "$ENV_FILE"
sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='borderless'" | grep -q 1 \
  || sudo -u postgres createdb -O borderless --encoding=UTF8 borderless
# The weekly re-check rewrites the board list here, so git pulls never conflict with it.
[ -f "$DATA_DIR/job_boards.json" ] || install -o borderless -g borderless -m 0640 "$APP_DIR/data/job_boards.json" "$DATA_DIR/job_boards.json"
[ -f "$DATA_DIR/company_links.json" ] || install -o borderless -g borderless -m 0640 "$APP_DIR/data/company_links.json" "$DATA_DIR/company_links.json"
sudo -u borderless bash -c "set -a; . $ENV_FILE; cd $APP_DIR/scanner && node src/cli.js migrate && node src/cli.js sync"

step "systemd units"
install -m 0644 "$APP_DIR"/deploy/systemd/*.service "$APP_DIR"/deploy/systemd/*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable -q --now borderless-web.service
systemctl restart borderless-web.service
systemctl enable -q --now borderless-daily.timer borderless-weekly.timer borderless-backup.timer

step "Caddy site for $DOMAIN"
sed "s/__DOMAIN__/$DOMAIN/" "$APP_DIR/deploy/Caddyfile" > /etc/caddy/Caddyfile.new
caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile.new >/dev/null
install -m 0644 /etc/caddy/Caddyfile.new /etc/caddy/Caddyfile
rm -f /etc/caddy/Caddyfile.new
systemctl enable -q caddy
systemctl reload caddy || systemctl restart caddy

step "Firewall"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
ufw status | sed -n '1,8p'

step "First scan"
if sudo -u borderless bash -c "set -a; . $ENV_FILE; . $APP_DIR/deploy/pg-env.sh; psql -tAc \"SELECT 1 FROM scan_runs WHERE status='done' LIMIT 1\"" | grep -q 1; then
  echo "History already present; the next scan runs on the timer."
else
  systemctl start --no-block borderless-daily.service
  echo "Started in the background (about 4 minutes). Follow it with: journalctl -fu borderless-daily"
fi

step "Check"
bash "$APP_DIR/deploy/health-check.sh"
systemctl list-timers 'borderless-*' --no-pager
cat <<DONE

Done. Open https://$DOMAIN/health once the A record for $DOMAIN points at this server.
Owner sign-in: set ADMIN_EMAIL, MAIL_FROM and RESEND_API_KEY in $ENV_FILE
(sudoedit $ENV_FILE), then: sudo systemctl restart borderless-web
Update later with: sudo bash $APP_DIR/deploy/update.sh
DONE
