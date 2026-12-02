import type { AppIcon } from "@rakazo/contracts";
import { DEFAULT_APP_ICON, isAppIcon } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import { requireOptionalNativeModule } from "expo-modules-core";

type NativeAppIcon = {
  supported(): Promise<boolean>;
  /** Null while the app shows its primary icon. */
  current(): Promise<string | null>;
  set(name: string | null): Promise<void>;
};

/** iOS only: Android launchers need one manifest alias per icon and restart the app to switch. */
const native = () => requireOptionalNativeModule<NativeAppIcon>("RakazoAppIcon");

/** Matches the icon sets `plugins/with-alternate-app-icons.js` adds to the build. */
const ICON_SET_PREFIX = "AppIcon-";

/** One attempt per launch, so a retired icon does not prompt again if the read still reports it. */
let restoringOriginal: Promise<void> | null = null;

function knownAlternate(name: string | null | undefined): AppIcon | null {
  if (!name?.startsWith(ICON_SET_PREFIX)) return null;
  const icon = name.slice(ICON_SET_PREFIX.length);
  return isAppIcon(icon) && icon !== DEFAULT_APP_ICON ? icon : null;
}

export async function appIconSupported(): Promise<boolean> {
  return (await native()?.supported()) === true;
}

export async function currentAppIcon(): Promise<AppIcon> {
  const module = native();
  const name = await module?.current();
  const icon = knownAlternate(name);
  if (icon) return icon;
  // A previous version's icon is no longer in the build. Restore the primary one so the
  // home screen is not left blank.
  if (name && module) {
    restoringOriginal ??= bestEffort("restore the original app icon", module.set(null)).then(
      () => undefined,
    );
    await restoringOriginal;
  }
  return DEFAULT_APP_ICON;
}

export async function setAppIcon(icon: AppIcon): Promise<void> {
  const module = native();
  if (!module) throw new Error("This device cannot change the app icon.");
  await module.set(icon === DEFAULT_APP_ICON ? null : `${ICON_SET_PREFIX}${icon}`);
}

/** A device read, not an account one: each phone keeps its own icon. */
export const appIconRead = {
  queryKey: ["device", "app-icon"] as const,
  queryFn: async () => ({ supported: await appIconSupported(), icon: await currentAppIcon() }),
};
