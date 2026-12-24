import fs from 'node:fs';
import path from 'node:path';
import { ChannelType, Events, type Client, type Guild } from 'discord.js';
import config from '../config';
import { scoped } from '../logger';
import type { Store } from '../db/store';
import type { SystemsStore } from '../db/systems';

/* Watchdog: remembers which servers the bot is in and when it was last alive.
   When it comes back it can tell that it was down (a gap in the heartbeat) or
   that it was removed from a server, and tells the owner instead of failing
   silently. */

const log = scoped('watchdog');

interface WatchFile {
  lastSeen: string | null;
  bootedAt?: string | null;
  guilds: Record<string, { name: string; ownerId: string | null }>;
}

const DOWN_GAP_MS = 10 * 60 * 1000;

export class WatchStore {
  private readonly filePath: string;
  data: WatchFile = { lastSeen: null, bootedAt: null, guilds: {} };

  constructor(filePath = path.join(config.dataDir, 'watch.json')) {
    this.filePath = filePath;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as WatchFile;
      if (parsed && typeof parsed === 'object') {
        this.data = { lastSeen: parsed.lastSeen ?? null, bootedAt: parsed.bootedAt ?? null, guilds: parsed.guilds ?? {} };
      }
    } catch {
      /* first boot */
    }
  }

  save(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.filePath);
  }

  heartbeat(client: Client): void {
    this.data.lastSeen = new Date().toISOString();
    /* the file holds exactly the servers the bot is in right now: a server that
       left is dropped here, so its removal is announced once and never again */
    const current: Record<string, { name: string; ownerId: string | null }> = {};
    for (const guild of client.guilds.cache.values()) {
      current[guild.id] = { name: guild.name, ownerId: guild.ownerId ?? null };
    }
    this.data.guilds = current;
    this.save();
  }
}

export const watch = new WatchStore();

async function logChannelOf(guild: Guild, store: Store) {
  const id = store.getGuild(guild.id)?.logChannelId ?? null;
  if (!id) return null;
  const channel = guild.channels.cache.get(id);
  return channel && channel.type === ChannelType.GuildText ? channel : null;
}

export interface DownReport {
  minutes: number;
  removed: Array<{ id: string; name: string; ownerId: string | null }>;
}

/** What changed since the last heartbeat, without sending anything. */
export function diffSince(client: Client): DownReport {
  const last = watch.data.lastSeen ? new Date(watch.data.lastSeen).getTime() : 0;
  const gap = last ? Date.now() - last : 0;
  const current = new Set(client.guilds.cache.keys());
  const removed = Object.entries(watch.data.guilds)
    .filter(([id]) => !current.has(id))
    .map(([id, row]) => ({ id, name: row.name, ownerId: row.ownerId }));
  return { minutes: Math.round(gap / 60000), removed };
}

/** Announces downtime and removals, then records a fresh heartbeat. */
export async function checkWatchdog(
  client: Client,
  store: Store,
  systems: SystemsStore | null = null,
  dryRun = false,
): Promise<DownReport> {
  const report = diffSince(client);
  const down = report.minutes >= DOWN_GAP_MS / 60000;
  const lines: string[] = [];
  if (down) lines.push(`البوت كان واقف ${report.minutes} دقيقة ورجع دلوقتي (${new Date().toLocaleString('ar-EG')}).`);
  for (const gone of report.removed) lines.push(`اتشال من سيرفر «${gone.name}».`);
  if (!lines.length) {
    watch.heartbeat(client);
    return report;
  }
  const title = report.removed.length ? 'تغيّر في سيرفرات البوت' : 'البوت رجع';
  log.warn(`watchdog: ${lines.join(' | ')}`);
  const allowed = systems
    ? Object.keys(watch.data.guilds).some((id) => systems.getGuild(id).watchdog?.enabled !== false)
    : true;
  if (dryRun || !allowed) {
    watch.heartbeat(client);
    return report;
  }
  // the owner gets a DM even for a server the bot is no longer in
  await sendAlert(client, store, systems, title, lines, report.removed.map((gone) => gone.ownerId).filter((id): id is string => Boolean(id)));
  watch.heartbeat(client);
  return report;
}

/** One alert, to the owner in a DM and to every log channel, once each. */
async function sendAlert(
  client: Client,
  store: Store,
  systems: SystemsStore | null,
  title: string,
  lines: string[],
  extraTargets: string[] = [],
): Promise<void> {
  const embed = {
    color: title === 'البوت رجع' ? 0x2563eb : 0xef4444,
    title,
    description: lines.join('\n').slice(0, 4000),
    timestamp: new Date().toISOString(),
  };
  const targets = new Set<string>();
  for (const id of extraTargets) targets.add(id);
  for (const id of config.ownerIds ?? []) targets.add(id);
  const reached = new Set<string>();
  for (const userId of targets) {
    try {
      const user = await client.users.fetch(userId);
      if (reached.has(user.id)) continue;
      reached.add(user.id);
      await user.send({ embeds: [embed] });
    } catch (error) {
      log.warn(`watchdog DM failed for ${userId}: ${String((error as Error)?.message ?? error)}`);
    }
  }
  // and every server it is still in gets it in its log channel, once each
  const seenChannels = new Set<string>();
  for (const guild of client.guilds.cache.values()) {
    const channel = await logChannelOf(guild, store);
    if (!channel || seenChannels.has(channel.id)) continue;
    seenChannels.add(channel.id);
    await channel.send({ embeds: [embed] }).catch(() => undefined);
  }
}

let started = false;

export function startWatchdog(client: Client, store: Store, systems: SystemsStore): NodeJS.Timeout | null {
  if (started) return null;
  started = true;
  /* a server the bot is removed from while it is running: one event, one
     notice, immediately, instead of waiting for the next boot */
  client.on(Events.GuildDelete, (guild) => {
    const name = guild.name ?? guild.id;
    watch.data.guilds[guild.id] = { name, ownerId: guild.ownerId ?? watch.data.guilds[guild.id]?.ownerId ?? null };
    void sendAlert(client, store, systems, 'تغيّر في سيرفرات البوت', [`اتشال من سيرفر «${name}».`])
      .catch(() => undefined)
      .finally(() => watch.heartbeat(client));
  });
  watch.data.bootedAt = new Date(Date.now() - process.uptime() * 1000).toISOString();
  void checkWatchdog(client, store, systems).catch(() => undefined);
  const timer = setInterval(() => watch.heartbeat(client), 60_000);
  timer.unref?.();
  return timer;
}
