import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
const schemeListeners = new Set<(event: { colorScheme: "light" | "dark" | null }) => void>();
let colorScheme: "light" | "dark" | null = "dark";
let colorSchemeOverride: "light" | "dark" | null = null;

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(async (key: string) => store.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
}));

vi.mock("react-native", () => ({
  Appearance: {
    getColorScheme: () => colorSchemeOverride ?? colorScheme,
    setColorScheme: (scheme: "light" | "dark" | "unspecified") => {
      colorSchemeOverride = scheme === "unspecified" ? null : scheme;
    },
    addChangeListener: (listener: (event: { colorScheme: "light" | "dark" | null }) => void) => {
      schemeListeners.add(listener);
      return {
        remove() {
          schemeListeners.delete(listener);
        },
      };
    },
  },
}));

describe("mobile appearance", () => {
  beforeEach(() => {
    store.clear();
    schemeListeners.clear();
    colorScheme = "dark";
    colorSchemeOverride = null;
    vi.resetModules();
  });

  it("defaults to system, follows the OS, and ignores explicit updates", async () => {
    const {
      getCachedAppearancePreference,
      loadAppearancePreference,
      resolveMobileAppearance,
      setAppearancePreference,
    } = await import("./appearance");
    expect(getCachedAppearancePreference()).toBe("system");
    expect(resolveMobileAppearance("system", "light")).toBe("light");
    expect(resolveMobileAppearance("system", "dark")).toBe("dark");

    colorScheme = "light";
    await expect(setAppearancePreference("dark")).resolves.toBe("system");
    expect(getCachedAppearancePreference()).toBe("system");
    expect(colorSchemeOverride).toBeNull();
    expect(resolveMobileAppearance()).toBe("light");

    await expect(setAppearancePreference("light")).resolves.toBe("system");
    expect(colorSchemeOverride).toBeNull();
    await loadAppearancePreference();
    colorScheme = "dark";
    expect(colorSchemeOverride).toBeNull();
    expect(resolveMobileAppearance()).toBe("dark");
  });

  it("ignores a saved appearance and keeps following the OS", async () => {
    const { UI_APPEARANCE_STORAGE_KEY } = await import("@rakazo/ui-tokens");
    const { loadAppearancePreference, resolveMobileAppearance } = await import("./appearance");
    store.set(UI_APPEARANCE_STORAGE_KEY, "light");
    colorScheme = "dark";

    await loadAppearancePreference();

    expect(colorSchemeOverride).toBeNull();
    expect(resolveMobileAppearance()).toBe("dark");
  });

  it("notifies mounted navigation when the startup preference loads", async () => {
    const { UI_APPEARANCE_STORAGE_KEY, darkTokens } = await import("@rakazo/ui-tokens");
    const { loadAppearancePreference, mobileTokens, subscribeAppearance } = await import(
      "./appearance"
    );
    store.set(UI_APPEARANCE_STORAGE_KEY, "light");
    const listener = vi.fn();
    subscribeAppearance(listener);

    await loadAppearancePreference();

    expect(listener).toHaveBeenCalledOnce();
    expect(mobileTokens()).toEqual(darkTokens);
  });

  it("notifies subscribers when the OS scheme flips under System preference", async () => {
    const { resolveMobileAppearance, subscribeAppearance } = await import("./appearance");
    const listener = vi.fn();
    subscribeAppearance(listener);

    expect(resolveMobileAppearance()).toBe("dark");
    colorScheme = "light";
    for (const notify of schemeListeners) notify({ colorScheme: "light" });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(resolveMobileAppearance()).toBe("light");
  });
});
