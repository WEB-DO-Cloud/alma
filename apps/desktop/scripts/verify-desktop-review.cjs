const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

function checkArchitecture(file, platform, arch) {
  assert.ok(["linux", "win32"].includes(platform));
  assert.ok(["x64", "arm64"].includes(arch));
  // Read only the executable headers, not the full app binary.
  const fd = fs.openSync(file, "r");
  try {
    const header = Buffer.alloc(64);
    assert.equal(fs.readSync(fd, header, 0, 64, 0), 64);
    if (platform === "linux") {
      assert.deepEqual([...header.subarray(0, 5)], [0x7f, 0x45, 0x4c, 0x46, 2]);
      assert.equal(header[5], 1, "Expected little-endian ELF");
      assert.equal(header.readUInt16LE(18), arch === "arm64" ? 183 : 62);
    } else {
      assert.equal(header.toString("ascii", 0, 2), "MZ");
      const peOffset = header.readUInt32LE(0x3c);
      const pe = Buffer.alloc(6);
      assert.equal(fs.readSync(fd, pe, 0, 6, peOffset), 6);
      assert.deepEqual([...pe.subarray(0, 4)], [0x50, 0x45, 0, 0]);
      assert.equal(pe.readUInt16LE(4), arch === "arm64" ? 0xaa64 : 0x8664);
    }
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = { checkArchitecture };
if (require.main === module) {
  const [directoryArg] = process.argv.slice(2);
  assert.ok(directoryArg, "Supply a packaged application directory");
  const directory = path.resolve(directoryArg);
  const { platform, arch } = process;
  assert.equal(arch, process.env.TARGET_CPU);
  const resources = path.join(directory, "resources");
  const exe = path.join(directory, platform === "win32" ? "ALMA.exe" : "alma");
  const koffi = path.join(resources, "koffi", `${platform}_${arch}`, "koffi.node");
  assert.ok(fs.existsSync(path.join(resources, "app.asar")));
  checkArchitecture(exe, platform, arch);
  checkArchitecture(koffi, platform, arch);
  const feed = fs.readFileSync(path.join(resources, "app-update.yml"), "utf8");
  for (const line of ["provider: github", "owner: WEB-DO-Cloud", "repo: alma"]) {
    assert.ok(feed.split(/\r?\n/).includes(line), `Missing correct update feed: ${line}`);
  }
  execFileSync(
    exe,
    [
      "-e",
      `const assert = require("node:assert/strict");
const req = require("node:module").createRequire(process.resourcesPath + "/app.asar/package.json");
const expected = process.argv[1];
assert.equal(process.arch, process.env.TARGET_CPU);
assert.equal(req("koffi").version, expected);
assert.equal(require(process.resourcesPath + "/koffi/" + process.platform + "_" + process.arch + "/koffi.node").version, expected);
console.log("Packaged Koffi loaded", process.platform, process.arch);`,
      require("../package.json").dependencies.koffi,
    ],
    { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, stdio: "inherit", timeout: 30000 },
  );
  console.log(`Verified ${platform} ${arch} application and native resource`);
}
