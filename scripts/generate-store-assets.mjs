import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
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
  ihdr[8] = 8;
  ihdr[9] = 6;

  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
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
  const sa = Math.max(0, Math.min(1, a));
  const da = rgba[idx + 3] / 255;
  const oa = sa + da * (1 - sa);
  if (oa <= 0) return;
  rgba[idx] = Math.round((r * sa + rgba[idx] * da * (1 - sa)) / oa);
  rgba[idx + 1] = Math.round((g * sa + rgba[idx + 1] * da * (1 - sa)) / oa);
  rgba[idx + 2] = Math.round((b * sa + rgba[idx + 2] * da * (1 - sa)) / oa);
  rgba[idx + 3] = Math.round(oa * 255);
}

function renderPromo(width, height) {
  const rgba = Buffer.alloc(width * height * 4);
  const minDim = Math.min(width, height);
  const cx = width * 0.5;
  const cy = height * 0.5;

  // Cursor arrow centered around emblem
  const emSize = minDim * 0.44;
  const ox = cx - emSize * 0.5;
  const oy = cy - emSize * 0.5;
  const cursor = [
    [ox + emSize * 0.24, oy + emSize * 0.16],
    [ox + emSize * 0.24, oy + emSize * 0.80],
    [ox + emSize * 0.42, oy + emSize * 0.65],
    [ox + emSize * 0.55, oy + emSize * 0.86],
    [ox + emSize * 0.66, oy + emSize * 0.80],
    [ox + emSize * 0.53, oy + emSize * 0.59],
    [ox + emSize * 0.74, oy + emSize * 0.56],
  ];

  const sx = ox + emSize * 0.74;
  const sy = oy + emSize * 0.26;
  const sr = emSize * 0.085;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const dx = (x - cx) / (width * 0.65);
      const dy = (y - cy) / (height * 0.65);
      const radial = Math.hypot(dx, dy);

      // Warm charcoal gradient #262624 -> #1a1918
      const baseR = Math.round(38 - radial * 14);
      const baseG = Math.round(37 - radial * 13);
      const baseB = Math.round(35 - radial * 12);
      rgba[idx] = Math.max(0, baseR);
      rgba[idx + 1] = Math.max(0, baseG);
      rgba[idx + 2] = Math.max(0, baseB);
      rgba[idx + 3] = 255;

      // Soft terracotta glow behind emblem
      const glowD = Math.hypot(x - cx, y - cy) / (minDim * 0.46);
      if (glowD < 1.2) {
        const ga = Math.pow(Math.max(0, 1 - glowD / 1.2), 2.2) * 0.34;
        blend(rgba, idx, 0xd9, 0x77, 0x57, ga);
      }

      // Subtle concentric rings
      const dist = Math.hypot(x - cx, y - cy);
      if (Math.abs(dist - minDim * 0.32) < 1.1 || Math.abs(dist - minDim * 0.43) < 0.8) {
        blend(rgba, idx, 0xd9, 0x77, 0x57, 0.22);
      }

      // Subtle dot grid
      if (x % 32 === 0 && y % 32 === 0) {
        blend(rgba, idx, 0xff, 0xff, 0xff, 0.06);
      }

      // Rounded card emblem behind cursor
      const hw = emSize * 0.56;
      const hh = emSize * 0.56;
      const rr = emSize * 0.22;
      const qx = Math.abs(x - cx) - hw + rr;
      const qy = Math.abs(y - cy) - hh + rr;
      const sd = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rr;
      if (sd <= 0) {
        blend(rgba, idx, 0x2f, 0x2e, 0x2b, 0.94);
        if (sd > -2.2) blend(rgba, idx, 0xd9, 0x77, 0x57, 0.55);
      }

      // Cursor arrow
      if (pointInPolygon(x, y, cursor)) {
        blend(rgba, idx, 0xd9, 0x77, 0x57, 1);
      }

      // Sparkle star
      const sdx = Math.abs(x - sx);
      const sdy = Math.abs(y - sy);
      if (Math.hypot(x - sx, y - sy) <= sr || (sdx < sr * 1.55 && sdy < sr * 0.28) || (sdy < sr * 1.55 && sdx < sr * 0.28)) {
        blend(rgba, idx, 0xff, 0xf7, 0xed, 1);
      }
    }
  }

  return encodePNG(width, height, rgba);
}

const outDir = path.resolve('store');
fs.mkdirSync(outDir, { recursive: true });

for (const [name, w, h] of [
  ['promo-small-440x280.png', 440, 280],
  ['promo-marquee-1400x560.png', 1400, 560],
]) {
  const png = renderPromo(w, h);
  const out = path.join(outDir, name);
  fs.writeFileSync(out, png);
  console.log(`Generated ${out} (${png.length} bytes, ${w}x${h})`);
}
