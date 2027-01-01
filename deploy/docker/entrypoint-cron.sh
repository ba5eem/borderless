#!/bin/sh
# Hands off to cron, once the `migrate` service has prepared the tables.
set -e
# cron starts jobs with an empty environment; pass ours through. The file holds the database
# password: only the user the jobs run as may read it, from the moment it exists.
umask 077
rm -f /etc/borderless.env
export -p | grep -E ' (DATABASE_URL|PGPASSWORD|SCAN_TZ|TZ|JOB_BOARDS_FILE|COMPANY_LINKS_FILE|NODE_ENV|SCANNER_USER_AGENT|KEEP_RAW_DAYS|KEEP_PAGE_TEXT_DAYS)=' > /etc/borderless.env
chown node /etc/borderless.env
rm -f /etc/crontabs/root
cp /app/deploy/docker/crontab /etc/crontabs/node
# autodeploy.sh waits for a line that starts with "Synced " in this log before it calls a deploy good.
# Compose starts this container only after `migrate` ended well, and the sync is its last step.
echo "Synced by the migrate service; the scheduler starts"
exec crond -f -l 2
