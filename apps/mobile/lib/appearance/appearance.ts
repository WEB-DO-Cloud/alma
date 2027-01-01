import { createListeners } from "@rakazo/core";
import type { AppearancePreference, ResolvedAppearance } from "@rakazo/ui-tokens";
import { resolveAppearance, tokensForAppearance } from "@rakazo/ui-tokens";
import type { ColorSchemeName } from "react-native";
import { Appearance } from "react-native";

export type { AppearancePreference, ResolvedAppearance };

let memoryPreference: AppearancePreference | null = null;
const listeners = createListeners();

function systemAppearance(scheme?: ColorSchemeName | null): ResolvedAppearance {
  return (scheme ?? Appearance.getColorScheme()) === "light" ? "light" : "dark";
}

export function getCachedAppearancePreference(): AppearancePreference {
  return memoryPreference ?? "system";
}

export async function loadAppearancePreference(): Promise<AppearancePreference> {
  memoryPreference = "system";
  applyNativeColorScheme("system");
  notify();
  return memoryPreference;
}

export async function setAppearancePreference(
  _preference: AppearancePreference,
): Promise<AppearancePreference> {
  memoryPreference = "system";
  applyNativeColorScheme("system");
  notify();
  return memoryPreference;
}

export function resolveMobileAppearance(
  preference: AppearancePreference = getCachedAppearancePreference(),
  scheme?: ColorSchemeName | null,
): ResolvedAppearance {
  return resolveAppearance(preference, systemAppearance(scheme));
}

export function mobileTokens(
  preference: AppearancePreference = getCachedAppearancePreference(),
  scheme?: ColorSchemeName | null,
) {
  return tokensForAppearance(resolveMobileAppearance(preference, scheme));
}

export function subscribeAppearance(listener: () => void): () => void {
  return listeners.subscribe(listener);
}

function notify() {
  listeners.emit();
}

// Native surfaces (alerts, action sheets, the keyboard, iOS platform colors) follow the
// window's scheme, so an explicit app choice overrides it and System hands it back to the OS.
function applyNativeColorScheme(preference: AppearancePreference) {
  Appearance.setColorScheme(preference === "system" ? "unspecified" : preference);
}

Appearance.addChangeListener(() => {
  if (getCachedAppearancePreference() === "system") notify();
});
