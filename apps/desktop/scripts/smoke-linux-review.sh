#!/bin/bash
# Run the actual DEB-installed executable as the ordinary hosted runner user.
# No no-sandbox flags or system-wide sandbox policy changes.
set -euo pipefail
shopt -s nullglob
packages=("$PWD"/artifacts/*.deb)
test "${#packages[@]}" = 1
package="$(dpkg-deb -f "${packages[0]}" Package)"
sudo apt-get install -y "${packages[0]}"
mapfile -t candidates < <(dpkg-query -L "$package" | while IFS= read -r path; do
  if [[ "${path##*/}" == alma && -f "$path" && -x "$path" ]]; then
    realpath "$path"
  fi
done | sort -u)
test "${#candidates[@]}" = 1
app="${candidates[0]}"
node apps/desktop/scripts/verify-desktop-review.cjs "$(dirname "$app")"
log="$RUNNER_TEMP/alma-launch-$TARGET_CPU.log"
export ALMA_REVIEW_APP="$app" ALMA_REVIEW_LOG="$log"
xvfb-run -a bash -euc '
  profile=$(mktemp -d)
  pid=""
  cleanup() {
    if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
    rm -rf "$profile"
  }
  trap cleanup EXIT
  "$ALMA_REVIEW_APP" --user-data-dir="$profile" >"$ALMA_REVIEW_LOG" 2>&1 &
  pid=$!
  for ((i=0; i<60; i++)); do
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "ALMA exited before startup" >&2
      exit 1
    fi
    if xdotool search --onlyvisible --pid "$pid" >/dev/null 2>&1; then
      echo "Installed ALMA first-run window observed"
      exit 0
    fi
    sleep 1
  done
  echo "No ALMA first-run window within 60 seconds" >&2
  exit 1
' || { status=$?; if [[ -f "$log" ]]; then cat "$log" >&2; fi; exit "$status"; }
