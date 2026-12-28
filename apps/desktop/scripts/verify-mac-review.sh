#!/bin/bash
set -euo pipefail
shopt -s nullglob
images=(apps/desktop/out/*.dmg)
test "${#images[@]}" = 1
image="${images[0]}"
hdiutil verify "$image"
mount="$(mktemp -d)"
pid=""
cleanup() {
  if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" || true; fi
  hdiutil detach "$mount"
}
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$image"
trap cleanup EXIT
app="$mount/ALMA.app"
resources="$app/Contents/Resources"
exe="$app/Contents/MacOS/ALMA"
plist="$app/Contents/Info.plist"
info() { /usr/libexec/PlistBuddy -c "Print :$1" "$plist"; }
test "$(info CFBundleIdentifier)" = do.alma.desktop
test "$(info CFBundleDisplayName)" = ALMA
test "$(info LSMinimumSystemVersion)" != ""
test "$(lipo -archs "$exe")" = "$MACH_CPU"
if [[ "${ALMA_MAC_CROSS_REVIEW:-0}" == 1 ]]; then
  test "$SIGN_MODE" = test-only
  test "$MACH_CPU" = arm64
  test "$(uname -m)" = x86_64
else
  test "$(uname -m)" = "$MACH_CPU"
fi
test ! -e "$resources/server-bundle.json"
icon="$(info CFBundleIconFile)"
test -s "$resources/${icon%.icns}.icns"
test -s "$mount/.VolumeIcon.icns"
cmp -s "$mount/.VolumeIcon.icns" "$resources/${icon%.icns}.icns"
iconutil -c iconset "$resources/${icon%.icns}.icns" -o "$RUNNER_TEMP/check.iconset"
test -s "$RUNNER_TEMP/check.iconset/icon_16x16.png"
test -s "$RUNNER_TEMP/check.iconset/icon_512x512@2x.png"
for name in speech point mac-apps; do
  lipo "$resources/$name/rakazo-$name" -verify_arch "$MACH_CPU"
done
lipo "$resources/koffi/darwin_$TARGET_CPU/koffi.node" -verify_arch "$MACH_CPU"
codesign --verify --deep --strict --verbose=2 "$app"
if [[ "$SIGN_MODE" == developer-id ]]; then
  codesign -dv --verbose=4 "$app" 2>&1 | grep '^Authority=Developer ID Application:'
  xcrun stapler validate "$app"
  xcrun stapler validate "$image"
  spctl --assess --type execute --verbose "$app"
else
  codesign -dv --verbose=4 "$app" 2>&1 | grep '^Signature=adhoc'
fi
if [[ "${ALMA_MAC_CROSS_REVIEW:-0}" != 1 ]]; then
ELECTRON_RUN_AS_NODE=1 "$exe" -e '
  const load = require("node:module").createRequire(process.resourcesPath + "/app.asar/package.json");
  const assert = require("node:assert/strict");
  assert.equal(process.arch, process.env.TARGET_CPU);
  assert.equal(load("koffi").version, "3.5.0");
  assert.equal(require(process.resourcesPath + "/koffi/darwin_" + process.arch + "/koffi.node").version, "3.5.0");
'
# New profile, no server selection, no credentials, no debugging port or sandbox overrides.
profile="$(mktemp -d)"
"$exe" --user-data-dir="$profile" >"$RUNNER_TEMP/launch.log" 2>&1 &
pid=$!
cat >"$RUNNER_TEMP/window.swift" <<'SWIFT'
import AppKit
import CoreGraphics
let pid = Int32(CommandLine.arguments[1])!
for _ in 0..<60 {
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    if let app = NSRunningApplication(processIdentifier: pid),
       app.bundleIdentifier == "do.alma.desktop", app.isFinishedLaunching,
       windows.contains(where: { ($0[kCGWindowOwnerPID as String] as? Int32) == pid && ($0[kCGWindowLayer as String] as? Int) == 0 }) {
        exit(0)
    }
    Thread.sleep(forTimeInterval: 1)
}
exit(1)
SWIFT
xcrun swift "$RUNNER_TEMP/window.swift" "$pid"
sleep 3
kill -0 "$pid"
fi
mkdir -p artifacts
suffix="$SIGN_MODE"
if [[ "${ALMA_MAC_CROSS_REVIEW:-0}" == 1 ]]; then suffix="cross-$SIGN_MODE"; fi
name="ALMA-$(info CFBundleShortVersionString)-$TARGET_CPU-$suffix.dmg"
cp "$image" "artifacts/$name"
{
  echo "$GITHUB_SHA $TARGET_CPU $SIGN_MODE"
  echo "Minimum macOS from Info.plist $(info LSMinimumSystemVersion)"
  xcrun vtool -show-build "$exe"
  codesign -dv --verbose=4 "$app" 2>&1
  if [[ "$SIGN_MODE" == developer-id ]]; then echo "App and DMG tickets validated"; else echo "Test only. Ad hoc signature. No notarization."; fi
  if [[ "${ALMA_MAC_CROSS_REVIEW:-0}" == 1 ]]; then
    echo "Cross-built on Intel: ARM64 Mach-O, resources and ad hoc signature verified. Native execution, Koffi load, and setup window NOT verified."
  else
    echo "Packaged setup window observed"
  fi
} >artifacts/verification.txt
(cd artifacts && shasum -a 256 "$name" >SHA256SUMS && shasum -a 256 -c SHA256SUMS)
