#!/usr/bin/env node
/**
 * Generates crisp anti-aliased shield PNG icons for both the iOS AppIcon asset catalog
 * and the Safari Web Extension toolbar/manifest — using only Node.js built-in zlib.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", idat),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

function isInsideShield(nx, ny) {
  // Normalized coordinates [-1, 1], shield centered slightly up
  const ax = Math.abs(nx);
  if (ny < -0.68 || ny > 0.78) return false;
  if (ny < 0.05) {
    // Upper shield body with slight top peak
    const topLimit = -0.68 + ax * 0.14;
    if (ny < topLimit) return false;
    return ax <= 0.62;
  }
  // Lower tapered point
  const t = (ny - 0.05) / (0.78 - 0.05); // 0..1
  const maxX = 0.62 * Math.pow(1 - t, 0.82);
  return ax <= maxX;
}

function isInsideInnerCheck(nx, ny) {
  // Subtle geometric lightning/check bar inside shield
  const d1 = Math.abs(ny - (nx * 0.95 + 0.18));
  const seg1 = nx >= -0.26 && nx <= -0.02 && d1 < 0.085;
  const d2 = Math.abs(ny - (-nx * 1.1 + 0.14));
  const seg2 = nx >= -0.04 && nx <= 0.32 && d2 < 0.085;
  return seg1 || seg2;
}

function renderIcon(size, monochrome = false) {
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;
      const idx = (y * size + x) * 4;

      const inShield = isInsideShield(nx, ny);
      const inCheck = inShield && isInsideInnerCheck(nx, ny);

      if (monochrome) {
        if (inShield && !inCheck) {
          buf[idx] = 16;
          buf[idx + 1] = 185;
          buf[idx + 2] = 129;
          buf[idx + 3] = 255;
        } else {
          buf[idx] = 0;
          buf[idx + 1] = 0;
          buf[idx + 2] = 0;
          buf[idx + 3] = 0;
        }
      } else {
        // Deep slate gradient background
        const g = (y / size) * 0.45;
        let r = Math.round(12 + g * 18);
        let gr = Math.round(20 + g * 28);
        let b = Math.round(38 + g * 32);

        if (inShield) {
          // Emerald shield gradient
          const sg = (ny + 0.7) / 1.5;
          r = Math.round(16 - sg * 6);
          gr = Math.round(196 - sg * 42);
          b = Math.round(138 - sg * 24);
        }
        if (inCheck) {
          r = 248;
          gr = 250;
          b = 252;
        }

        buf[idx] = r;
        buf[idx + 1] = gr;
        buf[idx + 2] = b;
        buf[idx + 3] = 255;
      }
    }
  }
  return encodePNG(size, size, buf);
}

const extImagesDir = path.join(rootDir, "SafariWebExtension", "Resources", "images");
fs.mkdirSync(extImagesDir, { recursive: true });

for (const size of [48, 96, 128, 256]) {
  fs.writeFileSync(path.join(extImagesDir, `icon-${size}.png`), renderIcon(size, false));
}
for (const size of [16, 32]) {
  fs.writeFileSync(path.join(extImagesDir, `toolbar-icon-${size}.png`), renderIcon(size, true));
}

const appIconDir = path.join(
  rootDir,
  "StealthShieldApp",
  "Assets.xcassets",
  "AppIcon.appiconset"
);
fs.mkdirSync(appIconDir, { recursive: true });
fs.writeFileSync(path.join(appIconDir, "AppIcon-1024.png"), renderIcon(1024, false));

console.log("Generated Safari extension icons & 1024x1024 iOS AppIcon.");
