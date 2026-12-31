import { REMOTE_IMAGES_STORAGE_KEY } from "@rakazo/core";
import { deferred } from "@rakazo/core/test-async";
import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();

vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(async (key: string) => store.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
}));

describe("mobile remote images preference", () => {
  beforeEach(() => {
    store.clear();
    vi.resetModules();
  });

  it("loads images from startup and ignores a saved opt-out", async () => {
    const { getCachedRemoteImagesEnabled, loadRemoteImagesPreference, setRemoteImagesPreference } =
      await import("./remote-images-preference");
    expect(getCachedRemoteImagesEnabled()).toBe(true);
    store.set(REMOTE_IMAGES_STORAGE_KEY, "off");
    await expect(loadRemoteImagesPreference()).resolves.toBe("on");
    expect(getCachedRemoteImagesEnabled()).toBe(true);
    await expect(setRemoteImagesPreference("off")).resolves.toBe("on");
    expect(getCachedRemoteImagesEnabled()).toBe(true);
  });

  it("keeps images on when a delayed saved opt-out arrives", async () => {
    const { loadRemoteImagesPreference, getCachedRemoteImagesEnabled } = await import(
      "./remote-images-preference"
    );
    const { getItemAsync } = await import("expo-secure-store");
    const read = deferred<string | null>();
    const started = deferred();
    vi.mocked(getItemAsync).mockImplementationOnce(() => {
      started.resolve();
      return read.promise;
    });
    const loading = loadRemoteImagesPreference();
    await started.promise;
    read.resolve("off");
    await expect(loading).resolves.toBe("on");
    expect(getCachedRemoteImagesEnabled()).toBe(true);
  });
});
