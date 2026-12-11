# Desktop releases

The `release-desktop` workflow builds, signs, notarizes, attests, and publishes
the Electron app from a `vMAJOR.MINOR.PATCH` tag on `main`. Publishing the
Docker images triggers from the same tag. The app id must stay `do.alma.desktop`.
The release fails if it does not. People download `ALMA-mac.dmg`, `ALMA-Setup.exe`,
and `ALMA-linux.AppImage` from the latest GitHub Release. The Mac updater uses
`ALMA-mac.zip`. The channel is the stable `latest` feed. Mac is a universal
build, signed and notarized. Windows and Linux ship unsigned until Windows
signing secrets are set.

## Repository secrets

macOS (required):

| Secret                         | Value                                                                      |
| ------------------------------ | -------------------------------------------------------------------------- |
| `DESKTOP_MAC_CSC_LINK`         | Base64 of the `Developer ID Application` certificate exported as `.p12`    |
| `DESKTOP_MAC_CSC_KEY_PASSWORD` | Password used when exporting the `.p12`                                    |
| `APPLE_API_KEY_ID`             | App Store Connect API key ID (the `XXXXXXXXXX` in `AuthKey_XXXXXXXXXX.p8`) |
| `APPLE_API_ISSUER`             | Issuer ID shown on App Store Connect > Users and Access > Integrations     |
| `APPLE_API_KEY_P8`             | Contents of the `AuthKey_*.p8` file                                        |

The API key needs the Developer role. The workflow writes it to a mode 600 file
in the runner's temp directory for the packaging step and deletes it afterwards.

Windows signs through Azure Artifact Signing once it is configured, logging in
with GitHub OIDC instead of a stored secret. Create a Public Trust certificate
profile, then an app registration with the Artifact Signing Certificate Profile
Signer role on the signing account, and a `desktop-release` environment in the
repository settings. Give the app registration a federated credential whose
subject is exactly the one printed under "Federated token details" in the
release's Azure login step. This repository's OIDC subject includes owner and
repository IDs, so the plain `repo:<owner>/<repo>:environment:desktop-release`
form does not match.

| Secret                        | Value                                           |
| ----------------------------- | ----------------------------------------------- |
| `DESKTOP_WIN_AZURE_TENANT_ID` | Directory (tenant) ID of the app registration   |
| `DESKTOP_WIN_AZURE_CLIENT_ID` | Application (client) ID of the app registration |

| Variable                       | Value                                                                   |
| ------------------------------ | ----------------------------------------------------------------------- |
| `DESKTOP_WIN_SIGNING_ENDPOINT` | The signing account's URI, such as `https://eus.codesigning.azure.net/` |
| `DESKTOP_WIN_SIGNING_ACCOUNT`  | The signing account name                                                |
| `DESKTOP_WIN_SIGNING_PROFILE`  | The certificate profile name                                            |
| `DESKTOP_WIN_PUBLISHER`        | The certificate's common name, exactly as validated                     |

When `DESKTOP_WIN_AZURE_CLIENT_ID` is unset the Windows installer ships
unsigned, and Windows shows a SmartScreen warning on first launch. Unsigned
builds carry no publisher in their update config, so they accept the first
signed update; from then on updates must match the publisher. The release is
only published when every platform produced its installer and update feed.

Set a secret from a file without echoing it:

```sh
base64 -i devid.p12 | gh secret set DESKTOP_MAC_CSC_LINK
gh secret set APPLE_API_KEY_P8 < AuthKey_XXXXXXXXXX.p8
```

## Version

The desktop app reports the same version as the iOS and Android apps. The
committed number is `expo.version` in `apps/mobile/app.json`.
`apps/desktop/package.json` keeps that same number, and CI fails when the two
differ. `desktop-mac`, `desktop-linux`, and `release-desktop` run
`node scripts/app-version.mjs sync` before electron-builder, which
also copies `ALMA_VERSION` onto the desktop package when that variable is set.
A mobile build reads `ALMA_VERSION` the same way, so one value reaches every
installer, the update feeds, and Settings.

To ship a new version, set `ALMA_VERSION` for the Bitrise builds and set
`expo.version` to that number. Then run
`node scripts/app-version.mjs sync` and commit the desktop
`package.json` it writes.

## Cut a release

Follow `.agents/skills/release/SKILL.md`: one release PR writes the
`CHANGELOG.md` section from the pull requests merged since the last tag.
Keep `apps/desktop/package.json` on the shared app version above, the same
number the mobile app ships. Once it merges, tag the merge commit
`v<version>` and push the tag.

The workflow builds the installers. It publishes the GitHub Release only when
the repository variable `DESKTOP_PUBLISH` is `true`, or when you run the
workflow by hand and turn on **Publish the GitHub Release**. A tag by itself
does not publish. The workflow still refuses a tag that does not match the
desktop version, has no matching changelog section, is not on `main`, or is
not newer than the latest published release. The release text is that
changelog section followed by the merged pull requests.

## Update feed

The installed app checks GitHub Releases on this public repository
(`WEB-DO-Cloud/alma`, the `publish` block in `apps/desktop/package.json`).
It reads `https://api.github.com/repos/WEB-DO-Cloud/alma/releases/latest`,
then `latest-mac.yml` on macOS, `latest.yml` on Windows, or `latest-linux.yml`
on Linux, from the release marked latest. The channel is the stable `latest`
feed. No token is built into the app. The repository is public, so the app
can read a release without one. With no release published, that request is a
404 and the app reports that no desktop releases are published.

Bitrise `desktop-mac` and `desktop-linux` upload the same feed only when that
build's env `DESKTOP_PUBLISH` is `true`. The build also needs the secret
`GH_RELEASES_TOKEN`: a token that can write Contents on `WEB-DO-Cloud/alma`.
The token is used by the build and is not shipped in the app. GitHub Actions
uses the workflow's own `GITHUB_TOKEN`, which already has Contents write on
this repository, so it does not need `GH_RELEASES_TOKEN`.

A Mac release contains `latest-mac.yml`, `ALMA-mac.zip`,
`ALMA-mac.zip.blockmap`, and `ALMA-mac.dmg`. Windows contains `latest.yml`,
`ALMA-Setup.exe`, and `ALMA-Setup.exe.blockmap`. Linux contains
`latest-linux.yml`, `ALMA-linux.AppImage`, and `ALMA-linux.AppImage.sig`.
The tag is `v` plus the app version. A new tag is marked latest only when it
is newer than every stable release already published. Uploading again to the
same tag replaces those assets and leaves the latest marker where it is.

## Apple silicon server bundle

The macOS job also builds `rakazo-server-darwin-arm64-<version>.tar.xz` with
`scripts/build-server-bundle.mjs` and publishes it as an asset of the same
release. It holds the API, worker, web server and migrations with their
production dependencies, so This computer can run them without Docker. The app
does not include it; it ships only `server-bundle.json` in its resources, with
the asset's `url`, `sha256`, `size` and `version`, and downloads the bundle when
someone picks This computer. Builds without that file, such as local packaging,
have no bundle to download. The release also publishes that `server-bundle.json`
as an asset, so the previous version can fetch the next bundle as soon as it has
downloaded the update.
