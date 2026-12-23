import type { Message, GuildMember } from 'discord.js';
import type { SystemsContext } from './context';
import { handleSystemCommand } from './commands';
import type { MusicService } from './music';
import type { ShortcutEntry } from './types';
import { scoped } from '../logger';
import { em, emojiRef } from './emojis';

/**
 * Custom shortcuts: a bare word the owner defines per server (like the profile
 * room's -ساعات) that runs a slash command with fixed options, in a chosen
 * channel. The bot answers in the channel the trigger was typed in.
 */

function optionBag(values: Record<string, string>, guild: Message['guild'], sub?: string | null) {
  const pick = (key: string): string | null => (values[key] === undefined || values[key] === '' ? null : String(values[key]));
  const resolveChannel = (id: string | null) => (id ? guild?.channels.cache.get(id) ?? null : null);
  const resolveRole = (id: string | null) => (id ? guild?.roles.cache.get(id) ?? null : null);
  const resolveMember = (id: string | null) => (id ? guild?.members.cache.get(id) ?? null : null);
  const resolveUser = (id: string | null) => {
    const member = resolveMember(id);
    if (member) return member.user;
    return id ? guild?.client.users.cache.get(id) ?? null : null;
  };
  return {
    getSubcommand: (required?: boolean) => sub ?? (required ? '' : null),
    getSubcommandGroup: () => null,
    getString: (key: string) => pick(key),
    getInteger: (key: string) => (pick(key) === null ? null : Number(pick(key))),
    getNumber: (key: string) => (pick(key) === null ? null : Number(pick(key))),
    getBoolean: (key: string) => (pick(key) === 'true' ? true : pick(key) === 'false' ? false : null),
    getUser: (key: string) => resolveUser(pick(key)),
    getMember: (key: string) => resolveMember(pick(key)),
    getChannel: (key: string) => resolveChannel(pick(key)),
    getRole: (key: string) => resolveRole(pick(key)),
    getAttachment: () => null,
    getFocused: () => '',
    data: { name: '', options: [] },
  };
}

/** A minimal interaction so a slash command handler can answer a plain message. */
function messageInteraction(message: Message, member: GuildMember, hit: ShortcutEntry) {
  const sent: Array<{ edit: (p: unknown) => Promise<unknown>; delete: () => Promise<unknown> }> = [];
  const channel = message.channel as unknown as { send: (p: unknown) => Promise<{ edit: (p: unknown) => Promise<unknown>; delete: () => Promise<unknown> }> };
  const send = async (payload: Record<string, unknown>) => {
    const clean = { ...payload };
    delete clean.flags;
    delete clean.ephemeral;
    const msg = await channel.send(clean);
    sent.push(msg);
    return msg;
  };
  const base = {
    id: `shortcut-${message.id}`,
    commandName: hit.command,
    guild: message.guild,
    guildId: message.guildId,
    channel: message.channel,
    channelId: message.channelId,
    user: message.author,
    member,
    createdAt: message.createdAt,
    locale: 'en-US',
    deferred: false,
    replied: false,
    inGuild: () => true,
    isRepliable: () => true,
    reply: async (payload: Record<string, unknown>) => {
      (base as { replied: boolean }).replied = true;
      return send(payload);
    },
    followUp: send,
    editReply: async (payload: Record<string, unknown>) => {
      const clean = { ...payload };
      delete clean.flags;
      delete clean.ephemeral;
      const last = sent[sent.length - 1];
      return last ? last.edit(clean) : send(clean);
    },
    deferReply: async () => {
      (base as { deferred: boolean }).deferred = true;
    },
    deleteReply: async () => {
      const last = sent.pop();
      if (last) await last.delete().catch(() => undefined);
    },
    options: optionBag(hit.options ?? {}, message.guild, hit.sub ?? null),
  };
  return base;
}

/**
 * Two people type the same Arabic word with different letters: alef with a
 * hamza vs bare alef, ta marbuta vs ha, alef maqsura vs ya, with or without
 * tashkeel or a trailing zero-width space, or with a stray leading slash.
 * Normalise both sides before comparing so a saved trigger matches however
 * it was typed.
 */
const log = scoped('shortcuts');

export function normalizeTrigger(value: string): string {
  return (value ?? '')
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/\u0640/g, '')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
    .replace(/\u0629/g, '\u0647')
    .replace(/\u0649/g, '\u064A')
    .replace(/^[/\\!.]+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export async function onShortcutMessage(
  message: Message,
  ctx: SystemsContext,
  music: MusicService,
): Promise<boolean> {
  if (!message.inGuild() || message.author.bot) return false;
  const cfg = ctx.systems.getGuild(message.guild.id).shortcuts;
  if (!cfg?.enabled || !cfg.entries?.length) return false;
  const text = normalizeTrigger(message.content);
  if (!text) return false;
  const byWord = cfg.entries.find(
    (entry) => entry.enabled && normalizeTrigger(entry.trigger) === text,
  );
  if (!byWord) return false;
  const hit =
    !byWord.channelId || byWord.channelId === message.channelId ? byWord : null;
  if (!hit) {
    log.info('shortcut matched but its channel is scoped elsewhere', {
      guild: message.guild.id,
      channel: message.channelId,
      scoped: byWord.channelId,
      trigger: byWord.trigger,
    });
    return false;
  }
  const member =
    message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
  if (!member) return false;
  const fake = messageInteraction(message, member, hit);
  try {
    await handleSystemCommand(fake as never, ctx, music);
  } catch (error) {
    await message.channel
      .send({ content: `${em('warning')} ${String((error as Error)?.message ?? error).slice(0, 180)}` })
      .catch(() => undefined);
  }
  return true;
}
