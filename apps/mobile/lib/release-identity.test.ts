import { createRequire } from "node:module";
import { expect, it } from "vitest";

const load = createRequire(import.meta.url);
const check = load("../scripts/check-release-identity.cjs");
const { expo } = load("../app.json");
const project = "11111111-2222-3333-4444-555555555555";
const commit = "a".repeat(40);

it("retains existing native identifiers, app groups and both launch schemes", () => {
  expect(expo.scheme).toEqual(["alma", "rakazo"]);
  const desktop = load("../../desktop/package.json").build;
  expect(desktop.appId).toBe("do.alma.desktop");
  expect(desktop.protocols[0].schemes).toEqual(expo.scheme);
  const group = "com.apple.security.application-groups";
  expect(expo.ios.entitlements[group]).toEqual(["group.do.alma.app"]);
  const extensions = expo.extra.eas.build.experimental.ios.appExtensions;
  for (const suffix of [
    "widgets",
    "expo-sharing-extension",
    "notifications",
    "watchkitapp",
    "watchkitapp.complications",
  ]) {
    const target = extensions.find(
      (entry: { bundleIdentifier: string }) => entry.bundleIdentifier === `do.alma.app.${suffix}`,
    );
    expect(target).toBeDefined();
    if (suffix !== "notifications")
      expect(target.entitlements[group]).toEqual(["group.do.alma.app"]);
  }
});

it.each(["ios", "android"])("requires verified %s counters and EAS identity", (platform) => {
  const floor = platform === "ios" ? 67 : 15;
  const review = {
    platform,
    project,
    commit,
    checkedAt: new Date().toISOString(),
    storeMax: floor,
    easMax: floor,
    signingVerified: true,
    watchVerified: true,
  };
  const env = {
    RAKAZO_EXPO_OWNER: "damiencals-team",
    RAKAZO_EXPO_PROJECT_ID: project,
    GITHUB_SHA: commit,
    ALMA_COUNTER_REVIEW: JSON.stringify(review),
  };
  const build = {
    app: { id: project },
    id: "00000000-0000-0000-0000-000000000001",
    platform: platform.toUpperCase(),
    status: "FINISHED",
    buildProfile: "production",
    appIdentifier: "do.alma.app",
    gitCommitHash: commit,
    appVersion: expo.version,
    appBuildVersion: String(floor + 1),
  };
  check(platform, "production", env, [build]);
  for (const change of [
    { appBuildVersion: floor },
    { appBuildVersion: "1e5" },
    { appIdentifier: "app.alma" },
    { app: { id: "other" } },
    { gitCommitHash: "other" },
  ]) {
    expect(() => check(platform, "production", env, [{ ...build, ...change }])).toThrow();
  }
  for (const change of [
    { storeMax: floor + 2 },
    { easMax: floor - 1 },
    { checkedAt: "2020-01-01" },
    { signingVerified: false },
    ...(platform === "ios" ? [{ watchVerified: false }] : []),
  ]) {
    expect(() =>
      check(platform, "production", {
        ...env,
        ALMA_COUNTER_REVIEW: JSON.stringify({ ...review, ...change }),
      }),
    ).toThrow();
  }
});
