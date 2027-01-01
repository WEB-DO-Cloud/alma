// Google Play treats typed foreground-service permissions as a declaration that needs a
// demo video. Strip the two types this app no longer uses, including copies a library
// might merge in later.
const { withAndroidManifest } = require("expo/config-plugins");

const BLOCKED_PERMISSIONS = [
  "android.permission.FOREGROUND_SERVICE_MICROPHONE",
  "android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING",
];
const BLOCKED_SERVICE_TYPES = new Set(["microphone", "remoteMessaging"]);

function permissionName(entry) {
  return entry?.$?.["android:name"];
}

function stripBlockedForegroundServices(manifest) {
  manifest.$ = manifest.$ ?? {};
  manifest.$["xmlns:tools"] = manifest.$["xmlns:tools"] ?? "http://schemas.android.com/tools";

  const kept = (manifest["uses-permission"] ?? []).filter(
    (entry) => !BLOCKED_PERMISSIONS.includes(permissionName(entry)),
  );
  for (const name of BLOCKED_PERMISSIONS) {
    kept.push({ $: { "android:name": name, "tools:node": "remove" } });
  }
  manifest["uses-permission"] = kept;

  const services = manifest.application?.[0]?.service ?? [];
  for (const service of services) {
    const raw = service.$?.["android:foregroundServiceType"];
    if (!raw) continue;
    const remaining = raw
      .split("|")
      .map((type) => type.trim())
      .filter((type) => type && !BLOCKED_SERVICE_TYPES.has(type));
    if (remaining.length === 0) delete service.$["android:foregroundServiceType"];
    else service.$["android:foregroundServiceType"] = remaining.join("|");
  }
  return manifest;
}

function withAndroidBlockedFgsPermissions(config) {
  return withAndroidManifest(config, (cfg) => {
    stripBlockedForegroundServices(cfg.modResults.manifest);
    return cfg;
  });
}

module.exports = withAndroidBlockedFgsPermissions;
module.exports.stripBlockedForegroundServices = stripBlockedForegroundServices;
module.exports.BLOCKED_PERMISSIONS = BLOCKED_PERMISSIONS;
