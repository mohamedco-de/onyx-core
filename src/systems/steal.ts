import { SlashCommandBuilder, type ChatInputCommandInteraction, type Guild, MessageFlags } from 'discord.js';
import type { Lang } from '../i18n';
import { scoped } from '../logger';
import type { SystemsContext } from './context';

/* Steal: pulls emojis and stickers out of a message link, a custom emoji or a
   direct image link and uploads them to this server (or to the app's own emoji
   set, which every server the bot is in can use). */

const log = scoped('steal');

const say = (lang: Lang, en: string, ar: string): string => (lang === 'ar' ? ar : en);

const EMOJI_RE = /<(a?):([a-zA-Z0-9_]{2,32}):(\d{15,25})>/g;
const MESSAGE_LINK_RE = /discord(?:app)?\.com\/channels\/(\d+)\/(\d+)\/(\d+)/;
const IMAGE_RE = /^https?:\/\/\S+\.(png|gif|webp|jpe?g)(\?\S*)?$/i;

interface Picked {
  name: string;
  url: string;
  animated: boolean;
}

function fromText(text: string): Picked[] {
  const out: Picked[] = [];
  for (const match of text.matchAll(EMOJI_RE)) {
    const [, animated, name, id] = match;
    out.push({
      name,
      url: `https://cdn.discordapp.com/emojis/${id}.${animated ? 'gif' : 'png'}?size=96`,
      animated: Boolean(animated),
    });
  }
  return out;
}

export function buildStealCommand(lang: Lang) {
  return new SlashCommandBuilder()
    .setName('steal')
    .setDescription(say(lang, 'Copy an emoji or sticker from another server.', 'اسرق إيموجي أو ستيكر من سيرفر تاني.'))
    .addStringOption((opt) =>
      opt
        .setName('source')
        .setDescription(
          say(lang, 'Message link, emoji, or image link.', 'لينك رسالة، أو إيموجي، أو لينك صورة.'),
        ),
    )
    .addStringOption((opt) =>
      opt.setName('name').setDescription(say(lang, 'New name (optional).', 'الاسم الجديد (اختياري).')),
    )
    .addStringOption((opt) =>
      opt
        .setName('server')
        .setDescription(say(lang, 'Copy everything from a server the bot is in (name or id).', 'انسخ كل حاجة من سيرفر البوت موجود فيه (بالاسم أو الآي دي).')),
    )
    .addBooleanOption((opt) =>
      opt
        .setName('app')
        .setDescription(say(lang, 'Upload to the bot emoji set instead of this server.', 'ارفعها لإيموجيات البوت بدل السيرفر.')),
    );
}

async function fetchPicked(interaction: ChatInputCommandInteraction, source: string, name: string | null): Promise<Picked[]> {
  const link = source.match(MESSAGE_LINK_RE);
  if (link) {
    const [, , channelId, messageId] = link;
    const channel = await interaction.client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) return [];
    const message = await (channel as unknown as { messages: { fetch: (id: string) => Promise<{ content: string; stickers?: { items: Array<{ name: string; url: string }> } }> } }).messages.fetch(messageId).catch(() => null);
    if (!message) return [];
    const picked = fromText(message.content);
    for (const sticker of message.stickers?.items ?? []) {
      picked.push({ name: sticker.name, url: sticker.url, animated: false });
    }
    return name && picked.length === 1 ? [{ ...(picked[0] as Picked), name }] : picked;
  }
  const inline = fromText(source);
  if (inline.length) return name && inline.length === 1 ? [{ ...(inline[0] as Picked), name }] : inline;
  if (IMAGE_RE.test(source)) {
    return [{ name: name ?? 'stolen', url: source, animated: source.endsWith('.gif') }];
  }
  return [];
}

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function uploadGuild(guild: Guild, picked: Picked, name: string): Promise<boolean> {
  const data = await download(picked.url);
  await guild.emojis.create({ attachment: data, name, reason: 'Onyx Core: emoji stolen on request' });
  return true;
}

async function uploadSticker(guild: Guild, picked: Picked, name: string): Promise<boolean> {
  const data = await download(picked.url);
  await guild.stickers.create({ file: data, name, tags: 'onyx', reason: 'Onyx Core: sticker stolen on request' });
  return true;
}

export async function handleSteal(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const lang = (ctx.store.getGuild(interaction.guildId as string)?.locale ?? 'ar') as Lang;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const server = interaction.options.getString('server')?.trim() ?? null;
  const source = interaction.options.getString('source')?.trim() ?? '';
  const nameOpt = interaction.options.getString('name')?.trim().replace(/\s+/g, '_') ?? null;
  const toApp = interaction.options.getBoolean('app') ?? false;
  const guild = interaction.guild as Guild;

  if (!server && !source) {
    await interaction.editReply(say(lang, 'Give me a link or a server name.', 'ابعتهالي لينك أو اسم سيرفر.'));
    return;
  }
  if (server) {
    const wanted = server.toLowerCase();
    const target = [...interaction.client.guilds.cache.values()].find(
      (row) => row.id === server || row.name.toLowerCase().includes(wanted),
    );
    if (!target) {
      await interaction.editReply(say(lang, 'The bot is not in that server.', 'البوت مش موجود في السيرفر ده.'));
      return;
    }
    const all: Picked[] = [
      ...[...target.emojis.cache.values()].map((emoji) => ({
        name: emoji.name ?? 'emoji',
        url: `https://cdn.discordapp.com/emojis/${emoji.id}.${emoji.animated ? 'gif' : 'png'}?size=96`,
        animated: emoji.animated,
      })),
      ...[...target.stickers.cache.values()].map((sticker) => ({ name: sticker.name, url: sticker.url, animated: false })),
    ];
    if (!all.length) {
      await interaction.editReply(say(lang, 'That server has no emojis or stickers.', 'السيرفر ده مفيهوش إيموجيات ولا ستيكرات.'));
      return;
    }
    await copyAll(interaction, guild, all, toApp, lang);
    return;
  }

  const picked = await fetchPicked(interaction, source, nameOpt);
  if (!picked.length) {
    await interaction.editReply(say(lang, 'Nothing to steal in that link.', 'مفيش إيموجي أو ستيكر في اللينك ده.'));
    return;
  }

  await copyAll(interaction, guild, picked, toApp, lang, nameOpt);
}

async function copyAll(
  interaction: ChatInputCommandInteraction,
  guild: Guild,
  picked: Picked[],
  toApp: boolean,
  lang: Lang,
  nameOpt: string | null = null,
): Promise<void> {
  const done: string[] = [];
  const failed: string[] = [];
  for (const item of picked.slice(0, 20)) {
    const name = (nameOpt && picked.length === 1 ? nameOpt : item.name).slice(0, 32);
    try {
      if (toApp && interaction.client.application) {
        const data = await download(item.url);
        await interaction.client.application.emojis.create({ attachment: data, name });
      } else if (item.name.endsWith('_sticker') || item.url.includes('/stickers/')) {
        await uploadSticker(guild, item, name);
      } else {
        await uploadGuild(guild, item, name);
      }
      done.push(name);
    } catch (error) {
      // a server without sticker slots (boost level 2) still gets an emoji
      try {
        await uploadGuild(guild, item, name);
        done.push(name);
      } catch (inner) {
        failed.push(name);
        log.warn(`steal failed for ${name}: ${String((inner as Error)?.message ?? inner)}`);
      }
    }
  }

  const parts: string[] = [];
  if (done.length) parts.push(say(lang, `Added ${done.length}: `, `اتضاف ${done.length}: `) + done.map((n) => `\`${n}\``).join(' '));
  if (failed.length) parts.push(say(lang, `Failed ${failed.length}.`, `فشل ${failed.length}.`));
  await interaction.editReply(parts.join('\n') || say(lang, 'Nothing added.', 'مفيش حاجة اتضافت.'));
}
