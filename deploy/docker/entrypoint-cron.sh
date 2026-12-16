#!/bin/sh
# Seeds the board list once, runs migrations, then hands off to cron.
set -e
[ -f /data/job_boards.json ] || cp /app/data/job_boards.json /data/job_boards.json
[ -f /data/company_links.json ] || cp /app/data/company_links.json /data/company_links.json
cd /app/scanner && node src/cli.js migrate && node src/cli.js sync
# cron starts jobs with an empty environment; pass ours through.
export -p | grep -E ' (DATABASE_URL|SCAN_TZ|TZ|JOB_BOARDS_FILE|COMPANY_LINKS_FILE|NODE_ENV|SCANNER_USER_AGENT)=' > /etc/borderless.env
cp /app/deploy/docker/crontab /etc/crontabs/root
exec crond -f -l 2
