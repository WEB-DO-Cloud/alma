// Only the ephemeral Actions checkout is modified. This workflow ships a remote client.
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const pkg = require("../package.json");
const arch = process.env.TARGET_CPU;
assert.equal(process.platform, "darwin");
if (process.env.ALMA_MAC_CROSS_REVIEW === "1") {
  assert.equal(process.arch, "x64");
  assert.equal(arch, "arm64");
  assert.equal(process.env.SIGN_MODE, "test-only");
} else {
  assert.equal(process.arch, arch);
}
assert.equal(pkg.build.appId, "do.alma.desktop");
assert.deepEqual(pkg.build.publish, [{ provider: "github", owner: "WEB-DO-Cloud", repo: "alma" }]);
const resolve = createRequire(require.resolve("koffi"));
const dep = resolve.resolve(`@koromix/koffi-darwin-${arch}/package.json`);
assert.equal(require(dep).version, pkg.dependencies.koffi);
const target = `koffi/darwin_${arch}/koffi.node`;
const source = path.join(path.dirname(dep), `darwin_${arch}/koffi.node`);
const binary = path.join(root, "build", target);
fs.mkdirSync(path.dirname(binary), { recursive: true });
fs.copyFileSync(source, binary);
pkg.build.mac.extraResources = pkg.build.mac.extraResources.filter(
  (item) => item.to !== "server-bundle.json",
);
pkg.build.mac.extraResources.push({ from: `build/${target}`, to: target });
if (process.env.SIGN_MODE === "test-only") {
  pkg.build.mac.identity = "-";
  pkg.build.mac.notarize = false;
} else {
  assert.equal(process.env.SIGN_MODE, "developer-id");
  assert.equal(pkg.build.mac.notarize, true);
  pkg.build.forceCodeSigning = true;
}
fs.writeFileSync(path.join(root, "package.json"), JSON.stringify(pkg, null, 2));
