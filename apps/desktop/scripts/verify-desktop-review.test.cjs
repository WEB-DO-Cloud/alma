const assert = require("node:assert/strict");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { checkArchitecture } = require("./verify-desktop-review.cjs");

test("native architecture verification rejects wrong and malformed ELF and PE binaries", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "alma-review-header-"));
  try {
    const elf = Buffer.alloc(64);
    Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1]).copy(elf);
    elf.writeUInt16LE(183, 18);
    const linux = path.join(dir, "linux");
    writeFileSync(linux, elf);
    checkArchitecture(linux, "linux", "arm64");
    assert.throws(() => checkArchitecture(linux, "linux", "x64"));
    elf.writeUInt16LE(62, 18);
    writeFileSync(linux, elf);
    checkArchitecture(linux, "linux", "x64");
    assert.throws(() => checkArchitecture(linux, "linux", "arm64"));
    const pe = Buffer.alloc(128);
    pe.write("MZ");
    pe.writeUInt32LE(64, 0x3c);
    Buffer.from([0x50, 0x45, 0, 0]).copy(pe, 64);
    pe.writeUInt16LE(0xaa64, 68);
    const win = path.join(dir, "win.exe");
    writeFileSync(win, pe);
    checkArchitecture(win, "win32", "arm64");
    assert.throws(() => checkArchitecture(win, "win32", "x64"));
    pe.writeUInt16LE(0x8664, 68);
    writeFileSync(win, pe);
    checkArchitecture(win, "win32", "x64");
    assert.throws(() => checkArchitecture(win, "win32", "arm64"));
    writeFileSync(win, Buffer.alloc(8));
    assert.throws(() => checkArchitecture(win, "win32", "x64"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
