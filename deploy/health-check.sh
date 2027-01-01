#!/usr/bin/env bash
# Waits for the web server to answer /health, for setup.sh (#352). Ends with 1 if it does
# not, or if it answers with an error, as it does when PostgreSQL is down.
# A late or failed scan, backup or weekly re-check also makes /health answer 503 (for uptime monitors), but then the server and the
# database work: that is a warning here, or running setup.sh again to repair one would count as failed.
#   bash deploy/health-check.sh [address]
set -euo pipefail
url="${1:-http://127.0.0.1:3000/health}"
out=
for _ in 1 2 3 4 5; do
  out="$(curl -sS --max-time 5 "$url" 2>&1)" || { sleep "${HEALTH_PAUSE:-2}"; continue; }
  case "$out" in
    '{"status":"ok"'* | '{"status":"waiting"'*) printf '%s\n' "${out:0:400}"; exit 0 ;;
    '{"status":"failing"'*)
      printf '%s\n' "${out:0:400}"
      echo "Warning: the server works, but the last scan is late or failed, or the backup or weekly re-check is (see problems above): journalctl -u borderless-daily -u borderless-backup -u borderless-weekly" >&2
      exit 0 ;;
  esac
  sleep "${HEALTH_PAUSE:-2}"
done
echo "The web server does not answer $url as it should: journalctl -u borderless-web" >&2
[ -z "$out" ] || printf 'Last answer: %s\n' "${out:0:400}" >&2
exit 1
