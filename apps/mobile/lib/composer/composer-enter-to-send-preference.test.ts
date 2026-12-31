import * as SecureStore from "expo-secure-store";
import { beforeEach, describe, expect, it, vi } from "vitest";

describe("mobile composer hardware Enter preference", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("stays on, ignoring a saved off choice and updates", async () => {
    await SecureStore.setItemAsync("rakazo.composerEnterToSend", "off");
    const { loadComposerEnterToSendPreference, setComposerEnterToSendPreference } = await import(
      "./composer-enter-to-send-preference"
    );
    await expect(loadComposerEnterToSendPreference()).resolves.toBe(true);
    await expect(setComposerEnterToSendPreference(false)).resolves.toBe(true);
    expect(await SecureStore.getItemAsync("rakazo.composerEnterToSend")).toBe("on");
  });
});
