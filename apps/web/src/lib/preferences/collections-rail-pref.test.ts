import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function loadPreference() {
  return (await import("./collections-rail-pref")).collectionsRailPreference;
}

describe("collections rail preference", () => {
  it.each(["auto", "hide", "show", "unexpected"])("shows saved %s as show", async (saved) => {
    vi.stubGlobal("localStorage", { getItem: () => saved, setItem: () => undefined });
    const preference = await loadPreference();
    expect(preference.get()).toBe("show");
    expect(preference.set("hide")).toBe("show");
    expect(preference.get()).toBe("show");
  });

  it("defaults to show without storage", async () => {
    vi.stubGlobal("localStorage", undefined);
    expect((await loadPreference()).get()).toBe("show");
  });
});
