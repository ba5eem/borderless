#!/bin/sh
# Seeds the board lists once, hands the volumes to `node`, then brings the tables up to date.
set -e
[ -f /data/job_boards.json ] || cp /app/data/job_boards.json /data/job_boards.json
[ -f /data/company_links.json ] || cp /app/data/company_links.json /data/company_links.json
chown -R node:node /data /backups
cd /app/scanner
exec su node -s /bin/sh -c 'node src/cli.js migrate && node src/cli.js sync'
