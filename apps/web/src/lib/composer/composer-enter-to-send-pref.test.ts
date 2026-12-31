import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ComposerEnterToSendPref from "./composer-enter-to-send-pref.js";

import { COMPOSER_ENTER_TO_SEND_STORAGE_KEY } from "./composer-enter-to-send-pref.js";

let mod: typeof ComposerEnterToSendPref;

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

beforeEach(async () => {
  vi.resetModules();
  mod = await import("./composer-enter-to-send-pref.js");
});

describe("composerEnterToSendPreference", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([false, true])("always sends with Enter on coarse pointer %s", (coarsePointer) => {
    vi.stubGlobal("window", {
      matchMedia: vi.fn().mockReturnValue({ matches: coarsePointer }),
    });
    vi.stubGlobal("localStorage", memoryStorage({ [COMPOSER_ENTER_TO_SEND_STORAGE_KEY]: "0" }));
    expect(mod.composerEnterToSendPreference.get()).toBe(true);
  });

  it("ignores saved false and keeps the saved value as 1", () => {
    const storage = memoryStorage({ [COMPOSER_ENTER_TO_SEND_STORAGE_KEY]: "0" });
    vi.stubGlobal("localStorage", storage);
    expect(mod.composerEnterToSendPreference.get()).toBe(true);
    expect(mod.composerEnterToSendPreference.set(false)).toBe(true);
    expect(mod.composerEnterToSendPreference.get()).toBe(true);
    expect(storage.getItem(COMPOSER_ENTER_TO_SEND_STORAGE_KEY)).toBe("1");
  });
});
