import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import type { GuildMember } from 'discord.js';
import config from '../config';
import type { SystemsContext } from './context';
import type { WelcomeConfig } from './types';

/* The welcome card. One image, drawn from the guild's own settings: a
   background the owner uploaded, the member's avatar where the owner put it,
   their name and a line of text with variables. The dashboard preview and the
   message the bot posts come from this same function, so what the owner sees
   is what the server gets. */

const FONT_DIR = path.join(__dirname, '..', 'web', 'public', 'fonts');
const FONT_FAMILY = 'Onyx Welcome';

let fontsReady = false;

function registerFonts(): void {
  if (fontsReady) return;
  const files = ['IBMPlexSansArabic-Regular.ttf', 'IBMPlexSansArabic-Medium.ttf', 'IBMPlexSansArabic-SemiBold.ttf', 'IBMPlexSansArabic-Bold.ttf'];
  for (const file of files) {
    const full = path.join(FONT_DIR, file);
    if (fs.existsSync(full)) {
      GlobalFonts.registerFromPath(full, FONT_FAMILY);
    }
  }
  fontsReady = true;
}

export function welcomeDir(): string {
  const dir = path.join(config.dataDir, 'welcome');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Every variable the owner can type in the card or the caption. */
export const WELCOME_VARS = ['{user}', '{username}', '{tag}', '{id}', '{server}', '{membercount}', '{created}', '{joined}'] as const;

export function expandVars(text: string, member: GuildMember): string {
  const isolate = (value: string): string => `\u2068${value}\u2069`;
  const guild = member.guild;
  const map: Record<string, string> = {
    '{user}': `<@${member.id}>`,
    '{username}': isolate(member.user.username),
    '{tag}': isolate(member.user.tag),
    '{id}': member.id,
    '{server}': isolate(guild.name),
    '{membercount}': String(guild.memberCount),
    '{created}': `<t:${Math.floor(member.user.createdTimestamp / 1000)}:D>`,
    '{joined}': member.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:D>` : '—',
  };
  return text.replace(/\{\w+\}/g, (token) => map[token] ?? token);
}

/** Plain text for the image: mentions and timestamps have no meaning on canvas. */
function plainVars(text: string, member: GuildMember): string {
  const guild = member.guild;
  const date = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
  const map: Record<string, string> = {
    '{user}': member.displayName,
    '{username}': member.user.username,
    '{tag}': member.user.tag,
    '{id}': member.id,
    '{server}': guild.name,
    '{membercount}': String(guild.memberCount),
    '{created}': date(member.user.createdTimestamp),
    '{joined}': member.joinedTimestamp ? date(member.joinedTimestamp) : '—',
  };
  return text.replace(/\{\w+\}/g, (token) => map[token] ?? token);
}

/* A picture fetched once stays in memory: the preview is redrawn on every
   tweak, and Discord's CDN can take many seconds from this host. A download
   that hangs is abandoned after a few seconds so the card still renders. */
const imageCache = new Map<string, Buffer>();

async function loadImageCached(source: string, timeoutMs = 4000) {
  const cached = imageCache.get(source);
  if (cached) return loadImage(cached).catch(() => null);
  const download = (async () => {
    if (/^https?:\/\//i.test(source)) {
      const res = await fetch(source);
      if (!res.ok) return null;
      return Buffer.from(await res.arrayBuffer());
    }
    return fs.promises.readFile(source);
  })();
  const bytes = await Promise.race([
    download.catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
  if (!bytes) return null;
  if (imageCache.size > 40) imageCache.clear();
  imageCache.set(source, bytes);
  return loadImage(bytes).catch(() => null);
}

async function backgroundFor(settings: WelcomeConfig): Promise<string | null> {
  const value = settings.background;
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  const local = path.join(welcomeDir(), path.basename(value));
  return fs.existsSync(local) ? local : null;
}

function alignOf(align: string): 'left' | 'center' | 'right' {
  return align === 'center' ? 'center' : align === 'right' ? 'right' : 'left';
}

export async function renderWelcome(member: GuildMember, settings: WelcomeConfig): Promise<Buffer> {
  registerFonts();
  const width = Math.max(480, Math.min(2000, settings.width || 1024));
  const height = Math.max(200, Math.min(1200, settings.height || 400));
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // background: the owner's image, cropped to fill; a deep blue fallback otherwise
  const source = await backgroundFor(settings);
  if (source) {
    const image = await loadImageCached(source);
    if (image) {
      const scale = Math.max(width / image.width, height / image.height);
      const drawW = image.width * scale;
      const drawH = image.height * scale;
      ctx.drawImage(image, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
    }
  } else {
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, '#0a1120');
    gradient.addColorStop(1, '#132544');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }

  // a dark band under the text so a busy photo never eats the words
  const shade = ctx.createLinearGradient(0, 0, width, 0);
  shade.addColorStop(0, 'rgba(4, 8, 16, 0.78)');
  shade.addColorStop(0.62, 'rgba(4, 8, 16, 0.42)');
  shade.addColorStop(1, 'rgba(4, 8, 16, 0.05)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);

  // avatar
  const avatar = settings.avatar;
  const size = Math.max(32, Math.min(400, avatar.size));
  const cx = avatar.x;
  const cy = avatar.y;
  const url = member.displayAvatarURL({ size: 512, extension: 'png' });
  const picture = await loadImageCached(url, 2500);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (picture) ctx.drawImage(picture, cx - size / 2, cy - size / 2, size, size);
  else {
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(cx - size / 2, cy - size / 2, size, size);
  }
  ctx.restore();
  if (avatar.ring) {
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
    ctx.lineWidth = 5;
    ctx.strokeStyle = avatar.ring;
    ctx.stroke();
  }

  // name
  ctx.textAlign = alignOf(settings.name.align);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = settings.name.color || '#ffffff';
  ctx.font = `600 ${Math.max(12, Math.min(120, settings.name.size))}px "${FONT_FAMILY}"`;
  ctx.fillText(plainVars('{user}', member), settings.name.x, settings.name.y);

  // the line under the name
  ctx.fillStyle = settings.message.color || '#b6c3d9';
  ctx.font = `400 ${Math.max(10, Math.min(80, settings.message.size))}px "${FONT_FAMILY}"`;
  ctx.fillText(plainVars(settings.message.text, member), settings.message.x, settings.message.y);

  return canvas.encode('png');
}

/** Post the card and the caption in the welcome channel, if the gate is on. */
export async function sendWelcome(member: GuildMember, ctx: SystemsContext): Promise<void> {
  const settings = ctx.systems.getGuild(member.guild.id).welcome;
  if (!settings.enabled || !settings.channelId) return;
  const channel = member.guild.channels.cache.get(settings.channelId);
  if (!channel || !channel.isTextBased() || !('send' in channel)) return;
  try {
    const png = await renderWelcome(member, settings);
    await channel.send({
      content: settings.caption ? expandVars(settings.caption, member) : undefined,
      files: [{ attachment: png, name: 'welcome.png' }],
      allowedMentions: { users: [member.id] },
    });
  } catch {
    // a broken card must never block a member from joining
  }
}
