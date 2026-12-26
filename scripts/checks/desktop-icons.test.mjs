import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const desktop = path.join(root, "apps/desktop");

function icnsChunks(file) {
  const data = readFileSync(file);
  assert.equal(data.subarray(0, 4).toString("ascii"), "icns", `${file} is not an icns`);
  const chunks = new Map();
  let offset = 8;
  while (offset + 8 <= data.length) {
    const type = data.subarray(offset, offset + 4).toString("ascii");
    const length = data.readUInt32BE(offset + 4);
    assert.ok(
      length >= 8 && offset + length <= data.length,
      `${file} has a truncated ${type} chunk`,
    );
    chunks.set(type, data.subarray(offset + 8, offset + length));
    offset += length;
  }
  assert.equal(offset, data.length, `${file} has trailing bytes`);
  return chunks;
}

function unpackBits(data, expected) {
  const out = Buffer.alloc(expected);
  let written = 0;
  let i = 0;
  while (written < expected) {
    assert.ok(i < data.length, "ARGB PackBits ended early");
    const control = data[i];
    i += 1;
    if (control < 0x80) {
      const count = control + 1;
      assert.ok(i + count <= data.length, "ARGB literal overruns the chunk");
      data.copy(out, written, i, i + count);
      written += count;
      i += count;
    } else {
      const count = control - 125;
      assert.ok(i < data.length, "ARGB run is missing its byte");
      out.fill(data[i], written, written + count);
      written += count;
      i += 1;
    }
  }
  return { bytes: out, used: i };
}

function decodeArgb(payload, size) {
  assert.equal(payload.subarray(0, 4).toString("ascii"), "ARGB");
  const pixels = size * size;
  const channels = [];
  let rest = payload.subarray(4);
  for (let c = 0; c < 4; c += 1) {
    const { bytes, used } = unpackBits(rest, pixels);
    channels.push(bytes);
    rest = rest.subarray(used);
  }
  return channels;
}

test("macOS launcher and DMG volume icons use Finder-safe ALMA frames", () => {
  const manifest = JSON.parse(readFileSync(path.join(desktop, "package.json"), "utf8"));
  assert.equal(manifest.build.mac.icon, "assets/icon.icns");
  assert.equal(manifest.build.dmg.icon, "assets/icon.icns");
  assert.equal(manifest.build.win.icon, "assets/icon.ico");
  assert.equal(manifest.build.linux.icon, "assets/icon.png");

  const chunks = icnsChunks(path.join(desktop, "assets/icon.icns"));
  for (const type of ["icp4", "icp5", "icp6"]) {
    assert.equal(chunks.has(type), false, `${type} PNG frames render as noise in Finder`);
  }
  for (const type of [
    "ic04",
    "ic05",
    "ic07",
    "ic08",
    "ic09",
    "ic10",
    "ic11",
    "ic12",
    "ic13",
    "ic14",
  ]) {
    assert.ok(chunks.has(type), `icon.icns is missing ${type}`);
  }

  // The approved mark is a navy plate. A corrupt small frame is loud colour noise.
  for (const [label, payload, size] of [
    ["ic04", chunks.get("ic04"), 16],
    ["ic05", chunks.get("ic05"), 32],
  ]) {
    const [alpha, red, green, blue] = decodeArgb(payload, size);
    const mid = Math.floor(size / 2) * size + Math.floor(size / 2);
    assert.ok(blue[mid] > red[mid] && blue[mid] > green[mid], `${label} centre is not navy`);
    assert.ok(alpha[mid] > 200, `${label} centre is transparent`);
  }

  const png = readFileSync(path.join(desktop, "assets/icon.png"));
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  const ico = readFileSync(path.join(desktop, "assets/icon.ico"));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
});
