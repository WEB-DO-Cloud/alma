import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Finder draws PNG data in icp4/icp5/icp6 as noise. iconutil stores 16px and 32px as ARGB.
const require = createRequire(
  path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../../packages/ui-tokens/package.json",
  ),
);
const sharp = require("sharp");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "assets/icon.png");
const destination = path.join(root, "assets/icon.icns");

const PNG_SIZES = [
  ["ic11", 32],
  ["ic12", 64],
  ["ic07", 128],
  ["ic08", 256],
  ["ic13", 256],
  ["ic09", 512],
  ["ic14", 512],
  ["ic10", 1024],
];

function packBits(bytes) {
  const out = [];
  let i = 0;
  while (i < bytes.length) {
    let run = 1;
    while (i + run < bytes.length && bytes[i + run] === bytes[i] && run < 130) run += 1;
    if (run >= 3) {
      out.push(0x80 + (run - 3), bytes[i]);
      i += run;
      continue;
    }
    let literal = 1;
    while (i + literal < bytes.length && literal < 128) {
      const next = i + literal;
      if (
        next + 2 < bytes.length &&
        bytes[next] === bytes[next + 1] &&
        bytes[next] === bytes[next + 2]
      ) {
        break;
      }
      literal += 1;
    }
    out.push(literal - 1);
    for (let k = 0; k < literal; k += 1) out.push(bytes[i + k]);
    i += literal;
  }
  return Buffer.from(out);
}

function argbPayload(rgba, size) {
  const pixels = size * size;
  const channels = [
    Buffer.alloc(pixels),
    Buffer.alloc(pixels),
    Buffer.alloc(pixels),
    Buffer.alloc(pixels),
  ];
  for (let i = 0; i < pixels; i += 1) {
    channels[1][i] = rgba[i * 4];
    channels[2][i] = rgba[i * 4 + 1];
    channels[3][i] = rgba[i * 4 + 2];
    channels[0][i] = rgba[i * 4 + 3];
  }
  return Buffer.concat([Buffer.from("ARGB"), ...channels.map(packBits)]);
}

function chunk(type, payload) {
  const header = Buffer.alloc(8);
  header.write(type, 0, 4, "ascii");
  header.writeUInt32BE(payload.length + 8, 4);
  return Buffer.concat([header, payload]);
}

async function rgba(size) {
  return sharp(source).resize(size, size).ensureAlpha().raw().toBuffer();
}

async function png(size) {
  return sharp(source).resize(size, size).png().toBuffer();
}

const parts = [
  chunk("ic04", argbPayload(await rgba(16), 16)),
  chunk("ic05", argbPayload(await rgba(32), 32)),
];
for (const [type, size] of PNG_SIZES) {
  parts.push(chunk(type, await png(size)));
}

const body = Buffer.concat(parts);
const header = Buffer.alloc(8);
header.write("icns", 0, 4, "ascii");
header.writeUInt32BE(body.length + 8, 4);
await writeFile(destination, Buffer.concat([header, body]));
