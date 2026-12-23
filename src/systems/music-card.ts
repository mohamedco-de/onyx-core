import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts, loadImage, type Image } from '@napi-rs/canvas';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import type { Lang } from '../i18n';
import { drawWavePlate } from './card-plate';

/* The now-playing card: artwork on one side, the track and a live progress bar
   on the other, drawn rather than embedded so the message reads as one plate
   instead of an embed with a thumbnail stuck in the corner. */

const FONT_DIR = path.join(__dirname, '..', 'web', 'public', 'fonts');
const FAMILY = 'Onyx Music';
const LATIN = 'Onyx Music Latin';

let fontsReady = false;
function registerFonts(): void {
  if (fontsReady) return;
  for (const file of ['IBMPlexSansArabic-Regular.ttf', 'IBMPlexSansArabic-Medium.ttf', 'IBMPlexSansArabic-SemiBold.ttf', 'IBMPlexSansArabic-Bold.ttf']) {
    const full = path.join(FONT_DIR, file);
    if (fs.existsSync(full)) GlobalFonts.registerFromPath(full, FAMILY);
  }
  for (const file of ['SpaceGrotesk-700.woff2', 'SpaceGrotesk-600.woff2']) {
    const full = path.join(FONT_DIR, file);
    if (fs.existsSync(full)) {
      try {
        GlobalFonts.registerFromPath(full, LATIN);
      } catch {
        /* falls back to the Arabic face */
      }
    }
  }
  fontsReady = true;
}

const W = 1440;
const H = 440;
const PAD = 52;
const ART = 336;
const ACCENT = '#3b82f6';
const ACCENT_LIGHT = '#60a5fa';

const artCache = new Map<string, Image | null>();

async function artwork(url: string | null): Promise<Image | null> {
  if (!url) return null;
  if (artCache.has(url)) return artCache.get(url) ?? null;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw new Error('artwork failed');
    const image = await loadImage(Buffer.from(await response.arrayBuffer()));
    if (artCache.size > 60) artCache.clear();
    artCache.set(url, image);
    return image;
  } catch {
    artCache.set(url, null);
    return null;
  }
}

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
  align: 'left' | 'right' | 'center' = 'left',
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

function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number): string => String(value).padStart(2, '0');
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

export interface NowPlayingInput {
  lang: Lang;
  /** overrides the "now playing" kicker, e.g. when the track was only queued */
  label?: string;
  title: string;
  author: string;
  artworkUrl: string | null;
  position: number;
  length: number;
  paused: boolean;
  loop: 'off' | 'track' | 'queue';
  volume: number;
  queueLength: number;
  requester: string | null;
}

export async function renderNowPlayingCard(input: NowPlayingInput): Promise<Buffer> {
  registerFonts();
  const ar = input.lang === 'ar';
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // graphite plate, with the accent only as a soft glow behind the artwork
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#141922');
  bg.addColorStop(0.55, '#0d1118');
  bg.addColorStop(1, '#07090d');
  roundRect(ctx, 0, 0, W, H, 40);
  ctx.fillStyle = bg;
  ctx.fill();

  const artX = ar ? W - PAD - ART : PAD;
  const artY = (H - ART) / 2;

  ctx.save();
  roundRect(ctx, 0, 0, W, H, 40);
  ctx.clip();
  const glow = ctx.createRadialGradient(artX + ART / 2, artY + ART / 2, 40, artX + ART / 2, artY + ART / 2, 520);
  glow.addColorStop(0, 'rgba(59,130,246,0.20)');
  glow.addColorStop(1, 'rgba(59,130,246,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  const rule = ctx.createLinearGradient(0, 0, W, 0);
  rule.addColorStop(0, 'rgba(59,130,246,0)');
  rule.addColorStop(0.5, 'rgba(96,165,250,0.55)');
  rule.addColorStop(1, 'rgba(59,130,246,0)');
  ctx.fillStyle = rule;
  ctx.fillRect(0, 0, W, 2);
  ctx.restore();

  roundRect(ctx, 0.5, 0.5, W - 1, H - 1, 40);
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const art = await artwork(input.artworkUrl);
  ctx.save();
  roundRect(ctx, artX, artY, ART, ART, 26);
  ctx.clip();
  if (art) {
    const scale = Math.max(ART / art.width, ART / art.height);
    const dw = art.width * scale;
    const dh = art.height * scale;
    ctx.drawImage(art, artX + (ART - dw) / 2, artY + (ART - dh) / 2, dw, dh);
  } else {
    const fallback = ctx.createLinearGradient(artX, artY, artX + ART, artY + ART);
    fallback.addColorStop(0, '#1b2b44');
    fallback.addColorStop(1, '#0c131d');
    ctx.fillStyle = fallback;
    ctx.fillRect(artX, artY, ART, ART);
    text(ctx, '\u266a', artX + ART / 2, artY + ART / 2, `700 128px "${LATIN}", "${FAMILY}"`, 'rgba(255,255,255,0.22)', 'center');
  }
  ctx.restore();
  roundRect(ctx, artX, artY, ART, ART, 26);
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const align: 'left' | 'right' = ar ? 'right' : 'left';
  const textLeft = ar ? PAD : PAD + ART + 56;
  const textRight = ar ? W - PAD - ART - 56 : W - PAD;
  const barX = textLeft;
  const barW = textRight - textLeft;
  const startSide = ar ? textRight : textLeft;
  const endSide = ar ? textLeft : textRight;

  const kickerY = artY + 30;
  const kickerFont = `700 17px "${FAMILY}"`;
  const kicker = input.label ?? (ar ? '\u0634\u063a\u0627\u0644 \u0627\u0644\u0622\u0646' : 'NOW PLAYING');
  const kickerWidth = text(ctx, kicker, startSide, kickerY, kickerFont, ACCENT_LIGHT, align, '5px');

  if (input.paused) {
    // the pill sits beside the kicker, never on top of it
    const pill = ar ? '\u0645\u062a\u0648\u0642\u0641 \u0645\u0624\u0642\u062a\u0627\u064b' : 'PAUSED';
    const font = `600 17px "${FAMILY}"`;
    ctx.font = font;
    const pw = ctx.measureText(pill).width + 32;
    const px = ar ? startSide - kickerWidth - 18 - pw : startSide + kickerWidth + 18;
    roundRect(ctx, px, kickerY - 19, pw, 36, 18);
    ctx.fillStyle = 'rgba(251,191,36,0.14)';
    ctx.fill();
    text(ctx, pill, px + pw / 2, kickerY - 1, font, '#fbbf24', 'center');
  }

  const titleFont = `700 46px "${FAMILY}"`;
  text(ctx, fit(ctx, input.title, barW, titleFont), startSide, artY + 92, titleFont, '#ffffff', align);
  const authorFont = `400 23px "${FAMILY}"`;
  text(ctx, fit(ctx, input.author, barW, authorFont), startSide, artY + 140, authorFont, 'rgba(255,255,255,0.52)', align);

  const barY = artY + 198;
  const barH = 6;
  roundRect(ctx, barX, barY, barW, barH, barH / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.fill();
  const ratio = input.length > 0 ? Math.max(0, Math.min(1, input.position / input.length)) : 0;
  if (ratio > 0) {
    const fillW = Math.max(barH, barW * ratio);
    const fillX = ar ? barX + barW - fillW : barX;
    const fill = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    fill.addColorStop(0, ar ? ACCENT_LIGHT : '#2563eb');
    fill.addColorStop(1, ar ? '#2563eb' : ACCENT_LIGHT);
    roundRect(ctx, fillX, barY, fillW, barH, barH / 2);
    ctx.fillStyle = fill;
    ctx.fill();
    const headX = ar ? fillX : fillX + fillW;
    ctx.beginPath();
    ctx.arc(headX, barY + barH / 2, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(96,165,250,0.85)';
    ctx.shadowBlur = 16;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  const timeFont = `500 20px "${LATIN}", "${FAMILY}"`;
  text(ctx, clock(input.position), startSide, barY + 40, timeFont, 'rgba(255,255,255,0.68)', align);
  text(ctx, clock(input.length), endSide, barY + 40, timeFont, 'rgba(255,255,255,0.36)', ar ? 'left' : 'right');

  // meta line, words only: the loaded face carries no colour emoji glyphs
  const metaFont = `500 20px "${FAMILY}"`;
  const bits = [
    input.requester ? `${ar ? '\u0637\u0644\u0628\u0647\u0627' : 'Requested by'} ${input.requester}` : '',
    `${ar ? '\u062a\u0643\u0631\u0627\u0631' : 'Loop'} ${input.loop}`,
    `${ar ? '\u0627\u0644\u0635\u0648\u062a' : 'Volume'} ${input.volume}%`,
    `${ar ? '\u0628\u0627\u0644\u0642\u0627\u0626\u0645\u0629' : 'Queue'} ${input.queueLength}`,
  ].filter(Boolean);
  let cursor = startSide;
  for (const bit of bits) {
    ctx.font = metaFont;
    const width = ctx.measureText(bit).width;
    if (ar) {
      text(ctx, bit, cursor, artY + 300, metaFont, 'rgba(255,255,255,0.45)', 'right');
      cursor -= width + 30;
    } else {
      text(ctx, bit, cursor, artY + 300, metaFont, 'rgba(255,255,255,0.45)', 'left');
      cursor += width + 30;
    }
  }

  text(ctx, 'ONYX CORE \u00b7 MUSIC', ar ? PAD : W - PAD, H - 26, `700 12px "${LATIN}", "${FAMILY}"`, 'rgba(255,255,255,0.20)', ar ? 'left' : 'right', '4px');

  return canvas.encode('png');
}
export function nowPlayingRows(state: { paused: boolean; loop: 'off' | 'track' | 'queue' }): ActionRowBuilder<ButtonBuilder>[] {
  const loopIcon = state.loop === 'track' ? '🔂' : state.loop === 'queue' ? '🔁' : '➡️';
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('onyx:mus:pause')
      .setEmoji(state.paused ? '▶️' : '⏸️')
      .setStyle(state.paused ? ButtonStyle.Success : ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('onyx:mus:skip').setEmoji('⏭️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('onyx:mus:stop').setEmoji('⏹️').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('onyx:mus:loop').setEmoji(loopIcon).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('onyx:mus:shuffle').setEmoji('🔀').setStyle(ButtonStyle.Secondary),
  );
  const second = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('onyx:mus:vol-').setEmoji('🔉').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('onyx:mus:vol+').setEmoji('🔊').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('onyx:mus:queue').setEmoji('📜').setStyle(ButtonStyle.Secondary),
  );
  return [row, second];
}
