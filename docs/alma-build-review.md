# ALMA GitHub-only build review

These workflows on `WEB-DO-Cloud/alma` main generate review artifacts only. Production publishing, deployments, store submissions and OTA jobs retain their separate cutover holds. Use signed distribution only after validating production identity, signing, and version counters.

| Workflow | Output | Validation |
| --- | --- | --- |
| ALMA macOS review artifacts | Native separate Intel/Apple Silicon DMGs | Mounted package, architecture and Koffi, actual setup window, checksum. Test-only uses ad hoc signing. |
| ALMA Apple Silicon cross-build review | ARM64 DMG built on Intel | ARM Mach-O/resources, ad hoc signature, checksum. **Cannot verify native execution on Intel.** Retest natively when Apple Silicon runner capacity returns. |
| ALMA Windows and Linux review artifacts | Native Windows x64/ARM64 NSIS; Linux x64/ARM64 DEB/RPM/AppImage | Windows silent installation; Linux extracts each distinct package. Native binaries, Koffi, feed and hashes checked. First-run GUI checks run from the installed DEB/NSIS after artifact upload (RPM/AppImage extraction only); inspect job result separately. Linux startup failures preserve launch diagnostics without weakening the sandbox. All unsigned test packages. |
| ALMA Linux portable and RPM GUI review | Reuses checksum-verified Linux artifacts from an exact successful review run | Launches actual AppImage on native Ubuntu; installs RPM in pinned Fedora container then runs as non-root. No disabled sandbox or publication. A container result is not a Fedora host desktop test. |
| ALMA Android review artifacts | Test-signed APK and AAB, arm64-v8a/x86_64 | ALMA app ID, debug signature, libraries, embedded server and checksums. Separate test certificate, cannot update store-signed ALMA. |
| mobile-ios-simulator | Unsigned iOS simulator app ZIP | Bundle ID, permission descriptions, localized resources, checksum. Not for physical devices. |
| ALMA EAS signed build only | Existing EAS project device IPA or Android AAB/APK | Requires independently verified existing app/signing/counters; artifacts remain in authorized EAS project. No store or OTA submission. |
| ALMA Exact alpha web review | Separate experimental Exact web bundle | Pinned upstream Exact revision; official `setup --platform web` avoids native Hermes installation. Offline contract tests, build only. Not equivalent to stable Electron/Expo clients or a replacement for their identities. |

The Mac and desktop test app IDs remain `do.alma.desktop`; standard mobile retains `do.alma.app` for Android and iOS, internal Android namespace `app.alma`, and iOS application group/extension identities. Exact alpha retains its separate `do.alma.exact.alpha` identity and is not promoted automatically. Clients use `https://app.alma.com.do`. The current backend must be set up separately and no raw production credentials are tested in these jobs.

For signed EAS builds, configure protected `alma-mobile-build-review` environment, reviewed existing `EXPO_TOKEN`, `ALMA_EXPO_PROJECT_ID`, `ALMA_EXPO_OWNER`, platform-specific counter review variables and the existing signing verification. Only the operator can explicitly set `ALMA_MOBILE_REVIEW_APPROVED` / `ALMA_NATIVE_CUTOVER_VERIFIED` after verification. Build counters advance on EAS; never create a new EAS project or overwrite signing. See [native identity](native-identity.md).

Download artifacts from the exact workflow run; verify `SHA256SUMS` and `verification.txt`. A successful package upload is not full end-to-end authentication/chat validation. Do not bypass OS signature warnings to test unsigned packages on ordinary end-user devices; use a controlled test environment. GitHub artifacts expire after seven days. Never publish these test packages to stable feeds or stores.
