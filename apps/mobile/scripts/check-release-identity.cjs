const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { expo } = require("../app.json");
const eas = require("../eas.json");
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function counter(value) {
  assert.match(String(value), /^[1-9]\d*$/);
  assert.ok(Number.isSafeInteger(Number(value)));
  return Number(value);
}

// Compare the EAS result with a recent operator review of live store and EAS counters.
function check(platform, profile, env, builds, now = Date.now()) {
  assert.ok(["android", "ios"].includes(platform));
  assert.equal(env.RAKAZO_EXPO_OWNER, "damiencals-team");
  assert.equal(expo.owner, env.RAKAZO_EXPO_OWNER);
  assert.equal(expo.name, "ALMA");
  assert.equal(expo.slug, "alma");
  assert.equal(expo.android.package, "do.alma.app");
  assert.equal(expo.ios.bundleIdentifier, "do.alma.app");
  assert.equal(eas.cli.appVersionSource, "remote");
  assert.equal(eas.build.production.autoIncrement, true);
  assert.ok(
    profile === "production" ||
      (platform === "android" &&
        profile === "android-apk" &&
        eas.build[profile].extends === "production"),
  );
  const review = JSON.parse(env.ALMA_COUNTER_REVIEW);
  assert.match(env.RAKAZO_EXPO_PROJECT_ID, uuid);
  assert.equal(review.project, env.RAKAZO_EXPO_PROJECT_ID);
  assert.match(env.GITHUB_SHA, /^[0-9a-f]{40}$/);
  assert.equal(review.commit, env.GITHUB_SHA);
  assert.equal(review.platform, platform);
  assert.equal(review.signingVerified, true);
  if (platform === "ios") assert.equal(review.watchVerified, true);
  const age = now - Date.parse(review.checkedAt);
  assert.ok(age >= 0 && age < 6 * 3600000, "Refresh remote counter review");
  const store = counter(review.storeMax);
  const remote = counter(review.easMax);
  const floor = platform === "ios" ? 67 : 15;
  assert.ok(remote >= Math.max(store, floor), "Reconcile EAS and store counters first");
  if (builds === undefined) return;
  assert.ok(Array.isArray(builds) && builds.length === 1);
  const [build] = builds;
  assert.equal(build.status, "FINISHED");
  assert.equal(build.platform, platform.toUpperCase());
  assert.equal(build.buildProfile, profile);
  assert.equal(build.app.id, review.project);
  assert.equal(build.appIdentifier, "do.alma.app");
  assert.equal(build.appVersion, expo.version);
  assert.match(build.id, uuid);
  if (env.EXISTING_BUILD_ID) {
    assert.equal(platform, "ios");
    assert.equal(build.id, env.EXISTING_BUILD_ID);
    assert.equal(build.id, review.uploadedBuildId);
    assert.equal(counter(build.appBuildVersion), store);
    assert.ok(store > floor);
  } else {
    assert.equal(build.gitCommitHash, env.GITHUB_SHA);
    assert.ok(counter(build.appBuildVersion) > remote, "Remote counter did not advance");
  }
}
module.exports = check;
if (require.main === module) {
  const [platform, profile, path] = process.argv.slice(2);
  check(platform, profile, process.env, path ? JSON.parse(readFileSync(path, "utf8")) : undefined);
}
