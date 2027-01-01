import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyResolvedAppearance,
  applyUiAppearance,
  readSystemAppearance,
  uiAppearancePreference,
} from "./ui-appearance";

describe("ui-appearance", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("treats matching light media as light", () => {
    expect(readSystemAppearance({ matches: true })).toBe("light");
    expect(readSystemAppearance({ matches: false })).toBe("dark");
  });

  it("writes data-theme, data-ui-theme, and color-scheme on the root", () => {
    const root = {
      dataset: {} as DOMStringMap,
      style: { colorScheme: "" },
    };
    applyResolvedAppearance("light", root as unknown as HTMLElement, "paper");
    expect(root.dataset.theme).toBe("light");
    expect(root.dataset.uiTheme).toBe("paper");
    expect(root.style.colorScheme).toBe("light");

    applyResolvedAppearance("dark", root as unknown as HTMLElement, "default");
    expect(root.dataset.theme).toBe("dark");
    expect(root.dataset.uiTheme).toBeUndefined();
  });

  it("always uses System and ignores a saved appearance", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => "dark",
      setItem: () => undefined,
    });
    vi.resetModules();
    const loaded = await import("./ui-appearance");
    expect(loaded.uiAppearancePreference.get()).toBe("system");
    expect(loaded.uiAppearancePreference.set("dark")).toBe("system");
    expect(loaded.uiAppearancePreference.get()).toBe("system");
    expect(uiAppearancePreference.get()).toBe("system");
  });

  it("forwards System to desktop when running inside the desktop shell", () => {
    const set = vi.fn(async () => undefined);
    vi.stubGlobal("window", { rakazoDesktop: { appearance: { set } } });
    applyUiAppearance("light");
    expect(set).toHaveBeenCalledWith("system");
  });

  it("applies the OS appearance", () => {
    expect(applyUiAppearance("dark")).toBe("dark");
    expect(applyUiAppearance("light")).toBe("light");
  });
});
