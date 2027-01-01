#!/usr/bin/env bash
# Deploys main by itself: run every 2 minutes by cron on the server (deploy/docker/AUTODEPLOY.md).
# It deploys a new commit once its tests passed on GitHub and no scan is running, and goes back to
# the version before if the site does not come up. It touches nothing but the `borderless` project.
# The app runs twice behind a gateway, and one is replaced at a time, so visitors notice nothing (#325).
#   autodeploy.sh           one check, and a deploy if there is something new
#   autodeploy.sh status    what is live, what is waiting, the end of the log
#   autodeploy.sh pause | resume
#   autodeploy.sh test-email
set -euo pipefail
export PATH="${AUTODEPLOY_TEST_PATH:+$AUTODEPLOY_TEST_PATH:}/usr/local/bin:/usr/bin:/bin"

SLUG=ba5eem/borderless
REPO_URL="${REPO_URL:-https://github.com/$SLUG.git}"
LIVE="${LIVE:-$HOME/borderless-live}"                 # its own checkout: work elsewhere is never deployed
ENV_FILE="${ENV_FILE:-$HOME/borderless/deploy/docker/.env}"
STATE="${STATE:-$HOME/.local/state/borderless-deploy}"
LOCAL="${LOCAL:-http://127.0.0.1:3100}"
TRIES=${TRIES:-40} PAUSE=${PAUSE:-3} SETTLE=${SETTLE:-3}
WEB=borderless-web-1 CRON=borderless-cron-1 IMAGE=borderless-app
LISTS='job_boards company_links'
# A change to these alone changes nothing on the server.
NOT_SHIPPED='^(ios|design|docs|mcp|\.github|scanner/(test|browser|loop|verify|evals))/|^(deploy/docker/autodeploy\.sh|scripts/quality\.ts)$|\.md$'

log() { echo "$(date -u '+%F %T') $*" >> "$STATE/log"; }
clear_note() { rm -f "${STATE:?}/$1"; }
# Says the same thing once, not every two minutes.
waiting() { [ "$(cat "$STATE/waiting" 2>/dev/null)" = "$*" ] || log "waiting: $*"; echo "$*" > "$STATE/waiting"; exit 0; }
setting() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1 | sed -E "s/^(['\"])(.*)\1\$/\2/"; }
# An email to the owner, through the Resend account that sends the sign-in codes. The key goes in on
# standard input, so that it is not in the list of processes. A failure to send is only logged.
email() { # $1 subject, $2 text
  local key to from body
  key=$(setting RESEND_API_KEY) to=$(setting ADMIN_EMAIL) from=$(setting MAIL_FROM)
  [ -n "$key" ] && [ -n "$to" ] && [ -n "$from" ] || { log 'no email sent: RESEND_API_KEY, ADMIN_EMAIL or MAIL_FROM is not set'; return 1; }
  body=$(jq -n --arg from "$from" --arg to "$to" --arg subject "$1" --arg text "$2" '{from: $from, to: [$to], subject: $subject, text: $text}')
  if curl -sf -m 20 --retry 3 -o /dev/null -H @- -H 'content-type: application/json' -d "$body" https://api.resend.com/emails <<< "authorization: Bearer $key"; then log "email sent: $1"
  else log "the email could not be sent: $1"; return 1; fi
}
# Once per commit and reason, whatever happens every two minutes.
tell() { # $1 commit, $2 reason, $3 subject, $4 text
  [ "$(cat "$STATE/told" 2>/dev/null)" != "$1 $2" ] || return 0
  echo "$1 $2" > "$STATE/told"
  email "$3" "$4

Commit: https://github.com/$SLUG/commit/$1
On the server: ~/bin/borderless-autodeploy status" || true
}
# The container that runs the app: behind the gateway, or `web` itself in versions before 1.8.0.
app() { if docker inspect borderless-app-a-1 > /dev/null 2>&1; then echo borderless-app-a-1; else echo "$WEB"; fi; }
dc() { (cd "$LIVE/deploy/docker" && docker compose -p borderless "$@"); }
g() { git -C "$LIVE" "$@"; }

tests_passed() { # returns only if they did
  local answer code=0
  answer=$(curl -sf -m 20 "https://api.github.com/repos/$SLUG/actions/runs?head_sha=$1&event=push&per_page=50") || code=$?
  # 22: an error answer. Asked without a key, GitHub allows 60 questions an hour from one address; this is at most 30.
  [ "$code" != 22 ] || waiting "GitHub refuses to say how the tests of ${1:0:7} went, perhaps because this address asked too often; it is asked again every 2 minutes"
  [ "$code" = 0 ] || waiting "GitHub does not answer about ${1:0:7}"
  answer=$(jq -r '[.workflow_runs[] | select(.path == ".github/workflows/test.yml")] | sort_by(.run_number) | last | if . == null then "not started" elif .status != "completed" then "running" else .conclusion end' <<< "$answer") || waiting "GitHub's answer about ${1:0:7} makes no sense"
  case "$answer" in failure | timed_out | startup_failure)
    tell "$1" tests "Borderless: ${1:0:7} is not deployed, its tests failed" "The tests of ${1:0:7} on main ended with: $answer. The version before is still live. It is deployed if you run them again and they pass, or with the next merge." ;;
  esac
  [ "$answer" = success ] || waiting "tests of ${1:0:7}: $answer"
}

# The image to go back to. Building moves the tag `latest`, and Docker may then drop the image it was
# on, running or not: so it is tagged before the build. If it is gone, it is built again.
keep_image() { # $1 the commit that is live
  [ "$(cat "$STATE/previous" 2>/dev/null)" != "$1" ] || return 0
  if [ "$(docker image inspect -f '{{.Id}}' "$IMAGE:latest" 2>/dev/null)" != "$(docker inspect -f '{{.Image}}' "$(app)")" ]; then
    g checkout -q --detach "$1"
    dc build > "$STATE/build.log" 2>&1 || waiting "the image of ${1:0:7}, to go back to, does not build"
  fi
  docker tag "$IMAGE:latest" "$IMAGE:previous"
  echo "$1" > "$STATE/previous"
}

scan_running() { docker exec "$CRON" ps | grep -q 'src/cli\.js'; }
# A restart would cut off a scan, or miss the one that is about to start: hourly at :05, and the weekly
# re-check on Sundays at 01:15 (crontab; Manila is whole hours from UTC).
no_scan() { # $1 the commit
  ! scan_running || waiting "a scan is running, ${1:0:7} is built"
  case $(TZ=Asia/Manila date '+%u %H%M') in *0[1-5] | '7 011'[1-5]) waiting "a scan is about to start, ${1:0:7} is built" ;; esac
}

# A copy of the database before its tables change. It gets a name of its own, so that it never replaces the
# night's backup or an earlier copy, and belongs to `node`, as they do (#351).
dump=''
back_up() { # $1 the commit that is about to go live
  local ok=1
  docker exec -u node "$CRON" sh -c '. /etc/borderless.env; BACKUP_DIR=/backups bash /app/deploy/backup.sh "$1"' sh "before-${1:0:7}-$(date -u +%H%M)" > "$STATE/backup.log" 2>&1 || ok=''
  cat "$STATE/backup.log" >> "$STATE/build.log"
  dump=$(sed -n 's/^Backed up to \([^ ]*\).*/\1/p' "$STATE/backup.log") # as the live version named it
  [ -n "$ok" ] && [ -n "$dump" ]
}

# The server keeps its own board lists, rewritten by the weekly re-check. Only the companies that
# changed in the repository go in, and those taken out of it go; the server's word stands for the rest.
# deploy/update.sh does the same with scripts/merge-list.ts; a test holds the two to the same answer (#364).
# (Called from an `if`, where set -e does not work: every step says what happens when it fails.)
merge_lists() {
  local f
  for f in $LISTS; do
    g diff --quiet "$1" "$2" -- "data/$f.json" && continue
    g show "$1:data/$f.json" > "$STATE/base.json" || return 1
    g show "$2:data/$f.json" > "$STATE/new.json" || return 1
    docker exec "$CRON" cat "/data/$f.json" > "$STATE/$f.before.json" || return 1
    python3 -I - "$STATE" "$f" > "$STATE/changed" <<'PY' || return 1
import json, sys
d, f = sys.argv[1:]
base, new, srv = (json.load(open(f'{d}/{x}.json')) for x in ('base', 'new', f'{f}.before'))
changed = [k for k, v in new['companies'].items() if v != base['companies'].get(k)]
gone = [k for k in base['companies'] if k not in new['companies'] and k in srv['companies']]
for k in changed: srv['companies'][k] = new['companies'][k]
for k in gone: del srv['companies'][k]
json.dump(srv, open(f'{d}/{f}.merged.json', 'w'), indent=2, ensure_ascii=False)
print(len(changed) + len(gone))
PY
    touch "$STATE/$f.touched"
    put_list "$f" "$STATE/$f.merged.json" || return 1
    log "$f: $(cat "$STATE/changed") companies updated in the server's list"
  done
}
# Written next to the file and then moved over it, so that nobody reads half a list and a cut-off copy never
# becomes the list (#351). As `node`, whose files these are; rm, because older versions left a .new of root's.
put_list() { docker exec -i -u node "$CRON" sh -c "rm -f /data/$1.json.new && cat > /data/$1.json.new && [ \$(wc -c < /data/$1.json.new) = $(wc -c < "$2") ] && mv -f /data/$1.json.new /data/$1.json" < "$2"; }

version_of() { grep -oE "VERSION = '[^']+'" | cut -d"'" -f2; }
site_up() { # the checked-out version, its page and its data, within TRIES × PAUSE seconds
  local want i
  want=$(version_of < "$LIVE/web/version.js")
  for ((i = 0; i < TRIES; i++)); do
    if [ "$(curl -sf -m 10 "$LOCAL/version.js" | version_of)" = "$want" ] \
      && curl -sf -m 10 -o /dev/null "$LOCAL/" && curl -sf -m 60 -o /dev/null "$LOCAL/api/pulse" \
      && docker logs "$CRON" 2>&1 | grep '^Synced ' > /dev/null; then return 0; fi
    sleep "$PAUSE"
  done
  return 1
}

twice() { dc config --services | grep -x app-b > /dev/null; } # does this version run behind the gateway?
healthy() { # $1 the service: until it answers /ready, within TRIES × PAUSE seconds
  local i
  for ((i = 0; i < TRIES; i++)); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' "borderless-$1-1" 2>/dev/null)" != healthy ] || return 0
    sleep "$PAUSE"
  done
  echo "$1 did not get ready"; return 1
}
# Starts the built image without a gap: the spare instance first, and the one that answers visitors only
# once the spare is ready. If the new version does not come up, it ends there and the old one goes on
# answering. (A plain `up` stops both before it starts one. Called from an `if`, like merge_lists.)
roll() {
  if twice; then
    dc up -d --no-build app-b || return 1 # and the tables before it, by `migrate`
    healthy app-b || return 1
    sleep "$SETTLE" # the gateway asks every second who is ready
    dc up -d --no-build --no-deps app-a || return 1
    healthy app-a || return 1
    sleep "$SETTLE"
    # By itself: together with the others it would wait, stopped, until cron has stopped too. Nothing
    # happens here unless the gateway's image or ports changed.
    dc up -d --no-build --no-deps web || return 1
  fi
  dc up -d --no-build --remove-orphans || return 1
  # New settings of the gateway, if there are any: taken over without closing a connection.
  ! twice || docker exec "$WEB" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
}

# The database is not put back: that would lose what was written since the copy, and the old version can use
# the new tables (docs/RELEASE.md, Migrations; a test checks each new migration).
go_back() { # $1 the commit that was live
  local f
  for f in $LISTS; do [ ! -f "$STATE/$f.touched" ] || put_list "$f" "$STATE/$f.before.json" || log "could not put the old $f list back"; done
  docker tag "$IMAGE:previous" "$IMAGE:latest" && g checkout -q --detach "$1" && roll >> "$STATE/build.log" 2>&1
}

failed() { # $1 commit, $2 what happened
  echo "$1" > "$STATE/failed"; clear_note waiting
  log "FAILED ${1:0:7}: $2. It is not tried again; the next merge is. Details: $STATE/build.log"
  tell "$1" failed "Borderless: deploying ${1:0:7} failed" "What happened: $2.

It is not tried again; the next merge is. The details are in $STATE/build.log."
  handled=1; exit 1
}

deploy() {
  local n f
  [ ! -f "$STATE/paused" ] || exit 0
  [ -d "$LIVE/.git" ] || git clone -q "$REPO_URL" "$LIVE"
  [ -e "$LIVE/deploy/docker/.env" ] || ln -s "$ENV_FILE" "$LIVE/deploy/docker/.env"
  g fetch -q origin main || waiting 'GitHub does not answer'
  old=$(cat "$STATE/deployed") new=$(g rev-parse origin/main)
  [ "$new" != "$old" ] || { clear_note waiting; exit 0; }
  [ "$new" != "$(cat "$STATE/failed" 2>/dev/null)" ] || exit 0
  # Any other error stops the script: say so too. The next run tries again.
  handled=''
  trap '[ $? = 0 ] || [ -n "$handled" ] || { log "stopped by an error at ${new:0:7}, see cron.log"; tell "$new" error "Borderless: deploying ${new:0:7} hit an error" "The deploy script stopped by an error. It tries again every 2 minutes. The details are in $STATE/cron.log."; }' EXIT
  g merge-base --is-ancestor "$old" "$new" || failed "$new" "main was rewritten and no longer contains ${old:0:7}, which is live"

  if [ -z "$(g diff --name-only "$old" "$new" | grep -vE "$NOT_SHIPPED")" ]; then
    g checkout -q --detach "$new"; echo "$new" > "$STATE/deployed"; clear_note waiting
    log "nothing to deploy in ${new:0:7}: only tests, docs or the iOS app changed"; exit 0
  fi
  tests_passed "$new"
  # Images and the database are in Docker's folder, which can be on another disk than the home folder (#382).
  [ "$(df --output=avail -B1G "$HOME" "$(docker info -f '{{.DockerRootDir}}' 2>/dev/null || echo /)" 2>/dev/null | grep -oE '^ *[0-9]+$' | sort -n | head -1)" -ge 5 ] || waiting 'less than 5 GB of disk is free'

  keep_image "$old"
  g checkout -q --detach "$new"
  # A build can fail because npm or Docker Hub is away: three tries.
  if ! dc build > "$STATE/build.log" 2>&1; then
    n=1; [ "$(cut -d' ' -f1 "$STATE/tries" 2>/dev/null)" != "$new" ] || n=$(($(cut -d' ' -f2 "$STATE/tries") + 1))
    echo "$new $n" > "$STATE/tries"
    [ "$n" -lt 3 ] || failed "$new" 'the image does not build'
    waiting "the build of ${new:0:7} failed, try $n of 3"
  fi
  # The gateway's own image, fetched before anything is replaced.
  ! twice || dc pull -q --policy missing web >> "$STATE/build.log" 2>&1 || waiting "the gateway's image could not be fetched"
  no_scan "$new"

  if ! g diff --quiet "$old" "$new" -- scanner/db; then
    back_up "$new" || failed "$new" 'the backup before a database change did not work, so nothing was changed'
    log "database backed up to $dump"
    no_scan "$new" # the backup can take minutes
  fi
  for f in $LISTS; do clear_note "$f.touched"; done
  if merge_lists "$old" "$new" && roll >> "$STATE/build.log" 2>&1 && site_up; then
    echo "$new" > "$STATE/deployed"; clear_note waiting; clear_note failed
    log "deployed ${new:0:7}, v$(version_of < "$LIVE/web/version.js")"
    exit 0
  fi
  for f in "$WEB" borderless-app-a-1 borderless-app-b-1; do docker logs --tail 40 "$f" >> "$STATE/build.log" 2>&1 || true; done
  docker logs --tail 40 "$CRON" >> "$STATE/build.log" 2>&1 || true
  [ -z "$dump" ] || dump=". The database was not put back: the old version can use the new tables. The copy from before is $dump in $CRON (deploy/README.md says how to restore)"
  if go_back "$old" && site_up; then failed "$new" "the site did not come up, so ${old:0:7} is live again$dump"; fi
  failed "$new" "the site did not come up, and neither did ${old:0:7}. IT NEEDS A LOOK$dump"
}

main() {
  mkdir -p "$STATE"; chmod 700 "$STATE"
  case "${1:-}" in
    status)
      echo "live:    $(cut -c1-7 "$STATE/deployed") v$(curl -sf -m 10 "$LOCAL/version.js" | version_of)"
      [ ! -f "$STATE/paused" ] || echo 'paused:  yes'
      [ ! -f "$STATE/waiting" ] || echo "waiting: $(cat "$STATE/waiting")"
      [ ! -f "$STATE/failed" ] || echo "failed:  $(cut -c1-7 "$STATE/failed")"
      tail -n 15 "$STATE/log" ;;
    pause) touch "$STATE/paused"; log paused ;;
    resume) clear_note paused; log resumed ;;
    test-email) email 'Borderless: test of the deploy emails' 'This is what an email about a failed automatic deploy looks like. Nothing is wrong.' && echo sent ;;
    '')
      exec 9> "$STATE/lock"
      flock -n 9 || exit 0
      [ -s "$STATE/deployed" ] || { echo "write the commit that is live to $STATE/deployed first" >&2; exit 1; }
      deploy ;;
    *) echo "usage: $0 [status|pause|resume|test-email]" >&2; exit 2 ;;
  esac
}
main "$@"
