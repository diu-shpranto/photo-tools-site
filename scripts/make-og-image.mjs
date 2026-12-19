// Build-time OG image (1200×630 PNG) in the Y5 Space Rocket identity.
// Generated into dist/ by scripts/prerender.mjs — a PNG cannot ride the
// snapshot push, so the source of truth is this script, not a binary.
// Pure Node: hand-rolled PNG encoder (zlib deflate + CRC32) and a tiny
// 5×7 pixel font, so no image dependency is needed.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const W = 1200, H = 630;
const STONE = [7, 13, 36], INK = [238, 242, 255], VERM = [255, 122, 26];
const MUTED = [159, 192, 255], LINE = [61, 90, 168];

// 5×7 pixel glyphs, rows as bit strings. Only the letters we print.
const FONT = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  G: ['01110','10001','10000','10111','10001','10001','01111'],
  M: ['10001','11011','10101','10101','10001','10001','10001'],
  W: ['10001','10001','10001','10101','10101','11011','10001'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  X: ['10001', '01010', '00100', '00100', '00100', '01010', '10001'],
  Y: ['10001', '01010', '00100', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  '-': ['00000', '00000', '00000', '01110', '00000', '00000', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

function makeCanvas() {
  const px = new Uint8Array(W * H * 3);
  const set = (x, y, [r, g, b]) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 3;
    px[i] = r; px[i + 1] = g; px[i + 2] = b;
  };
  const rect = (x, y, w, h, c) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) set(i, j, c);
  };
  const ring = (cx, cy, r, thick, c, gapFrom, gapTo) => {
    for (let y = cy - r - thick; y <= cy + r + thick; y++) {
      for (let x = cx - r - thick; x <= cx + r + thick; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (Math.abs(d - r) > thick / 2) continue;
        const ang = Math.atan2(y - cy, x - cx);
        if (ang > gapFrom && ang < gapTo) continue; // enso opening
        set(x, y, c);
      }
    }
  };
  const text = (str, x, y, scale, c, lastCharColor) => {
    let cx = x;
    [...str].forEach((ch, idx) => {
      const glyph = FONT[ch.toUpperCase()] ?? FONT[' '];
      const col = lastCharColor && idx === str.length - 1 ? lastCharColor : c;
      glyph.forEach((row, ry) => {
        [...row].forEach((bit, rx) => {
          if (bit === '1') rect(cx + rx * scale, y + ry * scale, scale, scale, col);
        });
      });
      cx += 6 * scale;
    });
    return cx - x;
  };
  return { px, set, rect, ring, text };
}

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(px) {
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0; // filter: none
    Buffer.from(px.buffer, y * W * 3, W * 3).copy(raw, y * (1 + W * 3) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function ogImagePng() {
  const { px, rect, ring, text } = makeCanvas();
  rect(0, 0, W, H, STONE);
  rect(36, 36, W - 72, 2, LINE); rect(36, H - 38, W - 72, 2, LINE);
  rect(36, 36, 2, H - 72, LINE); rect(W - 38, 36, 2, H - 72, LINE);
  // Vermillion hanko stamp with white X.
  rect(96, 104, 92, 92, VERM);
  text('X', 96 + 26, 104 + 26, 8, STONE);
  // Wordmark — final X in vermillion, like the site logo.
  text('PHOTORESIZEX', 96, 256, 9, INK, VERM);
  rect(100, 356, 64, 5, VERM);
  text('MAKE BIG PHOTOS SMALL', 96, 396, 5, MUTED);
  text('FREE - PHOTO STAYS ON YOUR PHONE', 96, 466, 4, MUTED);
  // Enso ring with 300x300, echoing the homepage hero.
  ring(972, 300, 168, 5, INK, -0.7, 0.15);
  ring(972, 300, 132, 2, LINE, -10, -9);
  text('300', 972 - 54, 262, 6, INK);
  rect(972 - 30, 322, 60, 3, VERM);
  text('UNDER 100 KB', 972 - 108, 348, 3, MUTED);
  // Stars.
  for (const [sx, sy] of [[180,80],[420,60],[700,110],[1050,80],[90,560],[620,560],[1120,540],[820,470]])
    rect(sx, sy, 5, 5, INK);
  rect(96, 540, 420, 2, LINE);
  return encodePng(px);
}

export function writeOgImage(path) {
  writeFileSync(path, ogImagePng());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = process.argv[2] ?? 'og-image.png';
  writeOgImage(out);
  console.log('wrote', out);
}
