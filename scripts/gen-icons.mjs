// Dependency-free PNG icon generator for Compost.
// Renders a warm dark tile with a serif "C" at 192 and 512, supersampled for crisp edges.
import zlib from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, "..", "public");
mkdirSync(OUT, { recursive: true });

const BG = [0x17, 0x12, 0x09]; // #171209 warm dark
const ACCENT = [0xd6, 0xa1, 0x54]; // #d6a154

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}
function encodePNG(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  // filter byte 0 per scanline
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

function renderC(size) {
  const s = 4; // supersample factor
  const W = size * s;
  const big = Buffer.alloc(W * W * 4);
  const cx = W / 2;
  const cy = W / 2;
  const R = W * 0.34; // outer radius of the C
  const thick = W * 0.115; // stroke thickness
  const r = R - thick;
  const mr = (R + r) / 2;
  const gap = 0.62; // half-angle of the opening (radians) on the right
  const serifR = thick * 0.62;

  // terminal centers (ends of the arc), where we add serif flares
  const tTop = { x: cx + mr * Math.cos(gap), y: cy - mr * Math.sin(gap) };
  const tBot = { x: cx + mr * Math.cos(gap), y: cy + mr * Math.sin(gap) };

  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      let inC = false;
      if (dist >= r && dist <= R) {
        const ang = Math.atan2(dy, dx); // -pi..pi, 0 = right
        if (Math.abs(ang) > gap) inC = true; // carve the right-side opening
      }
      // serif flares at the two terminals
      if (!inC) {
        if (Math.hypot(x - tTop.x, y - tTop.y) <= serifR) inC = true;
        else if (Math.hypot(x - tBot.x, y - tBot.y) <= serifR) inC = true;
      }
      const i = (y * W + x) * 4;
      const col = inC ? ACCENT : BG;
      big[i] = col[0];
      big[i + 1] = col[1];
      big[i + 2] = col[2];
      big[i + 3] = 255;
    }
  }

  // downsample s*s -> 1 (box filter for anti-aliasing)
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rr = 0, gg = 0, bb = 0;
      for (let yy = 0; yy < s; yy++) {
        for (let xx = 0; xx < s; xx++) {
          const i = ((y * s + yy) * W + (x * s + xx)) * 4;
          rr += big[i];
          gg += big[i + 1];
          bb += big[i + 2];
        }
      }
      const n = s * s;
      const o = (y * size + x) * 4;
      out[o] = Math.round(rr / n);
      out[o + 1] = Math.round(gg / n);
      out[o + 2] = Math.round(bb / n);
      out[o + 3] = 255;
    }
  }
  return out;
}

for (const size of [192, 512]) {
  const png = encodePNG(size, size, renderC(size));
  writeFileSync(join(OUT, `icon-${size}.png`), png);
  console.log(`wrote icon-${size}.png (${png.length} bytes)`);
}
