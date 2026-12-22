import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = new URL("../../../", import.meta.url);
const path = (name: string) => fileURLToPath(new URL(name, root));

// Packaged ALMA icons and star favicons are approved separately. Never regenerate
// them from the historical character artwork used by avatar fixtures.
for (const file of [
  "apps/mobile/assets/icon.png",
  "apps/exact/assets/icon.png",
  "apps/web/public/favicon.png",
  "apps/www/public/favicon.png",
  "apps/desktop/assets/icon.png",
]) {
  const metadata = await sharp(path(file)).metadata();
  if (!metadata.width || metadata.width !== metadata.height) throw Error(file);
}

// White alpha silhouette for Android notifications.
const silhouette = await sharp(path("apps/mobile/assets/monochrome-icon.png"))
  .resize(72, 72)
  .extractChannel("alpha")
  .toBuffer();
await sharp({ create: { width: 72, height: 72, channels: 3, background: "white" } })
  .joinChannel(silhouette)
  .png()
  .toFile(path("apps/mobile/assets/notification-icon.png"));
