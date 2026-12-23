#!/bin/bash
set -euo pipefail
shopt -s nullglob
out="$PWD/apps/desktop/out"
verifier="$PWD/apps/desktop/scripts/verify-desktop-review.cjs"
test "$(node -p process.arch)" = "$TARGET_CPU"
unpacked=("$out"/linux*-unpacked)
test "${#unpacked[@]}" = 1
node "$verifier" "${unpacked[0]}"
deb=("$out"/*.deb); rpm=("$out"/*.rpm); image=("$out"/*.AppImage)
test "${#deb[@]}" = 1 && test "${#rpm[@]}" = 1 && test "${#image[@]}" = 1
if [[ "$TARGET_CPU" == arm64 ]]; then debarch=arm64; rpmarch=aarch64
else debarch=amd64; rpmarch=x86_64; fi
test "$(dpkg-deb -f "${deb[0]}" Architecture)" = "$debarch"
test "$(rpm -qp --qf "%{ARCH}" "${rpm[0]}")" = "$rpmarch"
root="$(mktemp -d)"
trap 'rm -rf "$root"' EXIT
verify_extracted() {
  local dir="$1"
  local -a matches
  mapfile -t matches < <(find "$dir" -type f -name alma -print)
  test "${#matches[@]}" = 1
  cmp "${unpacked[0]}/alma" "${matches[0]}"
  node "$verifier" "$(dirname "${matches[0]}")"
}
mkdir "$root/deb" "$root/rpm" "$root/image"
dpkg-deb -x "${deb[0]}" "$root/deb"
verify_extracted "$root/deb"
rm -rf "$root/deb"
(cd "$root/rpm" && rpm2cpio "${rpm[0]}" | cpio -id --quiet --no-absolute-filenames)
verify_extracted "$root/rpm"
rm -rf "$root/rpm"
(cd "$root/image" && "${image[0]}" --appimage-extract >/dev/null)
verify_extracted "$root/image/squashfs-root"
mkdir -p artifacts
version="$(node -p 'require("./apps/desktop/package.json").version')"
cp "${deb[0]}" "artifacts/ALMA-$version-$TARGET_CPU-test-only.deb"
cp "${rpm[0]}" "artifacts/ALMA-$version-$TARGET_CPU-test-only.rpm"
cp "${image[0]}" "artifacts/ALMA-$version-$TARGET_CPU-test-only.AppImage"
printf '%s %s test-only\nDEB/RPM/AppImage metadata, extracted executable and Koffi verified.\nNot production signed; no publication.\n' "$GITHUB_SHA" "$TARGET_CPU" > artifacts/verification.txt
(cd artifacts && sha256sum ALMA-* >SHA256SUMS && sha256sum -c SHA256SUMS)
