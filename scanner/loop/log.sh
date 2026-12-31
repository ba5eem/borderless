#!/usr/bin/env bash
# The run log lives on the branch loop-log. Run from the repository's root.
#   log.sh read <dir>                          checks the log out into <dir>
#   log.sh write <what> [arguments of keep.js]  changes it and pushes, again if someone else was first
# A log that exists but cannot be read stops everything: the monthly budget is counted from it.
set -euo pipefail

read_log() {
  rm -rf "${1:?}"; mkdir -p "$1"; git worktree prune
  local code=0
  git ls-remote --exit-code --heads origin loop-log >/dev/null || code=$?
  if [ "$code" = 2 ]; then echo "No log yet: starting one."; return 0; fi
  [ "$code" = 0 ] || { echo "The log cannot be read." >&2; exit 1; }
  git fetch -q origin loop-log
  git archive FETCH_HEAD | tar -x -C "$1"
}

if [ "$1" = read ]; then read_log "$2"; exit 0; fi
shift; what=$1; shift
dir=$(mktemp -d)/log
for try in 1 2 3 4 5; do
  read_log "$dir"
  parent=(); if [ -f "$dir/runs.jsonl" ]; then parent=(-p "$(git rev-parse FETCH_HEAD)"); fi
  node scanner/loop/keep.js "$what" "$dir" "$@"
  export GIT_INDEX_FILE="$dir.index"; rm -f "$GIT_INDEX_FILE"
  git --git-dir="$(git rev-parse --absolute-git-dir)" --work-tree="$dir" -C "$dir" add -f runs.jsonl README.md
  commit=$(git commit-tree "$(git write-tree)" "${parent[@]}" -m "Loop log: $what")
  unset GIT_INDEX_FILE
  if git push -q origin "$commit:refs/heads/loop-log"; then echo "Log written."; exit 0; fi
  sleep $((try * 3))
done
echo "The log could not be written." >&2; exit 1
