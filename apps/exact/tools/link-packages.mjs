// Links the Exact packages this app uses into node_modules, from the Exact checkout.
//
// `exact add` would write them into package.json as `file:` paths into `.exact/checkout`, which
// exists only where Exact is checked out, so every other install of the repository would fail.
// Run by `bun run shared`; run it again if an install removes the links.
import { existsSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGES = [
  "app-icon",
  "calls",
  "clipboard",
  "in-app-browser",
  "media-capture",
  "notifications",
  "recording",
  "speech-recognition",
  "speech-synthesis",
  "window-management",
];

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function checkoutPackages() {
  const linked = join(app, ".exact/checkout/packages");
  if (existsSync(linked)) return { packages: linked, relative: "../../.exact/checkout/packages" };
  const override = process.env.EXACT?.trim() || process.env.EXACT2?.trim();
  if (override) {
    const fromEnv = join(resolve(override), "packages");
    if (existsSync(fromEnv)) return { packages: fromEnv, relative: fromEnv };
  }
  return null;
}

const checkout = checkoutPackages();
if (!checkout) {
  console.error("No Exact checkout yet: run `bun exact.mjs --help` first.");
  process.exit(1);
}
const scope = join(app, "node_modules/@exact");
mkdirSync(scope, { recursive: true });
for (const name of PACKAGES) {
  const link = join(scope, name);
  rmSync(link, { recursive: true, force: true });
  symlinkSync(join(checkout.relative, name), link);
}
