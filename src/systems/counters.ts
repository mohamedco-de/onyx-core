import { ChannelType, type Client, type Guild } from 'discord.js';
import type { SystemsStore } from '../db/systems';
import type { CounterSlot } from './types';
import { scoped } from '../logger';

/* Live counters: voice channels whose names carry a number that keeps itself
   current (members, online, humans, bots). Discord allows a channel rename only
   twice every ten minutes, so each channel is renamed at most once every six
   minutes and only when the number actually changed. */

const log = scoped('counters');

/** per channel: last rename time and last written name */
const lastWrite = new Map<string, { at: number; name: string }>();
const MIN_GAP_MS = 6 * 60 * 1000;

function fill(template: string, count: number): string {
  const text = (template?.trim() ? template : 'Count: {count}').replace(/\{count\}/g, String(count)).trim();
  // Discord caps a channel name at 100 characters
  return text.slice(0, 100);
}

function counts(guild: Guild): { members: number; online: number; humans: number; bots: number } {
  const members = guild.memberCount;
  let online = 0;
  let bots = 0;
  for (const member of guild.members.cache.values()) {
    if (member.user.bot) bots += 1;
    const status = member.presence?.status;
    if (status && status !== 'offline') online += 1;
  }
  return { members, online, humans: Math.max(0, members - bots), bots };
}

async function applySlot(guild: Guild, slot: CounterSlot, count: number, force: boolean): Promise<boolean> {
  if (!slot?.channelId) return false;
  const channel = guild.channels.cache.get(slot.channelId);
  if (!channel) return false;
  const wanted = fill(slot.template, count);
  if (channel.name === wanted) return false;
  const previous = lastWrite.get(channel.id);
  const now = Date.now();
  if (!force && previous && now - previous.at < MIN_GAP_MS) return false;
  try {
    await channel.setName(wanted, 'Onyx Core counter');
    lastWrite.set(channel.id, { at: now, name: wanted });
    log.info(`counter ${channel.id} -> ${wanted}`);
    return true;
  } catch (error) {
    log.warn(`counter ${channel.id} rename failed: ${String((error as Error)?.message ?? error)}`);
    return false;
  }
}

/** Creates the voice channel for a counter that has a template but no channel. */
async function ensureSlot(
  guild: Guild,
  systems: SystemsStore,
  key: 'members' | 'online' | 'humans' | 'bots',
  count: number,
): Promise<void> {
  const cfg = systems.getGuild(guild.id).counters;
  const slot = cfg[key];
  if (!slot || slot.channelId || !slot.template?.trim()) return;
  // drop new counters beside an existing voice channel when there is one
  const sibling = guild.channels.cache.find((channel) => channel.type === ChannelType.GuildVoice);
  const parent = sibling?.parent ?? guild.channels.cache.find((channel) => channel.type === ChannelType.GuildCategory);
  try {
    const created = await guild.channels.create({
      name: fill(slot.template, count),
      type: ChannelType.GuildVoice,
      parent: parent?.id,
      reason: 'Onyx Core counter',
    });
    systems.patchGuild(guild.id, { counters: { [key]: { channelId: created.id } } } as never);
    log.info(`counter channel created for ${key}: ${created.id}`);
  } catch (error) {
    log.warn(`counter channel for ${key} could not be created: ${String((error as Error)?.message ?? error)}`);
  }
}

/** Refreshes every configured counter of one guild. */
export async function updateGuildCounters(
  client: Client,
  systems: SystemsStore,
  guildId: string,
  force = false,
): Promise<number> {
  const cfg = systems.getGuild(guildId).counters;
  if (!cfg.enabled) return 0;
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return 0;
  // presence data only exists for cached members; ask for it once
  if (guild.members.cache.size < guild.memberCount) {
    await guild.members.fetch().catch(() => undefined);
  }
  const value = counts(guild);
  if (force) {
    await ensureSlot(guild, systems, 'members', value.members);
    await ensureSlot(guild, systems, 'online', value.online);
    await ensureSlot(guild, systems, 'humans', value.humans);
    await ensureSlot(guild, systems, 'bots', value.bots);
  }
  const live = systems.getGuild(guildId).counters;
  let changed = 0;
  if (await applySlot(guild, live.members, value.members, force)) changed += 1;
  if (await applySlot(guild, live.online, value.online, force)) changed += 1;
  if (await applySlot(guild, live.humans, value.humans, force)) changed += 1;
  if (await applySlot(guild, live.bots, value.bots, force)) changed += 1;
  return changed;
}

/** Refreshes every guild that has counters on. */
export async function updateAllCounters(client: Client, systems: SystemsStore, force = false): Promise<void> {
  for (const guild of client.guilds.cache.values()) {
    await updateGuildCounters(client, systems, guild.id, force).catch(() => undefined);
  }
}

/** Starts the timer; the first pass runs a minute after boot. */
export function startCounters(client: Client, systems: SystemsStore): void {
  const tick = (): void => {
    void updateAllCounters(client, systems);
  };
  const first = setTimeout(tick, 60_000);
  first.unref?.();
  const timer = setInterval(tick, 7 * 60_000);
  timer.unref?.();
}

/** A join, leave or status change is worth a look, but the rate limit rules. */
export function noteCounterEvent(client: Client, systems: SystemsStore, guildId: string): void {
  const cfg = systems.getGuild(guildId).counters;
  if (!cfg.enabled) return;
  void updateGuildCounters(client, systems, guildId).catch(() => undefined);
}
