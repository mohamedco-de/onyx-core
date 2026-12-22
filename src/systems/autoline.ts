import type { Message } from 'discord.js';
import { scoped } from '../logger';
import type { SystemsContext } from './context';

const log = scoped('autoline');

/** One timer per channel: a busy channel gets one line per cooldown, never a
 *  wall of them. Kept in memory on purpose - a restart may post one line early
 *  but can never double-post. */
const lastLine = new Map<string, number>();

const isHttpUrl = (value: string): boolean => /^https?:\/\/\S+$/i.test(value);

/**
 * The auto-line: in one channel, whenever the chosen member talks, the bot
 * posts the configured image with its caption. Rate-limit safe: a line inside
 * the cooldown window is dropped instead of queued, so a raid cannot make the
 * bot spam.
 */
export async function onAutoLine(message: Message, ctx: SystemsContext): Promise<void> {
  if (!message.inGuild() || message.author.bot) return;
  const cfg = ctx.systems.getGuild(message.guildId).autoline;
  if (!cfg.enabled) return;
  if (!cfg.imageUrl || !isHttpUrl(cfg.imageUrl)) return;
  if (cfg.channelId && message.channelId !== cfg.channelId) return;
  // the dashboard field accepts an ID or a pasted mention; only digits matter
  const trigger = (cfg.triggerUserId ?? '').replace(/\D/g, '');
  if (trigger && message.author.id !== trigger) return;

  const now = Date.now();
  const window = Math.max(0, cfg.cooldownSeconds) * 1000;
  const previous = lastLine.get(message.channelId) ?? 0;
  if (window && now - previous < window) return;
  lastLine.set(message.channelId, now);

  try {
    if (cfg.deleteTrigger && message.deletable) await message.delete().catch(() => undefined);
    if (!message.channel.isSendable()) return;
    await message.channel.send({
      content: cfg.caption || undefined,
      files: [cfg.imageUrl],
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    log.warn('auto-line failed', { guild: message.guildId, error: (error as Error).message });
  }
}
