# ALMA native continuity

Keep cutover disabled. The old source at WEB-DO-Cloud/alma bc7deb774b4d3aed4f963614193973750fe5be75 and this checkout share the ALMA name, alma slug, do.alma.app store identifiers, do.alma.desktop desktop ID and damiencals-team Expo owner. Neither source proves which credentials or remote counters are active. Do not initialize a project, generate signing keys, publish or change feeds to discover them.

## Mobile

Use the existing project UUID only. Reconcile the historical EXPO_PUBLIC_EAS_PROJECT_ID with ALMA_EXPO_PROJECT_ID in Actions and RAKAZO_EXPO_PROJECT_ID in the actual EAS build environment. Verify that ALMA_EXPO_OWNER and RAKAZO_EXPO_OWNER identify damiencals-team, including the project used by push and OTA. Keep signing on the existing EAS project. Verify the Play upload and app-signing fingerprints separately, and check the App Store team, profiles, communication entitlement, group.do.alma.app and extensions .widgets, .expo-sharing-extension and .notifications. The .watchkitapp and .watchkitapp.complications targets need explicit profile and app-group review before iOS cutover. Do not assume they already exist.

The old source used 1.0.28 with Android 15 and iOS 67. This source uses 1.0.33 with local values 10 and 1. Never upload a local test build. EAS production uses remote counters and auto-increment. Before each release, pause concurrent writers and verify both EAS counters and the highest uploaded numbers across Play tracks or App Store Connect including TestFlight. Reconcile a lagging EAS counter before building. Review the marketing version separately.

The native workflows require ALMA_MOBILE_RELEASE_ENABLED and ALMA_NATIVE_CUTOVER_VERIFIED. Leave both off until independently authorized. For each platform ALMA_ANDROID_COUNTER_REVIEW or ALMA_IOS_COUNTER_REVIEW must hold reviewed JSON with these fields.

- platform is android or ios, project is the existing UUID, commit is the full checked-out SHA.
- checkedAt is UTC ISO time within six hours, storeMax and easMax are positive integers from the live services. signingVerified must be true. iOS also requires watchVerified.
- For an iOS review retry only, uploadedBuildId identifies the existing uploaded build at storeMax. No new upload is allowed on this path.

The workflow trusts this manual review, then checks EAS build JSON against the reviewed identity and counter before publishing. It cannot query store truth independently. Keep it off if evidence is unavailable or EAS omits required fields. OTA is independent.

Run Expo prebuild from apps/mobile with the approved EXPO_PUBLIC_API_URL and pnpm exec expo prebuild --platform android --no-install. The finalized plugin changes the Java namespace to app.alma without changing the Play ID, authorities or link schemes. Inspect generated Gradle, Kotlin, autolinking and manifest output after Expo upgrades. Only alma links are registered. The server and clients must change together. Local release variants use Android Debug signing and cannot update a store install.

## Desktop

The candidate keeps the existing WEB-DO-Cloud/alma GitHub feed. Publishing stays locked. Keep ALMA_ENABLE_UPDATES unset and ALMA_DESKTOP_RELEASE_ENABLED off. The old DESKTOP_PUBLISH switch does not authorize the new feed. Before any migration verify signature continuity on installed clients, version ordering, latest metadata and rollback. Compare the actual keys behind DESKTOP_LINUX_UPDATE_SIGNING_KEY, DESKTOP_MAC_CSC_LINK, DESKTOP_MAC_CSC_KEY_PASSWORD, DESKTOP_MAC_PROVISIONING_PROFILE and Apple API notarization settings. Check DESKTOP_WIN_PUBLISHER and the DESKTOP_WIN_SIGNING account, endpoint and profile with the existing Azure identity. Matching variable names alone prove nothing.

On Linux x64 run the desktop build then pnpm exec electron-builder --linux --x64 --dir --publish never from apps/desktop. The package hook copies the pinned Koffi binary and checks the packaged module and standalone resource using Electron on a native Linux x64 host. Launch out/linux-unpacked/alma from a graphical session supporting Unix sockets. Keep the sandbox and single-instance lock enabled.
