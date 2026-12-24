// Draws the app icon and writes the PNG sizes the manifest needs. No dependencies.
// Usage: node tools/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'icons');

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const BG = hex('#1D2433');
const TILES = [hex('#BFE0D3'), hex('#8ECDBF'), hex('#56AFB3')];
const CORAL = hex('#FF6A47');

// Signed distances, in units where the icon is 1 wide.
function sdRoundRect(px, py, cx, cy, half, r) {
  const qx = Math.abs(px - cx) - (half - r);
  const qy = Math.abs(py - cy) - (half - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(px - ax - vx * t, py - ay - vy * t);
}

// scale 1 keeps the art inside the safe circle of a maskable icon; larger fills a plain icon better.
function render(size, scale) {
  const buf = new Uint8Array(size * size * 4);
  const off = 0.203 * scale;
  const half = 0.117 * scale;
  const rad = 0.062 * scale;
  const centers = [[0.5 - off, 0.5 + off], [0.5, 0.5], [0.5 + off, 0.5 - off]];
  const lineHalf = 0.029 * scale;
  const dot = 0.058 * scale;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) / size;
      const py = (y + 0.5) / size;
      let col = BG.slice();
      const paint = (dist, c) => {
        const a = Math.max(0, Math.min(1, 0.5 - dist * size));
        if (a <= 0) return;
        col = [col[0] + (c[0] - col[0]) * a, col[1] + (c[1] - col[1]) * a, col[2] + (c[2] - col[2]) * a];
      };
      centers.forEach(([cx, cy], i) => paint(sdRoundRect(px, py, cx, cy, half, rad), TILES[i]));
      const line = Math.min(
        sdSegment(px, py, centers[0][0], centers[0][1], centers[1][0], centers[1][1]),
        sdSegment(px, py, centers[1][0], centers[1][1], centers[2][0], centers[2][1])
      );
      paint(line - lineHalf, CORAL);
      for (const [cx, cy] of centers) paint(Math.hypot(px - cx, py - cy) - dot, CORAL);
      const i = (y * size + x) * 4;
      buf[i] = Math.round(col[0]);
      buf[i + 1] = Math.round(col[1]);
      buf[i + 2] = Math.round(col[2]);
      buf[i + 3] = 255;
    }
  }
  return buf;
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size, rgba) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head[8] = 8;  // bit depth
  head[9] = 6;  // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(OUT, { recursive: true });
const jobs = [
  ['icon-192.png', 192, 1.22],
  ['icon-512.png', 512, 1.22],
  ['maskable-512.png', 512, 1.0],
  ['apple-touch-icon.png', 180, 1.18],
];
for (const [name, size, scale] of jobs) {
  writeFileSync(join(OUT, name), png(size, render(size, scale)));
  console.log(`wrote icons/${name} (${size}x${size})`);
}
