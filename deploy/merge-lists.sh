# Sourced by update.sh and setup.sh (#496), after the code changed. Needs APP_DIR and DATA_DIR.
# The server keeps its own lists, rewritten by the weekly re-check: what changed in the repository goes into
# them, as in deploy/docker/autodeploy.sh (#364). Scans hold the lock on the folder (the systemd units), so
# none reads or rewrites a list meanwhile.
merge_lists() { # $1 the commit the code was on, $2 a folder that gets each list as it was: <list>.before
  local f n
  for f in job_boards company_links; do
    [ -f "$DATA_DIR/$f.json" ] && git -C "$APP_DIR" cat-file -e "$1:data/$f.json" 2>/dev/null || continue
    ! git -C "$APP_DIR" diff --quiet "$1" HEAD -- "data/$f.json" || continue
    git -C "$APP_DIR" show "$1:data/$f.json" > "$2/base.json" || return 1
    flock -n "$DATA_DIR" true || echo "A scan is running: waiting until it ends, at most an hour."
    n="$(flock -w 3600 "$DATA_DIR" bash -c 'cp -p "$1" "$2" && node "$3" "$4" "$5" "$1"' bash \
      "$DATA_DIR/$f.json" "$2/$f.before" "$APP_DIR/scripts/merge-list.ts" "$2/base.json" "$APP_DIR/data/$f.json")" || return 1
    echo "$f: $n companies updated in the server's list"
  done
}
