// Draws the app icons (a crayon loop on paper) as PNG files without any image library.
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const OUT = 'public/icons';
const PAPER = [255, 253, 248];
const FILL = [232, 69, 60];
const INK = [42, 39, 51];

function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      raw[o + 3] = a;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// The loop: a slightly squashed circle whose stroke overshoots into a tail.
function shape(u, v, scale) {
  const cx = 0.47;
  const cy = 0.48;
  const rx = 0.25 * scale;
  const ry = 0.23 * scale;
  const dx = (u - cx) / rx;
  const dy = (v - cy) / ry;
  const r = Math.hypot(dx, dy);
  const inside = r < 1;
  const ringDist = Math.abs(r - 1) * Math.min(rx, ry);
  // Tail from the lower right of the loop out toward the corner.
  const ax = cx + rx * 0.62;
  const ay = cy + ry * 0.78;
  const bx = cx + 0.33 * scale;
  const by = cy + 0.33 * scale;
  const t = Math.max(0, Math.min(1, ((u - ax) * (bx - ax) + (v - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
  const tailDist = Math.hypot(u - (ax + t * (bx - ax)), v - (ay + t * (by - ay)));
  return { inside, line: Math.min(ringDist, tailDist) };
}

function mix(a, b, t) {
  return a.map((x, i) => Math.round(x + (b[i] - x) * t));
}

function iconPixel(size, scale, transparent = false) {
  const SS = 4;
  return (x, y) => {
    let acc = [0, 0, 0];
    let alpha = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const u = (x + (sx + 0.5) / SS) / size;
        const v = (y + (sy + 0.5) / SS) / size;
        const { inside, line } = shape(u, v, scale);
        let c = PAPER;
        let a = transparent ? 0 : 1;
        if (inside) {
          c = mix(PAPER, FILL, 0.45);
          a = transparent ? 0 : 1;
        }
        if (line < 0.028 * scale) {
          c = transparent ? [255, 255, 255] : FILL;
          a = 1;
        } else if (line < 0.036 * scale && !transparent) {
          c = mix(c, INK, 0.25);
        }
        acc = acc.map((s, i) => s + c[i] * a);
        alpha += a;
      }
    }
    const n = SS * SS;
    return alpha ? [...acc.map((s) => Math.round(s / alpha)), Math.round((alpha / n) * 255)] : [0, 0, 0, 0];
  };
}

mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/icon-192.png`, png(192, iconPixel(192, 1)));
writeFileSync(`${OUT}/icon-512.png`, png(512, iconPixel(512, 1)));
writeFileSync(`${OUT}/apple-touch-icon.png`, png(180, iconPixel(180, 1)));
// Maskable icons keep the art inside the central safe zone.
writeFileSync(`${OUT}/icon-maskable-512.png`, png(512, iconPixel(512, 0.78)));
// Android shows the badge as a white silhouette.
writeFileSync(`${OUT}/badge-72.png`, png(72, iconPixel(72, 1.15, true)));
writeFileSync(
  `${OUT}/icon.svg`,
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="#fffdf8"/>
  <ellipse cx="30" cy="31" rx="16" ry="14.5" fill="#e8453c" fill-opacity=".45" stroke="#e8453c" stroke-width="3.6"/>
  <path d="M40 41.5 51 52" stroke="#e8453c" stroke-width="3.6" stroke-linecap="round"/>
</svg>
`,
);
console.log(`icons written to ${OUT}`);
