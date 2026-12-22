# ALMA fork identity

This is a source build of ALMA. It derives from [Rakazo](https://github.com/elie222/rakazo) at a5dc969b830e3d12cd52984c033cea19dd295067. Retain LICENSE and NOTICE. The upstream changelog describes the upstream project. Product references in current instructions refer to this fork. Historical screenshots and third-party examples are illustrative.

## Local evaluation

Use the local development section in README.md. Desktop opens setup. Choose an existing instance and enter its URL or provision a local instance using verified images. The web client uses the serving origin. Set EXPO_PUBLIC_API_URL for mobile devices. The CLI is built from source and uses the alma binary and a separate configuration directory. Do not install the upstream npm package expecting this fork. Addresses ending in .invalid are deliberate placeholders. Configure and test deployment-specific URLs, email, legal pages, partner links and catalog sources before distributing builds. Do not rely on hosted signup, support, paid plans or store listings being available.

## Fresh app identities

Desktop uses do.alma.desktop and mobile uses do.alma.app, including its own app groups and extension identifiers. Deep links use alma://. Exact uses do.alma.exact.alpha separately. These are fresh identities. There is no in-place migration of old installations, keystores, push registrations, OAuth callbacks or local sessions. Export important data first. Do not connect two builds to the same Docker project or reuse a database without a backup. Internal workspace package names, IPC and wire fields, service identifiers, native module filenames, migration SQL and persisted keys remain compatible where needed.

## Operator gates

- Configure the ALMA release repository and verify image availability, platform credentials, OAuth redirect allowlists, desktop signing, updater verification keys and store registrations. Desktop checks for updates only with ALMA_ENABLE_UPDATES=1. Desktop monitoring additionally requires ALMA_ENABLE_MONITORING=1 and release configuration. Set EXPO_PUBLIC_ALMA_STORE_UPDATES=1 only after verifying the ALMA listing.
- GitHub Actions uses ALMA_DESKTOP_RELEASE_ENABLED, ALMA_EXACT_ENABLED and ALMA_MOBILE_RELEASE_ENABLED for their respective workflows. Keep ALMA_STORES_VERIFIED off until both store identities have been verified and ALMA_WINGET_ID configured. Keep ALMA_CLI_PUBLISH_ENABLED off until registry ownership and trusted publishing have been checked.
- For EAS configure ALMA_EXPO_OWNER and ALMA_EXPO_PROJECT_ID and mirror those values as RAKAZO_EXPO_OWNER and RAKAZO_EXPO_PROJECT_ID in the corresponding EAS environment. Verify resolved Expo configuration, app extensions, entitlements, Apple/Google credentials and the production update URL. ALMA_OTA_ENABLED is independent of native release approval. The existing production deployment is separately gated by PRODUCTION_DEPLOY_ENABLED.
- No release, public endpoint or external account is provisioned by applying these source changes. Recheck signed native builds, device behavior, legal and marketing content before launch.
