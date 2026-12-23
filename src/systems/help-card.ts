import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts, loadImage, type Image } from '@napi-rs/canvas';
import type { Lang } from '../i18n';

/* /help as a card: a side index of the categories on the right, the active
   category's commands as numbered rows on the left. The select menu under the
   card swaps the index highlight and renumbers the rows. */

const FONT_DIR = path.join(__dirname, '..', 'web', 'public', 'fonts');
const FAMILY = 'Onyx Help';
const LATIN = 'Onyx Help Latin';

let fontsReady = false;
function registerFonts(): void {
  if (fontsReady) return;
  for (const file of ['IBMPlexSansArabic-Regular.ttf', 'IBMPlexSansArabic-Medium.ttf', 'IBMPlexSansArabic-SemiBold.ttf', 'IBMPlexSansArabic-Bold.ttf']) {
    const full = path.join(FONT_DIR, file);
    if (fs.existsSync(full)) GlobalFonts.registerFromPath(full, FAMILY);
  }
  const latin = path.join(FONT_DIR, 'SpaceGrotesk-700.woff2');
  if (fs.existsSync(latin)) {
    try {
      GlobalFonts.registerFromPath(latin, LATIN);
    } catch {
      /* falls back to the Arabic face */
    }
  }
  fontsReady = true;
}

export interface HelpRow {
  name: string;
  description: string;
  subcommands: string[];
}

export interface HelpGroup {
  key: string;
  label: string;
  rows: HelpRow[];
}

const W = 1800;
const H = 750;
const RAIL = 380;
const ACCENT = '#3b82f6';
const ACCENT_LIGHT = '#60a5fa';

const cache = new Map<string, Image | null>();

async function load(key: string, loader: () => Promise<Buffer>): Promise<Image | null> {
  if (cache.has(key)) return cache.get(key) ?? null;
  try {
    const image = await loadImage(await loader());
    cache.set(key, image);
    return image;
  } catch {
    cache.set(key, null);
    return null;
  }
}

const appEmoji = (id: string): Promise<Image | null> =>
  load(`app:${id}`, async () => {
    const response = await fetch(`https://cdn.discordapp.com/emojis/${id}.png?size=128`, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('emoji fetch failed');
    return Buffer.from(await response.arrayBuffer());
  });

function roundRect(ctx: any, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(
  ctx: any,
  value: string,
  x: number,
  y: number,
  font: string,
  color: string,
  align: 'left' | 'right' | 'center' = 'right',
  spacing?: string,
): number {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (spacing !== undefined) {
    try {
      ctx.letterSpacing = spacing;
    } catch {
      /* ignore */
    }
  }
  ctx.fillText(value, x, y);
  const width = ctx.measureText(value).width;
  if (spacing !== undefined) {
    try {
      ctx.letterSpacing = '0px';
    } catch {
      /* ignore */
    }
  }
  return width;
}

function fit(ctx: any, value: string, max: number, font: string): string {
  ctx.font = font;
  if (ctx.measureText(value).width <= max) return value;
  let out = value;
  while (out.length > 4 && ctx.measureText(`${out}…`).width > max) out = out.slice(0, -1);
  return `${out}…`;
}

export async function renderHelpCard(groups: HelpGroup[], activeKey: string, lang: Lang, emojiId: string | null): Promise<Buffer> {
  registerFonts();
  const ar = lang === 'ar';
  const active = groups.find((group) => group.key === activeKey) ?? groups[0];
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#151a22');
  bg.addColorStop(1, '#090b0f');
  roundRect(ctx, 0, 0, W, H, 44);
  ctx.fillStyle = bg;
  ctx.fill();

  // side index
  ctx.fillStyle = 'rgba(255,255,255,0.028)';
  ctx.fillRect(W - RAIL, 0, RAIL, H);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(W - RAIL, 0, 2, H);

  text(ctx, 'ONYX', W - 48, 58, `700 34px "${LATIN}", "${FAMILY}"`, '#ffffff', 'right', '7px');
  text(ctx, 'CORE', W - 48, 85, `500 15px "${FAMILY}"`, 'rgba(255,255,255,0.55)', 'right', '8px');

  const mark = emojiId ? await appEmoji(emojiId) : null;
  if (mark) ctx.drawImage(mark, W - 48 - 280, 34, 58, 58);

  text(ctx, ar ? 'الأقسام' : 'categories', W - 48, 140, `500 17px "${FAMILY}"`, 'rgba(255,255,255,0.35)', 'right', '2px');

  let railY = 194;
  for (const group of groups) {
    const on = group.key === active.key;
    if (on) {
      roundRect(ctx, W - 52, railY - 22, 4, 44, 2);
      ctx.fillStyle = ACCENT;
      ctx.fill();
    }
    text(ctx, group.label, W - 72, railY, `${on ? 600 : 400} 23px "${FAMILY}"`, on ? '#ffffff' : 'rgba(255,255,255,0.55)', 'right');
    text(ctx, String(group.rows.length), W - RAIL + 34, railY, `500 15px "${LATIN}", "${FAMILY}"`, on ? ACCENT_LIGHT : 'rgba(255,255,255,0.3)', 'left');
    railY += 62;
  }

  text(ctx, 'ONYX CORE · HELP', W - 48, H - 44, `700 14px "${LATIN}", "${FAMILY}"`, 'rgba(255,255,255,0.28)', 'right', '4px');

  // the active category, big
  const RX = W - RAIL - 64;
  ctx.font = `600 56px "${FAMILY}"`;
  const titleWidth = text(ctx, active.label, RX, 96, `600 56px "${FAMILY}"`, '#ffffff', 'right');
  const countLabel = `${active.rows.length} ${ar ? 'أمر' : active.rows.length === 1 ? 'command' : 'commands'}`;
  const countFont = `500 19px "${FAMILY}"`;
  ctx.font = countFont;
  const pillWidth = Math.ceil(ctx.measureText(countLabel).width) + 44;
  roundRect(ctx, RX - titleWidth - pillWidth - 22, 68, pillWidth, 46, 23);
  ctx.fillStyle = 'rgba(59,130,246,0.16)';
  ctx.fill();
  text(ctx, countLabel, RX - titleWidth - pillWidth / 2 - 22, 92, countFont, ACCENT_LIGHT, 'center');
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(64, 148, RX - 64, 2);

  // numbered rows
  const rows = active.rows.slice(0, 9);
  let y = 196;
  rows.forEach((row, index) => {
    text(ctx, String(index + 1).padStart(2, '0'), 64, y, `500 17px "${LATIN}", "${FAMILY}"`, 'rgba(255,255,255,0.28)', 'left');
    text(ctx, `/${row.name}`, RX, y, `700 25px "${LATIN}", "${FAMILY}"`, '#ffffff', 'right');
    ctx.font = `700 25px "${LATIN}", "${FAMILY}"`;
    const nameWidth = ctx.measureText(`/${row.name}`).width;
    const descFont = `400 17px "${FAMILY}"`;
    text(ctx, fit(ctx, row.description, RX - 96 - nameWidth - 40, descFont), 96, y, descFont, 'rgba(255,255,255,0.46)', 'left');
    ctx.fillStyle = 'rgba(255,255,255,0.055)';
    ctx.fillRect(64, y + 33, RX - 64, 1);
    y += 58;
  });

  if (active.rows.length > rows.length) {
    text(ctx, `+${active.rows.length - rows.length}`, RX, H - 44, `500 17px "${FAMILY}"`, 'rgba(255,255,255,0.35)', 'right');
  }
  text(ctx, ar ? 'اختر قسماً من القائمة' : 'pick a category below', 64, H - 44, `400 17px "${FAMILY}"`, 'rgba(255,255,255,0.32)', 'left');

  return canvas.encode('png');
}
