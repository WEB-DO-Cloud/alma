# Flatpak CI wrappers

Put this folder first in `PATH` when electron-builder builds the Flatpak target inside an
unprivileged container (Bitrise's Linux stack). electron-builder 26 cannot pass extra arguments to
`flatpak-builder` or `flatpak build-export`, so these wrappers add them:

- `flatpak-builder --disable-rofiles-fuse`: no FUSE mount over the build directory.
- `flatpak build-export --disable-sandbox`: icon validation without bubblewrap.

Neither flag changes the bundle's contents. The `desktop-linux-flatpak` Bitrise workflow uses them.
