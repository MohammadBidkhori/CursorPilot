import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter none
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function pointInPolygon(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    const intersect = ((yi > py) !== (yj > py)) &&
      (px < (xj - xi) * (py - yi) / (yj - yi + 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function blend(rgba, idx, r, g, b, a) {
  const srcA = a;
  const dstA = rgba[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  rgba[idx] = Math.round((r * srcA + rgba[idx] * dstA * (1 - srcA)) / outA);
  rgba[idx + 1] = Math.round((g * srcA + rgba[idx + 1] * dstA * (1 - srcA)) / outA);
  rgba[idx + 2] = Math.round((b * srcA + rgba[idx + 2] * dstA * (1 - srcA)) / outA);
  rgba[idx + 3] = Math.round(outA * 255);
}

function distToRoundedRect(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const sub = 4; // 4x4 supersampling for crisp anti-aliasing
  const inv = 1 / (sub * sub);

  // Cursor arrow polygon normalized in [0, 1]
  const cursor = [
    [0.26, 0.18],
    [0.26, 0.78],
    [0.42, 0.64],
    [0.54, 0.84],
    [0.64, 0.78],
    [0.52, 0.58],
    [0.72, 0.56],
  ];

  // Sparkle dot near top-right
  const sx = 0.73;
  const sy = 0.27;
  const sr = 0.085;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let bgCov = 0;
      let borderCov = 0;
      let curCov = 0;
      let sparkCov = 0;

      for (let syi = 0; syi < sub; syi++) {
        for (let sxi = 0; sxi < sub; sxi++) {
          const u = (x + (sxi + 0.5) / sub) / size;
          const v = (y + (syi + 0.5) / sub) / size;

          const d = distToRoundedRect(u, v, 0.5, 0.5, 0.46, 0.46, 0.22);
          if (d <= 0) {
            bgCov += inv;
            if (d > -0.04) borderCov += inv;
          }
          if (pointInPolygon(u, v, cursor)) {
            curCov += inv;
          }
          const dx = Math.abs(u - sx);
          const dy = Math.abs(v - sy);
          // 4-point sparkle diamond/star
          if (Math.hypot(u - sx, v - sy) <= sr || (dx < sr * 1.45 && dy < sr * 0.28) || (dy < sr * 1.45 && dx < sr * 0.28)) {
            sparkCov += inv;
          }
        }
      }

      const idx = (y * size + x) * 4;
      if (bgCov > 0) {
        // Warm dark charcoal #1c1917
        blend(rgba, idx, 0x1c, 0x19, 0x17, bgCov);
      }
      if (borderCov > 0) {
        // Subtle warm border #3c342e
        blend(rgba, idx, 0x4a, 0x3b, 0x33, borderCov * 0.9);
      }
      if (curCov > 0) {
        // Coral-amber #d97757
        blend(rgba, idx, 0xd9, 0x77, 0x57, curCov);
      }
      if (sparkCov > 0) {
        // Cream white sparkle #fff7ed
        blend(rgba, idx, 0xff, 0xf7, 0xed, sparkCov);
      }
    }
  }

  return encodePNG(size, size, rgba);
}

const outDir = path.resolve('extension', 'icons');
fs.mkdirSync(outDir, { recursive: true });

for (const size of [16, 32, 48, 128]) {
  const png = renderIcon(size);
  const filePath = path.join(outDir, `icon${size}.png`);
  fs.writeFileSync(filePath, png);
  console.log(`Generated ${filePath} (${png.length} bytes)`);
}
