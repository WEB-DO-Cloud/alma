const fs = require("node:fs");
const path = require("node:path");
const { withFinalizedMod } = require("expo/config-plugins");

// "do" is a Java keyword. Leave the Play identity, authorities and URI schemes intact.
function fixAndroidNamespace(root) {
  const file = path.join(root, "app/build.gradle");
  const gradle = fs.readFileSync(file, "utf8");
  const namespace = /^(\s*namespace\s+)["'](?:do\.alma\.app|app\.alma)["']/m;
  if (!/^\s*applicationId\s+["']do\.alma\.app["']/m.test(gradle) || !namespace.test(gradle)) {
    throw new Error("Expected ALMA namespace and applicationId do.alma.app");
  }
  const src = path.join(root, "app/src");
  const edits = [];
  for (const name of fs.readdirSync(src, { recursive: true })) {
    const source = path.join(src, name);
    const manifest = path.basename(source) === "AndroidManifest.xml";
    if (!manifest && !/\.(java|kt)$/.test(source)) continue;
    const body = fs.readFileSync(source, "utf8");
    const next = manifest
      ? body.replace(
          /(<(?:application|activity|activity-alias|service|receiver|provider)\b[^>]*?android:(?:name|targetActivity)=")do\.alma\.app\./g,
          "$1app.alma.",
        )
      : body.replace(/^(\s*(?:package|import)\s+)do\.alma\.app\b/gm, "$1app.alma");
    const target = path.join(
      src,
      name
        .split(path.sep)
        .join("/")
        .replace(/^(\w+\/(?:java|kotlin)\/)do\/alma\/app\//, "$1app/alma/"),
    );
    if (source !== target && fs.existsSync(target)) throw new Error(`Duplicate source ${target}`);
    if (next !== body || source !== target) edits.push({ source, target, next });
  }
  fs.writeFileSync(file, gradle.replace(namespace, "$1'app.alma'"));
  for (const { source, target, next } of edits) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, next);
    if (source !== target) fs.unlinkSync(source);
  }
}

module.exports = (config) =>
  withFinalizedMod(config, [
    "android",
    (mod) => {
      fixAndroidNamespace(mod.modRequest.platformProjectRoot);
      return mod;
    },
  ]);
module.exports.fixAndroidNamespace = fixAndroidNamespace;
