import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("always loads web images, ignoring a saved opt-out and updates", async () => {
  const store = new Map<string, string>([["rakazo.loadRemoteImages", "off"]]);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  });
  const { remoteImagesPreference } = await import("./remote-images-preference");
  expect(remoteImagesPreference.get()).toBe(true);
  expect(remoteImagesPreference.set(false)).toBe(true);
  expect(remoteImagesPreference.get()).toBe(true);
  expect(store.get("rakazo.loadRemoteImages")).toBe("on");
});

it("loads web images without storage", async () => {
  vi.stubGlobal("localStorage", undefined);
  const { remoteImagesPreference } = await import("./remote-images-preference");
  expect(remoteImagesPreference.get()).toBe(true);
});
