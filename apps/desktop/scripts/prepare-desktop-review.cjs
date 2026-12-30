// Modify only the CI checkout. No signing credentials, update publication or server descriptor.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const pkgPath = path.resolve(__dirname, "../package.json");
const root = path.dirname(pkgPath);
const pkg = require(pkgPath);
const { platform, arch } = process;
assert.ok(["linux", "win32"].includes(platform));
assert.equal(arch, process.env.TARGET_CPU);
assert.ok(["x64", "arm64"].includes(arch));
assert.equal(pkg.build.appId, "do.alma.desktop");
assert.equal(pkg.productName, "ALMA");
assert.deepEqual(pkg.build.publish, [{ provider: "github", owner: "WEB-DO-Cloud", repo: "alma" }]);
assert.equal(process.env.SIGN_MODE, "test-only");
const resolve = createRequire(require.resolve("koffi"));
const dep = resolve.resolve(`@koromix/koffi-${platform}-${arch}/package.json`);
assert.equal(require(dep).version, pkg.dependencies.koffi);
const target = `koffi/${platform}_${arch}/koffi.node`;
const source = path.join(path.dirname(dep), `${platform}_${arch}/koffi.node`);
const binary = path.join(root, "build", target);
fs.mkdirSync(path.dirname(binary), { recursive: true });
fs.copyFileSync(source, binary);
const config = platform === "linux" ? pkg.build.linux : pkg.build.win;
config.extraResources = config.extraResources.filter((item) => item.to !== target);
config.extraResources.push({ from: `build/${target}`, to: target });
pkg.description ??= "ALMA desktop test build";
pkg.homepage ??= "https://www.alma.com.do";
if (platform === "linux") {
  // Only review packages use a deliberately non-deliverable maintainer identity.
  config.maintainer = "ALMA Review <packaging@alma.invalid>";
  config.category = "Utility";
} else {
  pkg.build.forceCodeSigning = false;
}
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));
