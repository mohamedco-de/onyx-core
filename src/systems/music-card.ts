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
const H = 520;
const PAD = 64;
const ART = 380;
const ACCENT = '#3b82f6';
const ACCENT_LIGHT = '#60a5fa';

const artCache = new Map<string, Image | null>();

async function artwork(url: string | null): Promise<Image | null> {
  if (!url) return null;
  if (artCache.has(url)) return artCache.get(url) ?? null;
  // lavalink hands us the 4:3 hqdefault thumb, which carries black bars; the
  // 16:9 variants of the same video look right when cropped square
  const candidates = [url];
  const youtube = url.match(/^(https:\/\/i\.ytimg\.com\/vi\/[^/]+)\//);
  if (youtube) {
    candidates.unshift(`${youtube[1]}/maxresdefault.jpg`, `${youtube[1]}/mqdefault.jpg`);
  }
  for (const candidate of candidates) {
    try {
      const response = await fetch(candidate, { signal: AbortSignal.timeout(7000) });
      if (!response.ok) continue;
      const image = await loadImage(Buffer.from(await response.arrayBuffer()));
      if (artCache.size > 60) artCache.clear();
      artCache.set(url, image);
      return image;
    } catch {
      /* try the next size */
    }
  }
  artCache.set(url, null);
  return null;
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

  const art = await artwork(input.artworkUrl);

  // 1. the cover owns the whole card: drawn to cover, a touch oversized so the
  //    frame never shows an edge, then veiled so the type always reads
  roundRect(ctx, 0, 0, W, H, 36);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#0a0d12';
  ctx.fillRect(0, 0, W, H);
  if (art) {
    const scale = Math.max(W / art.width, H / art.height) * 1.06;
    const dw = art.width * scale;
    const dh = art.height * scale;
    ctx.drawImage(art, (W - dw) / 2, (H - dh) / 2 - H * 0.04, dw, dh);
  } else {
    const fallback = ctx.createLinearGradient(0, 0, W, H);
    fallback.addColorStop(0, '#16324f');
    fallback.addColorStop(0.6, '#0e1a2a');
    fallback.addColorStop(1, '#070a0e');
    ctx.fillStyle = fallback;
    ctx.fillRect(0, 0, W, H);
    text(ctx, '\u266a', W / 2, H / 2 - 20, `700 220px "${LATIN}", "${FAMILY}"`, 'rgba(255,255,255,0.10)', 'center');
  }

  const top = ctx.createLinearGradient(0, 0, 0, H * 0.45);
  top.addColorStop(0, 'rgba(5,7,11,0.72)');
  top.addColorStop(1, 'rgba(5,7,11,0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, W, H * 0.45);

  const bottom = ctx.createLinearGradient(0, H * 0.42, 0, H);
  bottom.addColorStop(0, 'rgba(5,7,11,0)');
  bottom.addColorStop(0.45, 'rgba(5,7,11,0.72)');
  bottom.addColorStop(0.78, 'rgba(4,6,10,0.93)');
  bottom.addColorStop(1, 'rgba(3,5,8,0.99)');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, H * 0.42, W, H * 0.58);

  const side = ctx.createLinearGradient(ar ? 0 : W, 0, ar ? W : 0, H);
  side.addColorStop(0, 'rgba(4,6,10,0.55)');
  side.addColorStop(0.5, 'rgba(4,6,10,0.10)');
  side.addColorStop(1, 'rgba(4,6,10,0.0)');
  ctx.fillStyle = side;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  roundRect(ctx, 0.5, 0.5, W - 1, H - 1, 36);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const PADX = 64;
  const startSide = ar ? W - PADX : PADX;
  const endSide = ar ? PADX : W - PADX;
  const align: 'left' | 'right' = ar ? 'right' : 'left';

  text(ctx, 'ONYX CORE', ar ? PADX : W - PADX, 58, `700 14px "${LATIN}", "${FAMILY}"`, 'rgba(255,255,255,0.72)', ar ? 'left' : 'right', '6px');

  const chipLabel = input.paused ? (ar ? '\u0645\u062a\u0648\u0642\u0641 \u0645\u0624\u0642\u062a\u0627\u064b' : 'PAUSED') : ar ? '\u0634\u063a\u0627\u0644 \u0627\u0644\u0622\u0646' : 'PLAYING';
  const chipFont = `600 17px "${FAMILY}"`;
  ctx.font = chipFont;
  const chipW = ctx.measureText(chipLabel).width + 58;
  const chipX = ar ? W - PADX - chipW : PADX;
  const chipY = 36;
  roundRect(ctx, chipX, chipY, chipW, 42, 21);
  ctx.fillStyle = 'rgba(8,11,16,0.52)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();
  const dotX = ar ? chipX + chipW - 26 : chipX + 26;
  ctx.beginPath();
  ctx.arc(dotX, chipY + 21, 5, 0, Math.PI * 2);
  ctx.fillStyle = input.paused ? '#fbbf24' : '#3b82f6';
  ctx.shadowColor = input.paused ? 'rgba(251,191,36,0.9)' : 'rgba(59,130,246,0.95)';
  ctx.shadowBlur = 16;
  ctx.fill();
  ctx.shadowBlur = 0;
  text(ctx, chipLabel, ar ? chipX + chipW - 42 : chipX + 42, chipY + 22, chipFont, '#ffffff', ar ? 'right' : 'left');

  // drawn segment by segment: one joined string lets bidi shuffle the numbers
  const metaFont = `500 18px "${FAMILY}"`;
  const metaBits = [
    input.requester ? `${ar ? '\u0637\u0644\u0628\u0647\u0627' : 'Requested by'} ${input.requester}` : '',
    `${ar ? '\u062a\u0643\u0631\u0627\u0631' : 'Loop'} ${input.loop}`,
    `${ar ? '\u0627\u0644\u0635\u0648\u062a' : 'Volume'} ${input.volume}%`,
    `${ar ? '\u0628\u0627\u0644\u0642\u0627\u0626\u0645\u0629' : 'Queue'} ${input.queueLength}`,
  ].filter(Boolean);
  let metaCursor = startSide;
  metaBits.forEach((bit, index) => {
    ctx.font = metaFont;
    const bitWidth = ctx.measureText(bit).width;
    if (ar) {
      text(ctx, bit, metaCursor, H - 196, metaFont, 'rgba(255,255,255,0.62)', 'right');
      metaCursor -= bitWidth + 12;
      if (index < metaBits.length - 1) {
        text(ctx, '\u00b7', metaCursor, H - 196, metaFont, 'rgba(255,255,255,0.30)', 'right');
        metaCursor -= 18;
      }
    } else {
      text(ctx, bit, metaCursor, H - 196, metaFont, 'rgba(255,255,255,0.62)', 'left');
      metaCursor += bitWidth + 12;
      if (index < metaBits.length - 1) {
        text(ctx, '\u00b7', metaCursor, H - 196, metaFont, 'rgba(255,255,255,0.30)', 'left');
        metaCursor += 18;
      }
    }
  });

  const titleFont = `700 62px "${FAMILY}"`;
  text(ctx, fit(ctx, input.title, W - PADX * 2, titleFont), startSide, H - 140, titleFont, '#ffffff', align);
  const authorFont = `400 26px "${FAMILY}"`;
  text(ctx, fit(ctx, input.author, W - PADX * 2, authorFont), startSide, H - 92, authorFont, 'rgba(255,255,255,0.74)', align);

  const barX = PADX;
  const barW = W - PADX * 2;
  const barY = H - 56;
  const barH = 8;
  roundRect(ctx, barX, barY, barW, barH, barH / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.20)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1;
  ctx.stroke();
  const ratio = input.length > 0 ? Math.max(0, Math.min(1, input.position / input.length)) : 0;
  if (ratio > 0) {
    const fillW = Math.max(barH, barW * ratio);
    const fillX = ar ? barX + barW - fillW : barX;
    const fill = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    fill.addColorStop(0, ar ? '#bfdbfe' : '#1d4ed8');
    fill.addColorStop(1, ar ? '#1d4ed8' : '#bfdbfe');
    roundRect(ctx, fillX, barY, fillW, barH, barH / 2);
    ctx.fillStyle = fill;
    ctx.fill();
    const headX = ar ? fillX : fillX + fillW;
    ctx.beginPath();
    ctx.arc(headX, barY + barH / 2, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(191,219,254,0.95)';
    ctx.shadowBlur = 18;
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  const timeFont = `500 17px "${LATIN}", "${FAMILY}"`;
  text(ctx, clock(input.position), ar ? W - PADX : PADX, H - 26, timeFont, 'rgba(255,255,255,0.80)', align);
  text(ctx, clock(input.length), ar ? PADX : W - PADX, H - 26, timeFont, 'rgba(255,255,255,0.45)', ar ? 'left' : 'right');

  return canvas.encode('png');
}
const MUSIC_EMOJI = {
  play: { id: '1585357877160321234', name: 'onyx_play' },
  pause: { id: '1585357874710970509', name: 'onyx_pause' },
  skip: { id: '1585357882969301263', name: 'onyx_skip' },
  stop: { id: '1585357885217570906', name: 'onyx_stop' },
  loop: { id: '1585357873188306965', name: 'onyx_loop' },
  shuffle: { id: '1585357880838590476', name: 'onyx_shuffle' },
  volumeUp: { id: '1585357892452884570', name: 'onyx_volume_up' },
  volumeDown: { id: '1585357887872704633', name: 'onyx_volume_down' },
  queue: { id: '1585357879009878056', name: 'onyx_queue' },
};

/** Two rows, each button named: an icon alone never says what it does. */
export function nowPlayingRows(state: { paused: boolean; loop: 'off' | 'track' | 'queue'; lang: Lang }): ActionRowBuilder<ButtonBuilder>[] {
  const ar = state.lang === 'ar';
  const loopLabel =
    state.loop === 'track' ? (ar ? 'تكرار المقطع' : 'Track loop') : state.loop === 'queue' ? (ar ? 'تكرار القائمة' : 'Queue loop') : ar ? 'تكرار' : 'Loop';
  const first = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('onyx:mus:pause')
      .setLabel(state.paused ? (ar ? 'متابعة' : 'Resume') : ar ? 'إيقاف مؤقت' : 'Pause')
      .setEmoji(state.paused ? MUSIC_EMOJI.play : MUSIC_EMOJI.pause)
      .setStyle(state.paused ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('onyx:mus:skip').setLabel(ar ? 'تخطي' : 'Skip').setEmoji(MUSIC_EMOJI.skip).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('onyx:mus:stop').setLabel(ar ? 'إيقاف' : 'Stop').setEmoji(MUSIC_EMOJI.stop).setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('onyx:mus:loop').setLabel(loopLabel).setEmoji(MUSIC_EMOJI.loop).setStyle(ButtonStyle.Secondary),
  );
  const second = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('onyx:mus:shuffle').setLabel(ar ? 'خلط' : 'Shuffle').setEmoji(MUSIC_EMOJI.shuffle).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('onyx:mus:vol-').setLabel(ar ? 'أخفض' : 'Vol -').setEmoji(MUSIC_EMOJI.volumeDown).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('onyx:mus:vol+').setLabel(ar ? 'أعلى' : 'Vol +').setEmoji(MUSIC_EMOJI.volumeUp).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('onyx:mus:queue').setLabel(ar ? 'القائمة' : 'Queue').setEmoji(MUSIC_EMOJI.queue).setStyle(ButtonStyle.Secondary),
  );
  return [first, second];
}
