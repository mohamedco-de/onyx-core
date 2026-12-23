import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts, loadImage, type Image } from '@napi-rs/canvas';
import type { Lang } from '../i18n';
import { drawWavePlate } from './card-plate';

/* /help as a card: one plate per category, the commands listed on the right, and
   a select menu that swaps the plate. Same lockup as the other Onyx cards. */

const FONT_DIR = path.join(__dirname, '..', 'web', 'public', 'fonts');
const BADGE_DIR = path.join(__dirname, '..', 'web', 'public', 'badges');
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

const W = 1661;
const H = 692;
const SCALE = 1800 / W;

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

function cover(ctx: any, image: Image, x: number, y: number, w: number, h: number): void {
  const scale = Math.max(w / image.width, h / image.height);
  ctx.drawImage(image, x + (w - image.width * scale) / 2, y + (h - image.height * scale) / 2, image.width * scale, image.height * scale);
}

function text(ctx: any, value: string, x: number, y: number, font: string, color: string, align: 'left' | 'right' | 'center' = 'right', spacing?: string): number {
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

const trim = (value: string, max: number): string => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

export async function renderHelpCard(groups: HelpGroup[], activeKey: string, lang: Lang, emojiId: string | null): Promise<Buffer> {
  registerFonts();
  const ar = lang === 'ar';
  const active = groups.find((group) => group.key === activeKey) ?? groups[0];
  const canvas = createCanvas(1800, Math.round(H * SCALE));
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#191d24');
  bg.addColorStop(1, '#0b0d11');
  roundRect(ctx, 0, 0, W, H, 46);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.save();
  roundRect(ctx, 0, 0, W, H, 46);
  ctx.clip();
  const glow = ctx.createRadialGradient(W * 0.75, 0, 20, W * 0.75, 0, 520);
  glow.addColorStop(0, 'rgba(90,140,255,0.10)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // left plate
  ctx.save();
  roundRect(ctx, 25, 25, 609, 642, 30);
  ctx.clip();
  drawWavePlate(ctx, 25, 25, 609, 642);
  const shade = ctx.createLinearGradient(0, 25, 0, 667);
  shade.addColorStop(0, 'rgba(6,8,12,0.18)');
  shade.addColorStop(0.55, 'rgba(6,8,12,0.12)');
  shade.addColorStop(1, 'rgba(6,8,12,0.6)');
  ctx.fillStyle = shade;
  ctx.fillRect(25, 25, 609, 642);
  ctx.restore();

  text(ctx, 'ONYX', 58, 78, `700 40px "${LATIN}", "${FAMILY}"`, '#ffffff', 'left', '7px');
  text(ctx, 'CORE', 58, 112, `500 19px "${FAMILY}"`, 'rgba(255,255,255,0.6)', 'left', '9px');

  const mark = emojiId ? await appEmoji(emojiId) : null;
  if (mark) {
    ctx.save();
    ctx.globalAlpha = 0.95;
    ctx.drawImage(mark, 520, 56, 84, 84);
    ctx.restore();
  }

  roundRect(ctx, 25, 25, 609, 642, 30);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.stroke();

  // active category, big, and the others dimmed underneath
  ctx.save();
  if (ar) ctx.direction = 'rtl';
  text(ctx, active.label, 589, 300, `600 64px "${FAMILY}"`, '#ffffff', 'right');
  ctx.restore();
  text(ctx, `${active.rows.length} ${ar ? 'أمر' : 'commands'}`, 589, 352, `500 22px "${FAMILY}"`, '#9fb0c8', 'right');

  let chipY = 410;
  for (const group of groups) {
    if (group.key === active.key) continue;
    ctx.save();
    if (ar) ctx.direction = 'rtl';
    text(ctx, group.label, 589, chipY, `400 24px "${FAMILY}"`, 'rgba(255,255,255,0.42)', 'right');
    ctx.restore();
    chipY += 40;
  }

  // right: the commands
  text(ctx, ar ? 'أوامر القسم' : 'commands', 712, 88, `500 20px "${FAMILY}"`, '#6c7480', 'left');
  text(ctx, 'ONYX CORE · HELP', 1589, 88, `700 18px "${LATIN}"`, '#5b8def', 'right', '5px');
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(712, 116, 876, 2);

  const rows = active.rows.slice(0, 9);
  let y = 168;
  for (const row of rows) {
    text(ctx, `/${row.name}`, 712, y, `700 27px "${LATIN}", "${FAMILY}"`, '#ffffff', 'left');
    const subs = row.subcommands.length ? ` · ${row.subcommands.join(' / ')}` : '';
    ctx.save();
    if (ar) ctx.direction = 'rtl';
    text(ctx, trim(row.description, 68), 1589, y, `400 21px "${FAMILY}"`, '#a8b2c2', 'right');
    ctx.restore();
    if (subs) {
      text(ctx, trim(subs, 70), 1589, y + 26, `400 17px "${LATIN}", "${FAMILY}"`, '#5f6875', 'right');
    }
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(712, y + 46, 876, 1);
    y += 56;
  }
  if (active.rows.length > rows.length) {
    text(ctx, `+${active.rows.length - rows.length}`, 1589, y, `500 20px "${FAMILY}"`, '#6c7480', 'right');
  }

  text(ctx, ar ? 'اختر قسم من القائمة' : 'pick a category below', 712, 655, `400 19px "${FAMILY}"`, '#5d6470', 'left');

  return canvas.encode('png');
}
