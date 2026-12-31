import { afterEach, describe, expect, it, vi } from "vitest";
import { TOOL_ACTIVITY_STORAGE_KEY } from "./tool-activity-preference";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("tool activity preference", () => {
  it("always stays off, ignoring saved choices and updates", async () => {
    const store = new Map<string, string>([[TOOL_ACTIVITY_STORAGE_KEY, "on"]]);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    });
    const { toolActivityPreference } = await import("./tool-activity-preference");
    expect(toolActivityPreference.get()).toBe(false);
    expect(toolActivityPreference.set(true)).toBe(false);
    expect(toolActivityPreference.get()).toBe(false);
    expect(store.get(TOOL_ACTIVITY_STORAGE_KEY)).toBe("off");
  });

  it("stays off without storage", async () => {
    vi.stubGlobal("localStorage", undefined);
    const { toolActivityPreference } = await import("./tool-activity-preference");
    expect(toolActivityPreference.get()).toBe(false);
  });
});
