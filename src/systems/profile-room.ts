import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts, loadImage, type Image } from '@napi-rs/canvas';
import type { GuildMember, Message } from 'discord.js';
import config from '../config';
import type { SystemsContext } from './context';
import { lookupAccount } from './selfbot';
import type { Lang } from '../i18n';

/* The profile room: a channel the owner picks, where a plain-text trigger
   draws a card for whoever typed it. No slash commands, no embeds — one canvas
   image per request, in the bot's own identity. */

const FONT_DIR = path.join(__dirname, '..', 'web', 'public', 'fonts');
const BADGE_DIR = path.join(__dirname, '..', 'web', 'public', 'badges');
const FAMILY = 'Onyx Profile';

let fontsReady = false;
function registerFonts(): void {
  if (fontsReady) return;
  for (const file of [
    'IBMPlexSansArabic-Regular.ttf',
    'IBMPlexSansArabic-Medium.ttf',
    'IBMPlexSansArabic-SemiBold.ttf',
    'IBMPlexSansArabic-Bold.ttf',
  ]) {
    const full = path.join(FONT_DIR, file);
    if (fs.existsSync(full)) GlobalFonts.registerFromPath(full, FAMILY);
  }
  fontsReady = true;
}

export type ProfileKind = 'voice' | 'games' | 'stream' | 'age' | 'badges';

export const PROFILE_TRIGGERS: Record<string, ProfileKind> = {
  '-ساعات': 'voice',
  '-العاب': 'games',
  '-ألعاب': 'games',
  '-بث': 'stream',
  '-عمر': 'age',
  '-شاراتي': 'badges',
};

export const TRIGGER_LIST = Object.keys(PROFILE_TRIGGERS);

/* ---------------------------------------------------------------- badges */

type BadgeDef = { file: string; label: string; flag?: number };

const BADGES: BadgeDef[] = [
  { file: 'staff', label: 'Discord Staff', flag: 1 << 0 },
  { file: 'partnered_server_owner', label: 'Partner', flag: 1 << 1 },
  { file: 'hypesquad_events', label: 'HypeSquad Events', flag: 1 << 2 },
  { file: 'bug_hunter_level_1', label: 'Bug Hunter', flag: 1 << 3 },
  { file: 'hypesquad_bravery', label: 'Bravery', flag: 1 << 6 },
  { file: 'hypesquad_brilliance', label: 'Brilliance', flag: 1 << 7 },
  { file: 'hypesquad_balance', label: 'Balance', flag: 1 << 8 },
  { file: 'early_supporter', label: 'Early Supporter', flag: 1 << 9 },
  { file: 'bug_hunter_level_2', label: 'Bug Hunter Gold', flag: 1 << 14 },
  { file: 'early_verified_developer', label: 'Verified Dev', flag: 1 << 17 },
  { file: 'certified_moderator', label: 'Mod Alumni', flag: 1 << 18 },
  { file: 'active_developer', label: 'Active Dev', flag: 1 << 22 },
  { file: 'nitro', label: 'Nitro' },
  { file: 'boosting_1_months', label: 'Booster' },
  { file: 'boosting_3_months', label: '3 months' },
  { file: 'boosting_6_months', label: '6 months' },
  { file: 'boosting_9_months', label: '9 months' },
  { file: 'boosting_12_months', label: '1 year' },
  { file: 'boosting_24_months', label: '2 years' },
];

const imageCache = new Map<string, Image | null>();

async function badgeImage(file: string): Promise<Image | null> {
  if (imageCache.has(file)) return imageCache.get(file) ?? null;
  const full = path.join(BADGE_DIR, `${file}.png`);
  let image: Image | null = null;
  try {
    image = await loadImage(fs.readFileSync(full));
  } catch {
    image = null;
  }
  imageCache.set(file, image);
  return image;
}

const iconCache = new Map<string, Image | null>();

/** Discord serves each profile badge as a PNG keyed by its icon hash. */
async function badgeIcon(icon: string): Promise<Image | null> {
  if (iconCache.has(icon)) return iconCache.get(icon) ?? null;
  let image: Image | null = null;
  try {
    const dir = path.join(config.dataDir, 'badge-cache');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${icon}.png`);
    if (!fs.existsSync(file)) {
      const res = await fetch(`https://cdn.discordapp.com/badge-icons/${icon}.png`, { signal: AbortSignal.timeout(8000) });
      if (res.ok) fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    }
    if (fs.existsSync(file)) image = await loadImage(fs.readFileSync(file));
  } catch {
    image = null;
  }
  iconCache.set(icon, image);
  return image;
}

/* ------------------------------------------------------------------ data */

export interface ProfileData {
  kind: ProfileKind;
  name: string;
  tag: string;
  avatarUrl: string | null;
  guildName: string;
  joinedMs: number | null;
  voiceSeconds: number;
  createdMs: number;
  ageDays: number;
  nitroType: number;
  boostingSince: number | null;
  flags: number;
  games: Array<{ name: string; hours?: number }>;
  currentGame: string | null;
  stream: { name: string; url: string | null } | null;
  hidden: boolean;
  tokenDead: boolean;
  /** the badges the member really owns, straight from their profile */
  ownBadges: Array<{ id: string; label: string; icon: string | null }>;
}

const createdFromId = (id: string): number => {
  try {
    return Number((BigInt(id) >> 22n) + 1420070400000n);
  } catch {
    return 0;
  }
};

export async function collectProfile(member: GuildMember, kind: ProfileKind, voiceSeconds: number): Promise<ProfileData> {
  const createdMs = createdFromId(member.id);
  const activities = member.presence?.activities ?? [];
  const playing = activities.filter((entry) => entry.type === 0 && entry.name !== 'Custom Status');
  const streaming = activities.find((entry) => entry.type === 1) ?? null;
  const info = await lookupAccount(member.id, member.guild.id).catch(() => null);
  return {
    kind,
    name: member.displayName ?? member.user.username,
    tag: member.user.tag,
    avatarUrl: member.displayAvatarURL({ extension: 'png', size: 256 }),
    guildName: member.guild.name,
    joinedMs: member.joinedTimestamp ?? null,
    voiceSeconds,
    createdMs,
    ageDays: createdMs ? Math.floor((Date.now() - createdMs) / 86_400_000) : 0,
    nitroType: info?.state === 'ok' ? info.nitroType : 0,
    boostingSince: info?.state === 'ok' ? info.boostingSince : null,
    flags: Number(member.user.flags?.bitfield ?? 0),
    games: playing.map((entry) => ({ name: entry.name })),
    currentGame: playing[0]?.name ?? null,
    stream: streaming ? { name: streaming.name, url: (streaming as { url?: string }).url ?? null } : null,
    hidden: info?.state === 'hidden',
    tokenDead: info?.state === 'dead',
    ownBadges: info?.state === 'ok' ? info.badges : [],
  };
}

/* ---------------------------------------------------------------- render */

const W = 1000;
const H = 420;

const BLUE = '#3b82f6';
const BLUE_SOFT = '#93c5fd';
const TX = '#e9ecf2';
const DIM = '#8b94a4';
const DIM2 = '#5b6472';

const fmt = (value: number): string => value.toLocaleString('en-US');

function roundRect(ctx: ReturnType<typeof createCanvas>['getContext'] extends never ? never : any, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

async function drawOwnBadges(ctx: any, data: ProfileData, x: number, y: number, size: number, perRow: number): Promise<number> {
  let cursor = x;
  let row = 0;
  let inRow = 0;
  let drawn = 0;
  for (const badge of data.ownBadges) {
    if (!badge.icon) continue;
    const image = await badgeIcon(badge.icon);
    if (!image) continue;
    if (inRow === perRow) {
      inRow = 0;
      row += 1;
      cursor = x;
    }
    ctx.drawImage(image, cursor - size, y + row * (size + 14), size, size);
    cursor -= size + 12;
    inRow += 1;
    drawn += 1;
  }
  return drawn;
}

async function drawBadges(
  ctx: any,
  data: ProfileData,
  x: number,
  y: number,
  size: number,
  perRow: number,
  skip = 0,
): Promise<{ owned: number; next: string | null }> {
  const owned = new Set<string>();
  for (const badge of BADGES) {
    if (badge.flag && (data.flags & badge.flag) !== 0) owned.add(badge.file);
  }
  if (data.nitroType > 0) owned.add('nitro');
  if (data.boostingSince) {
    const months = Math.floor((Date.now() - data.boostingSince) / (30 * 86_400_000));
    const tier = [24, 12, 9, 6, 3, 1].find((step) => months >= step) ?? 1;
    owned.add(`boosting_${tier}_months`);
  }
  const ordered = [...BADGES].sort((a, b) => Number(owned.has(b.file)) - Number(owned.has(a.file)));
  const next = BADGES.find((badge) => !owned.has(badge.file))?.label ?? null;
  let cursor = x;
  let row = 0;
  let inRow = skip;
  let gapAfterOwned = false;
  for (const badge of ordered) {
    const image = await badgeImage(badge.file);
    if (!image) continue;
    const has = owned.has(badge.file);
    if (!has && !gapAfterOwned) {
      gapAfterOwned = true;
      cursor -= 18;
    }
    if (inRow === perRow) {
      inRow = 0;
      row += 1;
      cursor = x;
    }
    ctx.save();
    if (!has) {
      ctx.globalAlpha = 0.3;
      ctx.filter = 'grayscale(100%)';
    }
    ctx.drawImage(image, cursor - size, y + row * (size + 14), size, size);
    ctx.restore();
    cursor -= size + 12;
    inRow += 1;
  }
  return { owned: owned.size, next };
}

export async function renderProfileCard(data: ProfileData, lang: Lang): Promise<Buffer> {
  registerFonts();
  const ar = lang === 'ar';
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // graphite canvas with two soft blue fields
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0c0f14');
  bg.addColorStop(1, '#07080b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W - 120, -60, 20, W - 120, -60, 520);
  glow.addColorStop(0, 'rgba(59,130,246,0.22)');
  glow.addColorStop(1, 'rgba(59,130,246,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  const glow2 = ctx.createRadialGradient(40, H + 60, 20, 40, H + 60, 420);
  glow2.addColorStop(0, 'rgba(37,99,235,0.14)');
  glow2.addColorStop(1, 'rgba(37,99,235,0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 2;
  roundRect(ctx, 1, 1, W - 2, H - 2, 26);
  ctx.stroke();

  ctx.direction = ar ? 'rtl' : 'ltr';
  ctx.textAlign = 'right';
  const rightX = W - 44;

  // header: trigger label + server
  const label =
    data.kind === 'voice'
      ? ar ? 'ساعات الفويس' : 'Voice hours'
      : data.kind === 'games'
        ? ar ? 'الألعاب' : 'Games'
        : data.kind === 'stream'
          ? ar ? 'البث' : 'Streaming'
          : data.kind === 'age'
            ? ar ? 'عمر الحساب' : 'Account age'
            : ar ? 'الشارات' : 'Badges';
  ctx.fillStyle = BLUE_SOFT;
  ctx.font = `600 20px "${FAMILY}"`;
  ctx.fillText(label, rightX, 52);
  ctx.fillStyle = DIM2;
  ctx.font = `500 17px "${FAMILY}"`;
  ctx.fillText(data.guildName, rightX, 80);

  // avatar
  const avatarSize = 96;
  const ax = rightX - avatarSize;
  const ay = 108;
  ctx.save();
  ctx.beginPath();
  ctx.arc(ax + avatarSize / 2, ay + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = '#11151c';
  ctx.fill();
  if (data.avatarUrl) {
    try {
      const avatar = await loadImage(data.avatarUrl);
      ctx.drawImage(avatar, ax, ay, avatarSize, avatarSize);
    } catch {
      /* keep the flat circle */
    }
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(ax + avatarSize / 2, ay + avatarSize / 2, avatarSize / 2 + 2, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(59,130,246,0.55)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // name under the avatar
  ctx.textAlign = 'right';
  ctx.fillStyle = TX;
  ctx.font = `700 26px "${FAMILY}"`;
  ctx.fillText(data.name, rightX, ay + avatarSize + 42);
  ctx.fillStyle = DIM;
  ctx.font = `500 17px "${FAMILY}"`;
  ctx.fillText(data.tag, rightX, ay + avatarSize + 70);

  // the big number block on the left
  const leftX = 44;
  ctx.textAlign = 'left';
  const unit = (text: string): void => {
    ctx.fillStyle = DIM;
    ctx.font = `500 20px "${FAMILY}"`;
    ctx.fillText(text, leftX, 190);
  };
  const big = (text: string): void => {
    ctx.fillStyle = TX;
    ctx.font = `700 96px "${FAMILY}"`;
    ctx.fillText(text, leftX, 160);
  };
  const sub = (text: string): void => {
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(leftX, 214);
    ctx.lineTo(leftX + 320, 214);
    ctx.stroke();
    ctx.fillStyle = DIM2;
    ctx.font = `500 16px "${FAMILY}"`;
    ctx.fillText(text, leftX, 246);
  };

  if (data.kind === 'voice') {
    const hours = Math.floor(data.voiceSeconds / 3600);
    const minutes = Math.floor((data.voiceSeconds % 3600) / 60);
    big(fmt(hours));
    unit(ar ? 'ساعة' : 'hours');
    sub(ar ? `${minutes} دقيقة داخل الفويس` : `${minutes} minutes in voice`);
  } else if (data.kind === 'age') {
    const years = Math.floor(data.ageDays / 365);
    big(fmt(data.ageDays));
    unit(ar ? 'يوم' : 'days');
    const created = new Date(data.createdMs);
    const iso = `${created.getUTCFullYear()}-${String(created.getUTCMonth() + 1).padStart(2, '0')}-${String(created.getUTCDate()).padStart(2, '0')}`;
    sub(ar ? `أُنشئ في ${iso} · ${years} سنة` : `created ${iso} · ${years}y`);
  } else if (data.kind === 'games') {
    if (data.currentGame) {
      ctx.fillStyle = TX;
      ctx.font = `700 44px "${FAMILY}"`;
      ctx.fillText(data.currentGame.slice(0, 22), leftX, 150);
      sub(ar ? 'يلعبها الحين' : 'playing now');
    } else {
      ctx.fillStyle = TX;
      ctx.font = `700 40px "${FAMILY}"`;
      ctx.fillText(ar ? 'ما يلعب شي الحين' : 'no game right now', leftX, 150);
      sub(ar ? 'ما فيه نشاط ظاهر' : 'nothing visible');
    }
    if (data.games.length > 1) {
      ctx.fillStyle = DIM2;
      ctx.font = `500 17px "${FAMILY}"`;
      ctx.fillText(data.games.slice(1, 4).map((g) => g.name).join(' · '), leftX, 285);
    }
  } else if (data.kind === 'stream') {
    if (data.stream) {
      ctx.fillStyle = '#a855f7';
      ctx.font = `700 40px "${FAMILY}"`;
      ctx.fillText((ar ? 'يبث: ' : 'live: ') + data.stream.name.slice(0, 18), leftX, 150);
      sub(data.stream.url ?? (ar ? 'بدون رابط' : 'no link'));
    } else {
      ctx.fillStyle = TX;
      ctx.font = `700 38px "${FAMILY}"`;
      ctx.fillText(ar ? 'ما يبث الحين' : 'not streaming', leftX, 150);
      sub(ar ? 'ما فيه بث ظاهر' : 'nothing visible');
    }
  }

  // badges row for the badges card, and a compact strip for the others
  if (data.kind === 'badges') {
    await drawOwnBadges(ctx, data, W - 44, 274, 48, 9);
    ctx.textAlign = 'left';
    ctx.fillStyle = TX;
    ctx.font = `700 96px "${FAMILY}"`;
    ctx.fillText(fmt(data.ownBadges.length), leftX, 150);
    ctx.fillStyle = DIM;
    ctx.font = `500 20px "${FAMILY}"`;
    ctx.fillText(ar ? 'شارة' : 'badges', leftX, 192);
    ctx.fillStyle = DIM2;
    ctx.font = `500 17px "${FAMILY}"`;
    ctx.fillText(
      data.ownBadges.length
        ? ar
          ? 'من بروفايله في ديسكورد'
          : 'from their Discord profile'
        : ar
          ? 'ما عنده شارات'
          : 'no badges yet',
      leftX,
      246,
    );
  } else if (data.ownBadges.length) {
    await drawOwnBadges(ctx, data, W - 44, H - 108, 38, 10);
  }

  // footer mark
  ctx.textAlign = 'left';
  ctx.fillStyle = DIM2;
  ctx.font = `600 15px "${FAMILY}"`;
  ctx.fillText('ONYX CORE', leftX, H - 34);

  return canvas.encode('png');
}

/* ------------------------------------------------------------------ cache */

const cache = new Map<string, { at: number; png: Buffer }>();
const TTL = 30_000;

export async function profileCardFor(member: GuildMember, kind: ProfileKind, voiceSeconds: number, lang: Lang): Promise<Buffer> {
  const key = `${member.guild.id}:${member.id}:${kind}:${Math.floor(Date.now() / TTL)}`;
  const hit = cache.get(key);
  if (hit) return hit.png;
  const data = await collectProfile(member, kind, voiceSeconds);
  const png = await renderProfileCard(data, lang);
  cache.set(key, { at: Date.now(), png });
  if (cache.size > 200) {
    for (const [entry, value] of cache) {
      if (Date.now() - value.at > TTL * 2) cache.delete(entry);
    }
  }
  return png;
}

/* ---------------------------------------------------------------- handler */

const lastUsed = new Map<string, number>();

export async function onProfileRoomMessage(message: Message, ctx: SystemsContext): Promise<boolean> {
  if (!message.inGuild() || message.author.bot) return false;
  const room = ctx.systems.getGuild(message.guild.id).profileRoom;
  if (!room?.enabled || !room.channelId || message.channelId !== room.channelId) return false;
  const text = message.content.trim();
  const kind = PROFILE_TRIGGERS[text];
  if (!kind) return false;

  const lang: Lang = ctx.store.getGuild(message.guild.id)?.locale ?? 'en';
  const key = `${message.guild.id}:${message.author.id}`;
  const wait = (room.cooldownSeconds ?? 15) * 1000;
  const last = lastUsed.get(key) ?? 0;
  if (Date.now() - last < wait) {
    if (room.deleteTrigger) await message.delete().catch(() => undefined);
    return true;
  }
  lastUsed.set(key, Date.now());

  const member = message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
  if (!member) return false;

  const profile = ctx.systems.getProfile(message.guild.id, member.id) ?? ctx.systems.profile(message.guild.id, member.id, member.user.tag);
  const voiceSeconds = profile.voiceSeconds ?? 0;
  const png = await profileCardFor(member, kind, voiceSeconds, lang).catch(() => null);
  if (!png) return false;

  if (room.deleteTrigger) await message.delete().catch(() => undefined);
  await message.channel.send({ files: [{ attachment: png, name: `${kind}.png` }] }).catch(() => undefined);
  return true;
}

void config;


/* ------------------------------------------------------------ voice time */

const voiceSince = new Map<string, number>();

export function trackVoiceTime(
  oldState: { guild: { id: string }; id: string; channelId: string | null },
  newState: { guild: { id: string }; id: string; channelId: string | null },
  ctx: SystemsContext,
): void {
  const key = `${newState.guild.id}:${newState.id}`;
  if (!oldState.channelId && newState.channelId) {
    voiceSince.set(key, Date.now());
    return;
  }
  if (oldState.channelId && !newState.channelId) {
    const at = voiceSince.get(key);
    voiceSince.delete(key);
    if (!at) return;
    const seconds = Math.floor((Date.now() - at) / 1000);
    if (seconds < 5) return;
    const profile = ctx.systems.profile(newState.guild.id, newState.id);
    ctx.systems.patchProfile(newState.guild.id, newState.id, { voiceSeconds: (profile.voiceSeconds ?? 0) + seconds });
  }
}
