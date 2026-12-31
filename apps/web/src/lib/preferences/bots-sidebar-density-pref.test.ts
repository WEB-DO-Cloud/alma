import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeBotsSidebarDensity } from "./bots-sidebar-density-pref";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function loadPreference() {
  return (await import("./bots-sidebar-density-pref")).botsSidebarDensityPreference;
}

describe("bot sidebar density preference", () => {
  it("always uses Compact, ignoring saved and accepted values", async () => {
    expect(normalizeBotsSidebarDensity(null)).toBe("compact");
    expect(normalizeBotsSidebarDensity("unknown")).toBe("compact");
    expect(normalizeBotsSidebarDensity(" COMPACT ")).toBe("compact");
    expect(normalizeBotsSidebarDensity("comfortable")).toBe("compact");
    vi.stubGlobal("localStorage", undefined);
    expect((await loadPreference()).get()).toBe("compact");
  });

  it.each(["comfortable", "compact", "unexpected"])("reads saved %s as compact", async (saved) => {
    vi.stubGlobal("localStorage", { getItem: () => saved, setItem: () => undefined });
    const preference = await loadPreference();
    expect(preference.get()).toBe("compact");
    expect(preference.set("comfortable")).toBe("compact");
    expect(preference.get()).toBe("compact");
  });
});
