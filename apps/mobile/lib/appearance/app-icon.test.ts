import { beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({
  supported: vi.fn(async () => true),
  current: vi.fn(async (): Promise<string | null> => null),
  set: vi.fn(async (_name: string | null) => undefined),
}));

vi.mock("expo-modules-core", () => ({ requireOptionalNativeModule: () => native }));

async function load() {
  vi.resetModules();
  return import("./app-icon");
}

beforeEach(() => {
  native.current.mockReset();
  native.set.mockReset();
  native.current.mockResolvedValue(null);
  native.set.mockResolvedValue(undefined);
});

describe("current app icon", () => {
  it("reports the primary icon without changing it", async () => {
    const { currentAppIcon } = await load();
    await expect(currentAppIcon()).resolves.toBe("default");
    expect(native.set).not.toHaveBeenCalled();
  });

  it("reports a department icon the build still ships", async () => {
    native.current.mockResolvedValue("AppIcon-sales");
    const { currentAppIcon } = await load();
    await expect(currentAppIcon()).resolves.toBe("sales");
    expect(native.set).not.toHaveBeenCalled();
  });

  it("restores the primary icon when the phone still names a retired one", async () => {
    native.current.mockResolvedValue("AppIcon-sunglasses");
    const { currentAppIcon } = await load();
    await expect(currentAppIcon()).resolves.toBe("default");
    await expect(currentAppIcon()).resolves.toBe("default");
    expect(native.set).toHaveBeenCalledTimes(1);
    expect(native.set).toHaveBeenCalledWith(null);
  });

  it("still reports the primary icon when restoring it fails", async () => {
    native.current.mockResolvedValue("AppIcon-beanie");
    native.set.mockRejectedValue(new Error("unavailable"));
    const { currentAppIcon } = await load();
    await expect(currentAppIcon()).resolves.toBe("default");
  });
});
