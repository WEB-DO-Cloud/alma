import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { APP_ICONS } from "@rakazo/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appIconFile, createAppIconSetHandler, currentAppIcon, loadAppIcon } from "./app-icon.js";

let userData: string;

beforeEach(async () => {
  userData = await mkdtemp(path.join(tmpdir(), "rakazo-app-icon-"));
});

afterEach(async () => {
  await rm(userData, { recursive: true, force: true });
});

describe("app icon", () => {
  it("keeps the picked icon across launches", async () => {
    const apply = vi.fn();
    await expect(createAppIconSetHandler(userData, apply, vi.fn())(null, "sales")).resolves.toBe(
      true,
    );
    expect(apply).toHaveBeenCalledWith("sales");
    await expect(loadAppIcon(userData)).resolves.toBe("sales");
    expect(currentAppIcon()).toBe("sales");
  });

  it("refuses an icon the app does not ship", async () => {
    const apply = vi.fn();
    await expect(createAppIconSetHandler(userData, apply, vi.fn())(null, "../icon")).resolves.toBe(
      false,
    );
    expect(apply).not.toHaveBeenCalled();
    await expect(loadAppIcon(userData)).resolves.toBe("default");
  });

  it("keeps the last saved icon when the new one cannot be shown", async () => {
    await createAppIconSetHandler(userData, vi.fn(), vi.fn())(null, "sales");
    const report = vi.fn();
    const apply = vi.fn(() => {
      throw new Error("bad icon file");
    });
    await expect(
      createAppIconSetHandler(userData, apply, report)(null, "accounting"),
    ).resolves.toBe(false);
    expect(report).toHaveBeenCalled();
    await expect(loadAppIcon(userData)).resolves.toBe("sales");
  });

  it("reads an icon from the previous set as the original", async () => {
    await writeFile(path.join(userData, "app-icon.txt"), "sunglasses\n");
    await expect(loadAppIcon(userData)).resolves.toBe("default");
    expect(currentAppIcon()).toBe("default");
  });

  it("bundles every icon for each platform", () => {
    const dir = path.join(import.meta.dirname, "../../../assets/app-icons");
    for (const icon of APP_ICONS) {
      for (const platform of ["darwin", "win32"] as const) {
        expect(existsSync(appIconFile(dir, icon, platform)), `${icon} on ${platform}`).toBe(true);
      }
    }
  });
});
