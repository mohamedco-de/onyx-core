import { ChannelType, PermissionFlagsBits, type Client, type Guild, type GuildBasedChannel } from 'discord.js';
import type { SystemsStore } from '../db/systems';
import type { CounterSlot } from './types';
import { scoped } from '../logger';

/* Live counters: locked voice channels whose names carry a number that keeps
   itself current (members, online, humans, bots) plus one that carries the
   server's permanent invite. Discord allows a channel rename only twice every
   ten minutes, so each channel is renamed at most once every six minutes and
   only when the number actually changed. */

const log = scoped('counters');

type SlotKey = 'members' | 'online' | 'humans' | 'bots' | 'invite';
const SLOTS: SlotKey[] = ['members', 'online', 'humans', 'bots', 'invite'];

/** per channel: last rename time and last written name */
const lastWrite = new Map<string, { at: number; name: string }>();
const MIN_GAP_MS = 6 * 60 * 1000;

/** `💗┃All Members: 24` — emoji, the bar, then the text. */
function decorate(emoji: string | undefined, text: string): string {
  const label = String(text ?? '').trim();
  const mark = String(emoji ?? '').trim();
  const name = mark ? `${mark}┃${label}` : label;
  // Discord caps a channel name at 100 characters
  return name.slice(0, 100);
}

function textFor(slot: CounterSlot, count: number): string {
  const template = slot?.template?.trim() ? slot.template : 'Count: {count}';
  return template.replace(/\{count\}/g, String(count)).trim();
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

async function lockChannel(channel: GuildBasedChannel): Promise<void> {
  const guild = channel.guild;
  const manageable = channel as unknown as { permissionOverwrites?: { edit: (role: unknown, overwrites: Record<string, boolean>, options?: Record<string, unknown>) => Promise<unknown> } };
  if (!manageable.permissionOverwrites) return;
  try {
    await manageable.permissionOverwrites.edit(guild.roles.everyone, { Connect: false, ViewChannel: true }, { reason: 'Onyx Core counter: locked' });
  } catch (error) {
    log.warn(`lock failed for ${channel.id}: ${String((error as Error)?.message ?? error)}`);
  }
}

async function applyChannel(guild: Guild, slot: CounterSlot, text: string, force: boolean): Promise<boolean> {
  if (!slot?.channelId) return false;
  const channel = guild.channels.cache.get(slot.channelId);
  if (!channel) return false;
  const wanted = decorate(slot.emoji, text);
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

/** Creates the locked voice channel for a counter that has a template but no channel. */
async function ensureChannel(guild: Guild, systems: SystemsStore, key: SlotKey, name: string): Promise<string | null> {
  const slot = systems.getGuild(guild.id).counters[key];
  if (!slot || slot.channelId) return slot?.channelId ?? null;
  const sibling = guild.channels.cache.find((channel) => channel.type === ChannelType.GuildVoice);
  const parent = sibling?.parent ?? guild.channels.cache.find((channel) => channel.type === ChannelType.GuildCategory) ?? null;
  try {
    const created = await guild.channels.create({
      name,
      type: ChannelType.GuildVoice,
      ...(parent ? { parent: parent.id } : {}),
      permissionOverwrites: [{ id: guild.roles.everyone.id, type: 0, deny: PermissionFlagsBits.Connect, allow: PermissionFlagsBits.ViewChannel }],
      reason: 'Onyx Core counter',
    });
    systems.patchGuild(guild.id, { counters: { [key]: { channelId: created.id } } } as never);
    log.info(`counter channel created for ${key}: ${created.id}`);
    return created.id;
  } catch (error) {
    log.warn(`counter channel for ${key} could not be created: ${String((error as Error)?.message ?? error)}`);
    return null;
  }
}

/** A permanent invite for the server, created once and kept in the config. */
async function ensureInvite(guild: Guild, systems: SystemsStore): Promise<string | null> {
  const cfg = systems.getGuild(guild.id).counters;
  if (cfg.inviteCode) return cfg.inviteCode;
  const target =
    (cfg.inviteChannelId ? guild.channels.cache.get(cfg.inviteChannelId) : null) ??
    guild.channels.cache.find(
      (channel) =>
        (channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement) &&
        channel.permissionsFor(guild.members.me!)?.has(PermissionFlagsBits.CreateInstantInvite),
    );
  if (!target || !('createInvite' in target)) return null;
  try {
    const invite = await (target as unknown as { createInvite: (o: Record<string, unknown>) => Promise<{ code: string }> }).createInvite({
      maxAge: 0,
      maxUses: 0,
      unique: true,
      reason: 'Onyx Core: permanent invite for the counter channel',
    });
    systems.patchGuild(guild.id, { counters: { inviteCode: invite.code } } as never);
    log.info(`permanent invite created: ${invite.code}`);
    return invite.code;
  } catch (error) {
    log.warn(`invite could not be created: ${String((error as Error)?.message ?? error)}`);
    return null;
  }
}

/** Refreshes every configured counter of one guild. */
export async function updateGuildCounters(client: Client, systems: SystemsStore, guildId: string, force = false): Promise<number> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return 0;
  const cfg = systems.getGuild(guildId).counters;
  if (!cfg.enabled) return 0;
  if (guild.members.cache.size < guild.memberCount) {
    await guild.members.fetch().catch(() => undefined);
  }
  const kinds = cfg.kinds ?? { members: true, online: true, humans: false, bots: false, invite: true };
  const value = counts(guild);
  // a counter the admin turned off loses its channel instead of going stale
  for (const key of SLOTS) {
    const slot = cfg[key];
    if (kinds[key] || !slot?.channelId) continue;
    const channel = guild.channels.cache.get(slot.channelId);
    if (channel) await channel.delete('Onyx Core: counter turned off').catch(() => undefined);
    systems.patchGuild(guildId, { counters: { [key]: { ...slot, channelId: null } } } as never);
    log.info(`counter channel for ${key} removed (turned off)`);
  }
  const texts: Record<SlotKey, string> = {
    members: textFor(cfg.members, value.members),
    online: textFor(cfg.online, value.online),
    humans: textFor(cfg.humans, value.humans),
    bots: textFor(cfg.bots, value.bots),
    invite: '',
  };

  if (force) {
    for (const key of SLOTS) {
      if (key === 'invite' || !kinds[key]) continue;
      const slot = systems.getGuild(guildId).counters[key];
      await ensureChannel(guild, systems, key, decorate(slot.emoji, texts[key]));
    }
  }

  // the invite channel needs a live code before it can be named
  const live0 = systems.getGuild(guildId).counters;
  if (kinds.invite && (live0.invite?.channelId || force)) {
    const code = await ensureInvite(guild, systems);
    if (code) {
      texts.invite = `discord.gg/${code}`;
      if (force) await ensureChannel(guild, systems, 'invite', decorate(live0.invite.emoji, texts.invite));
    }
  }

  const live = systems.getGuild(guildId).counters;
  let changed = 0;
  for (const key of SLOTS) {
    if (!kinds[key]) continue;
    const text = key === 'invite' ? texts.invite : texts[key];
    if (!text) continue;
    const slot = live[key];
    if (!slot?.channelId) continue;
    if (await applyChannel(guild, slot, text, force)) changed += 1;
    const channel = guild.channels.cache.get(slot.channelId);
    if (force && channel) await lockChannel(channel);
  }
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
