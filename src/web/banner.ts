import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

/**
 * The link-preview banner, drawn per request so the address line matches
 * whatever host and port this deployment is actually served on. Pure Node:
 * a small PNG codec plus a pre-rendered glyph sheet, so publishing the bot
 * somewhere else needs no fonts, no image tools and no build step.
 */

interface Metrics {
  size: number;
  x: number;
  y: number;
  color: [number, number, number];
  maxWidth: number;
  sheetHeight: number;
  glyphs: Record<string, { x: number; w: number; h: number; ox: number; oy: number; adv: number }>;
}

interface Raster {
  width: number;
  height: number;
  data: Buffer;
}

const ASSETS = path.join(__dirname, 'public', 'img');
const DEFAULT_HOST = 'localhost';

let base: Raster | null = null;
let sheet: Raster | null = null;
let metrics: Metrics | null = null;

/* ---------- PNG ---------- */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = -1;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type: string, body: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length, 0);
  const typed = Buffer.concat([Buffer.from(type, 'ascii'), body]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed), 0);
  return Buffer.concat([length, typed, crc]);
}

function decodePng(buf: Buffer): Raster {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a png');
  let offset = 8;
  let width = 0;
  let height = 0;
  let depth = 8;
  let colorType = 6;
  let interlace = 0;
  const idat: Buffer[] = [];

  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const body = buf.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      depth = body[8];
      colorType = body[9];
      interlace = body[12];
    } else if (type === 'IDAT') {
      idat.push(body);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }

  if (depth !== 8 || interlace !== 0) throw new Error('unsupported png');
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 0 ? 1 : 0;
  if (!channels) throw new Error('unsupported png color type');

  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = Buffer.alloc(width * height * 4);
  let prev = Buffer.alloc(stride);

  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride));
    for (let i = 0; i < stride; i += 1) {
      const a = i >= channels ? line[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      if (filter === 1) line[i] = (line[i] + a) & 0xff;
      else if (filter === 2) line[i] = (line[i] + b) & 0xff;
      else if (filter === 3) line[i] = (line[i] + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        line[i] = (line[i] + pred) & 0xff;
      }
    }
    for (let x = 0; x < width; x += 1) {
      const src = x * channels;
      const dst = (y * width + x) * 4;
      pixels[dst] = line[src];
      pixels[dst + 1] = channels >= 3 ? line[src + 1] : line[src];
      pixels[dst + 2] = channels >= 3 ? line[src + 2] : line[src];
      pixels[dst + 3] = channels === 4 ? line[src + 3] : channels === 2 ? line[src + 1] : 255;
    }
    prev = line;
  }

  return { width, height, data: pixels };
}

function encodePng(raster: Raster): Buffer {
  const { width, height, data } = raster;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------- drawing ---------- */

function load(): { base: Raster; sheet: Raster; metrics: Metrics } {
  if (!base || !sheet || !metrics) {
    base = decodePng(fs.readFileSync(path.join(ASSETS, 'og-banner-base.png')));
    sheet = decodePng(fs.readFileSync(path.join(ASSETS, 'og-glyphs.png')));
    metrics = JSON.parse(fs.readFileSync(path.join(ASSETS, 'og-banner.json'), 'utf8')) as Metrics;
  }
  return { base, sheet, metrics };
}

function blendGlyph(
  target: Raster,
  dx: number,
  dy: number,
  sheetRaster: Raster,
  sx: number,
  sw: number,
  sh: number,
  w: number,
  h: number,
  color: number[],
): void {
  // pen positions are fractional; a typed array only accepts integer indices
  const ox = Math.round(dx);
  const oy = Math.round(dy);
  for (let y = 0; y < h; y += 1) {
    const ty = oy + y;
    if (ty < 0 || ty >= target.height) continue;
    const sy = Math.min(sh - 1, Math.floor((y * sh) / h));
    for (let x = 0; x < w; x += 1) {
      const tx = ox + x;
      if (tx < 0 || tx >= target.width) continue;
      const col = Math.min(sw - 1, Math.floor((x * sw) / w));
      const alpha = sheetRaster.data[(sy * sheetRaster.width + sx + col) * 4 + 3] / 255;
      if (alpha <= 0) continue;
      const dst = (ty * target.width + tx) * 4;
      for (let c = 0; c < 3; c += 1) {
        target.data[dst + c] = Math.round(target.data[dst + c] * (1 - alpha) + color[c] * alpha);
      }
    }
  }
}

/** Clean a Host header down to something a DNS name may contain. */
export function safeHost(host: string): string {
  const trimmed = (host || '').trim().toLowerCase();
  return /^[a-z0-9.\-:[\]]{1,80}$/.test(trimmed) ? trimmed : DEFAULT_HOST;
}

const cache = new Map<string, Buffer>();
const CACHE_LIMIT = 24;

/** Draw the banner with this host's address line. Cached per host, port included. */
export function renderBanner(host: string): Buffer {
  const key = safeHost(host);
  const hit = cache.get(key);
  if (hit) return hit;

  const assets = load();
  const raster: Raster = { width: assets.base.width, height: assets.base.height, data: Buffer.from(assets.base.data) };
  const m = assets.metrics;
  const text = key;

  let total = 0;
  for (const ch of text) total += m.glyphs[ch]?.adv ?? 8;
  const scale = total > m.maxWidth ? m.maxWidth / total : 1;

  let pen = m.x;
  for (const ch of text) {
    const glyph = m.glyphs[ch];
    if (!glyph) continue;
    const w = Math.max(1, Math.round(glyph.w * scale));
    const h = Math.max(1, Math.round(glyph.h * scale));
    blendGlyph(
      raster,
      pen + Math.round(glyph.ox * scale),
      m.y + Math.round(glyph.oy * scale),
      assets.sheet,
      glyph.x,
      glyph.w,
      glyph.h,
      w,
      h,
      m.color,
    );
    pen += glyph.adv * scale;
  }

  const png = encodePng(raster);
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, png);
  return png;
}

/** The banner shipped in the repo, used when rendering fails for any reason. */
export function fallbackBanner(): Buffer {
  return fs.readFileSync(path.join(ASSETS, 'og-banner-base.png'));
}
