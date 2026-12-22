const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const { execFileSync } = require("node:child_process");

// pnpm's nested optional binaries can be omitted from electron-builder's dependency graph.
// Koffi also searches process.resourcesPath/koffi outside the asar.
module.exports = function packageLinuxKoffi(appOutDir) {
  const resolve = createRequire(require.resolve("koffi"));
  const pkg = resolve.resolve("@koromix/koffi-linux-x64/package.json");
  const expected = require("../package.json").dependencies.koffi;
  if (require(pkg).version !== expected || require("koffi").version !== expected) {
    throw new Error("Koffi binary version differs from the desktop pin");
  }
  const source = path.join(path.dirname(pkg), "linux_x64/koffi.node");
  const destination = path.join(appOutDir, "resources/koffi/linux_x64/koffi.node");
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
  if (!fs.readFileSync(source).equals(fs.readFileSync(destination))) {
    throw new Error("Koffi resource copy failed");
  }
  if (process.platform === "linux" && process.arch === "x64") {
    execFileSync(
      path.join(appOutDir, "alma"),
      [
        "-e",
        `
      const assert = require("node:assert/strict");
      const load = require("node:module").createRequire(process.resourcesPath + "/app.asar/package.json");
      assert.equal(load("koffi").version, process.argv[1]);
      assert.equal(require(process.resourcesPath + "/koffi/linux_x64/koffi.node").version, process.argv[1]);
    `,
        expected,
      ],
      { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, stdio: "inherit" },
    );
  }
};
