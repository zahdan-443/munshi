// Generates PWA PNG icons without any native image dependencies.
// Usage: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'icons');
mkdirSync(outDir, { recursive: true });

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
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

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- Design (in 512-unit space) ----
const bg = [15, 42, 67]; // deep navy
const bg2 = [21, 58, 90];
const cream = [248, 236, 208];
const amber = [242, 169, 59];

function inPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    const hit = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

function rr(x, y, x0, y0, x1, y1, r) {
  const cx = Math.max(x0 + r, Math.min(x, x1 - r));
  const cy = Math.max(y0 + r, Math.min(y, y1 - r));
  return Math.hypot(x - cx, y - cy) <= r;
}

// Letter M built from polygons (512 space)
const mLeft = [
  [146, 352],
  [146, 164],
  [186, 164],
  [256, 268],
  [326, 164],
  [366, 164],
  [366, 352],
  [328, 352],
  [328, 238],
  [256, 344],
  [184, 238],
  [184, 352],
];
// Second shape: road + amber centre line under the M
function colorAt(x, y) {
  // Background subtle vertical gradient
  const t = y / 512;
  let r = bg[0] + (bg2[0] - bg[0]) * t;
  let g = bg[1] + (bg2[1] - bg[1]) * t;
  let b = bg[2] + (bg2[2] - bg[2]) * t;
  // Faint diagonal route line
  const d = Math.abs((y - 512) - (x - 0) * 0.6);
  if (d < 2.2 && x > 30 && x < 482) {
    r = 255; g = 255; b = 255;
    const a = 0.06;
    return [r * a + (bg[0] + 0) * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a), 1];
  }
  // Amber road band at bottom
  if (rr(x, y, 128, 384, 384, 404, 10)) {
    return [...amber, 1];
  }
  // M letter
  if (inPoly(x, y, mLeft)) {
    return [...cream, 1];
  }
  return [r, g, b, 1];
}

function render(size) {
  const scale = size / 512;
  const rgba = Buffer.alloc(size * size * 4);
  const samples = size <= 192 ? 2 : 1;
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const x = (px + (sx + 0.5) / samples) / scale;
          const y = (py + (sy + 0.5) / samples) / scale;
          const [cr, cg, cb, ca] = colorAt(x, y);
          r += cr; g += cg; b += cb; a += ca;
        }
      }
      const n = samples * samples;
      const idx = (py * size + px) * 4;
      rgba[idx] = Math.round(r / n);
      rgba[idx + 1] = Math.round(g / n);
      rgba[idx + 2] = Math.round(b / n);
      rgba[idx + 3] = Math.round((a / n) * 255);
    }
  }
  return encodePng(size, size, rgba);
}

const outputs = [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['icon-maskable-512.png', 512],
  ['apple-touch-icon.png', 180],
];
for (const [name, size] of outputs) {
  writeFileSync(join(outDir, name), render(size));
  console.log(`wrote public/icons/${name} (${size}x${size})`);
}
