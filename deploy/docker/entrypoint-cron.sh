#!/bin/sh
# Hands off to cron, once the `migrate` service has prepared the tables.
set -e
# cron starts jobs with an empty environment; pass ours through. The file holds the database
# password: only the user the jobs run as may read it, from the moment it exists.
umask 077
rm -f /etc/borderless.env
export -p | grep -E ' (DATABASE_URL|SCAN_TZ|TZ|JOB_BOARDS_FILE|COMPANY_LINKS_FILE|NODE_ENV|SCANNER_USER_AGENT)=' > /etc/borderless.env
chown node /etc/borderless.env
rm -f /etc/crontabs/root
cp /app/deploy/docker/crontab /etc/crontabs/node
exec crond -f -l 2
