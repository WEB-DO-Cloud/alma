# ALMA launcher assets

The approved ALMA wordmark is packaged in icon.icns on macOS, icon.ico on Windows and icon.png on Linux. icon-macos.png includes Dock margins for development. The default app-icon exports match this set. Keep tray glyphs and alternate artwork separate. The shared upstream Icon Composer source remains for avatar fixtures and is not the launcher source.

Rebuild icon.icns from icon.png with `node scripts/build-mac-icon.mjs`. The 16px and 32px frames must stay `ic04`/`ic05` ARGB: PNG data in `icp4`/`icp5`/`icp6` renders as noise in the Finder titlebar. The DMG volume icon uses the same icon.icns.
