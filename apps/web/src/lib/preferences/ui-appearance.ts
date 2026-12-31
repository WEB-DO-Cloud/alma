import { bestEffort } from "@rakazo/logging/best-effort";
import type { AppearancePreference, ResolvedAppearance } from "@rakazo/ui-tokens";
import {
  resolveAppearance,
  UI_APPEARANCE_STORAGE_KEY,
  webTokensForAppearance,
} from "@rakazo/ui-tokens";
import { createStoredPreference } from "./stored-preference";

export type { AppearancePreference, ResolvedAppearance };

const THEME_COLOR_META = 'meta[name="theme-color"]';

export const uiAppearancePreference = createStoredPreference<AppearancePreference>({
  fixed: true,
  key: UI_APPEARANCE_STORAGE_KEY,
  parse: () => "system",
  serialize: () => "system",
});

uiAppearancePreference.subscribe(() => applyUiAppearance());

export function readSystemAppearance(
  media: Pick<MediaQueryList, "matches"> | null = typeof window !== "undefined"
    ? window.matchMedia("(prefers-color-scheme: light)")
    : null,
): ResolvedAppearance {
  return media?.matches ? "light" : "dark";
}

export function applyResolvedAppearance(
  appearance: ResolvedAppearance,
  root: HTMLElement | null = typeof document !== "undefined" ? document.documentElement : null,
): void {
  if (!root) return;
  root.dataset.theme = appearance;
  root.style.colorScheme = appearance;
  if (typeof document === "undefined") return;
  const meta = document.querySelector(THEME_COLOR_META);
  if (meta) {
    // The applied background, so an instance theme's color reaches the browser chrome too.
    const applied = getComputedStyle(root).getPropertyValue("--background").trim();
    meta.setAttribute("content", applied || webTokensForAppearance(appearance).background);
  }
}

function syncDesktopAppearance(preference: AppearancePreference): void {
  if (typeof window === "undefined") return;
  const set = window.rakazoDesktop?.appearance?.set;
  if (!set) return;
  void bestEffort("sync desktop window appearance", set(preference));
}

export function applyUiAppearance(
  system: ResolvedAppearance = readSystemAppearance(),
): ResolvedAppearance {
  const resolved = resolveAppearance("system", system);
  applyResolvedAppearance(resolved);
  syncDesktopAppearance("system");
  return resolved;
}

/** Keep `data-theme` in sync when the OS scheme changes. */
export function watchSystemAppearance(
  onChange: (system: ResolvedAppearance) => void = (system) => {
    applyUiAppearance(system);
  },
): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => undefined;
  }
  const media = window.matchMedia("(prefers-color-scheme: light)");
  const handler = () => {
    const system = media.matches ? "light" : "dark";
    onChange(system);
  };
  media.addEventListener("change", handler);
  return () => media.removeEventListener("change", handler);
}
