#!/bin/bash
# Keep the distribution's process sandbox intact and look for a visible window
# owned by the app or a child process (AppImage can fork before starting Electron).
set -euo pipefail
app="$1"
test -x "$app"
export ALMA_REVIEW_APP="$app"
export ALMA_REVIEW_LOG="${2:?Log path required}"
xvfb-run -a bash -euc '
  profile=$(mktemp -d)
  pid=""
  cleanup() {
    if [[ -n "$pid" ]]; then kill -- "-$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
    rm -rf "$profile"
  }
  trap cleanup EXIT
  setsid "$ALMA_REVIEW_APP" --user-data-dir="$profile" >"$ALMA_REVIEW_LOG" 2>&1 &
  pid=$!
  owns_window() {
    local owner session
    owner=$(xdotool getwindowpid "$1" 2>/dev/null) || return 1
    session=$(ps -o sid= -p "$owner" | tr -d " ") || return 1
    [[ "$session" == "$pid" ]]
  }
  for ((i=0; i<60; i++)); do
    if ! kill -0 "$pid" 2>/dev/null; then echo "ALMA exited before startup" >&2; exit 1; fi
    while IFS= read -r window; do
      if owns_window "$window"; then
        printf "ALMA visible first-run window: %s\n" "$(xdotool getwindowname "$window")"
        exit 0
      fi
    done < <(xdotool search --onlyvisible --name "." 2>/dev/null || true)
    sleep 1
  done
  echo "No visible first-run window within 60 seconds" >&2
  exit 1
' || { status=$?; if [[ -f "$ALMA_REVIEW_LOG" ]]; then cat "$ALMA_REVIEW_LOG" >&2; fi; exit "$status"; }
