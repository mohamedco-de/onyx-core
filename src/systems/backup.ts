import fs from 'node:fs';
import path from 'node:path';
import { ChannelType, type Client, type Guild } from 'discord.js';
import config from '../config';
import { scoped } from '../logger';
import type { SystemsStore } from '../db/systems';
import { restoreChannel, restoreRole, takeSnapshot, type ChannelSnap, type GuildSnap } from './snapshot';

/* Full server backups: a named copy of every role, category and channel with
   its permissions. Restoring only builds what is missing, so it can never wipe
   something that was added after the backup was taken. */

const log = scoped('backup');

export interface Backup {
  id: string;
  label: string;
  at: number;
  snap: GuildSnap;
}

interface BackupFile {
  guilds: Record<string, Backup[]>;
}

const KEEP = 15;

export class BackupStore {
  private readonly filePath: string;
  private data: BackupFile = { guilds: {} };

  constructor(filePath = path.join(config.dataDir, 'backups.json')) {
    this.filePath = filePath;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as BackupFile;
      if (parsed && typeof parsed === 'object' && parsed.guilds) this.data = parsed;
    } catch {
      /* nothing backed up yet */
    }
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.filePath);
  }

  list(guildId: string): Backup[] {
    return this.data.guilds[guildId] ?? [];
  }

  get(guildId: string, id: string): Backup | null {
    return this.list(guildId).find((row) => row.id === id) ?? null;
  }

  put(guildId: string, backup: Backup): void {
    const rows = this.list(guildId);
    rows.unshift(backup);
    this.data.guilds[guildId] = rows.slice(0, KEEP);
    this.save();
  }

  remove(guildId: string, id: string): boolean {
    const rows = this.list(guildId);
    const next = rows.filter((row) => row.id !== id);
    if (next.length === rows.length) return false;
    this.data.guilds[guildId] = next;
    this.save();
    return true;
  }
}

export const backups = new BackupStore();

export async function createBackup(guild: Guild, label?: string): Promise<Backup> {
  const snap = await takeSnapshot(guild);
  const at = Date.now();
  const backup: Backup = {
    id: `bk-${at.toString(36)}`,
    label: (label ?? '').trim() || new Date(at).toISOString().slice(0, 16).replace('T', ' '),
    at,
    snap,
  };
  backups.put(guild.id, backup);
  log.info(`backup ${backup.id} for ${guild.id}: ${snap.roles.length} roles, ${snap.channels.length} channels`);
  return backup;
}

export interface BackupPreview {
  roles: string[];
  categories: string[];
  channels: string[];
}

/** What a restore would add right now, without touching anything. */
export function previewRestore(guild: Guild, backup: Backup): BackupPreview {
  const roleNames = new Set(guild.roles.cache.map((role) => role.name.toLowerCase()));
  const channelKeys = new Set(guild.channels.cache.map((channel) => `${channel.type}:${channel.name.toLowerCase()}`));
  const roles = backup.snap.roles.filter((role) => !roleNames.has(role.name.toLowerCase())).map((role) => role.name);
  const categories = backup.snap.channels
    .filter((channel) => channel.type === ChannelType.GuildCategory && !channelKeys.has(`${channel.type}:${channel.name.toLowerCase()}`))
    .map((channel) => channel.name);
  const channels = backup.snap.channels
    .filter((channel) => channel.type !== ChannelType.GuildCategory && !channelKeys.has(`${channel.type}:${channel.name.toLowerCase()}`))
    .map((channel) => channel.name);
  return { roles, categories, channels };
}

export interface RestoreResult {
  roles: string[];
  channels: string[];
}

/** Builds every role, category and channel from the backup that is missing now. */
export async function restoreBackup(guild: Guild, backup: Backup): Promise<RestoreResult> {
  const made: RestoreResult = { roles: [], channels: [] };
  const roleNames = new Set(guild.roles.cache.map((role) => role.name.toLowerCase()));
  for (const role of backup.snap.roles) {
    if (roleNames.has(role.name.toLowerCase())) continue;
    const id = await restoreRole(guild, role);
    if (id) {
      made.roles.push(role.name);
      roleNames.add(role.name.toLowerCase());
    }
  }

  const existing = new Set(guild.channels.cache.map((channel) => `${channel.type}:${channel.name.toLowerCase()}`));
  const categories: ChannelSnap[] = backup.snap.channels.filter((channel) => channel.type === ChannelType.GuildCategory);
  const rest: ChannelSnap[] = backup.snap.channels.filter((channel) => channel.type !== ChannelType.GuildCategory);
  const parentByName = new Map<string, string>();

  for (const category of categories) {
    if (existing.has(`${category.type}:${category.name.toLowerCase()}`)) {
      const found = guild.channels.cache.find((channel) => channel.type === ChannelType.GuildCategory && channel.name.toLowerCase() === category.name.toLowerCase());
      if (found) parentByName.set(category.name, found.id);
      continue;
    }
    const id = await restoreChannel(guild, { ...category, parentId: null });
    if (id) {
      made.channels.push(category.name);
      parentByName.set(category.name, id);
      existing.add(`${category.type}:${category.name.toLowerCase()}`);
    }
  }

  for (const channel of rest) {
    if (existing.has(`${channel.type}:${channel.name.toLowerCase()}`)) continue;
    const oldParent = channel.parentId ? backup.snap.channels.find((row) => row.id === channel.parentId) : null;
    const parentId = oldParent ? parentByName.get(oldParent.name) ?? null : null;
    const id = await restoreChannel(guild, { ...channel, parentId });
    if (id) {
      made.channels.push(channel.name);
      existing.add(`${channel.type}:${channel.name.toLowerCase()}`);
    }
  }
  log.info(`restore ${backup.id} for ${guild.id}: +${made.roles.length} roles, +${made.channels.length} channels`);
  return made;
}

/* Automatic backups: a timer checks every five minutes and takes one when the
   chosen interval has passed, so a server that nobody opens still gets covered. */

const CHECK_MS = 5 * 60 * 1000;

export function startBackups(client: Client, systems: SystemsStore): void {
  const run = async (): Promise<void> => {
    for (const guild of client.guilds.cache.values()) {
      const cfg = systems.getGuild(guild.id).backup;
      if (!cfg?.enabled) continue;
      const hours = Math.max(1, Number(cfg.intervalHours) || 24);
      const last = cfg.lastAt ? new Date(cfg.lastAt).getTime() : 0;
      if (Date.now() - last < hours * 60 * 60 * 1000) continue;
      try {
        await createBackup(guild, `تلقائي · ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`);
        systems.patchGuild(guild.id, { backup: { lastAt: new Date().toISOString() } } as never);
      } catch (error) {
        log.warn(`automatic backup failed for ${guild.id}: ${String((error as Error)?.message ?? error)}`);
      }
    }
  };
  const first = setTimeout(() => void run(), 90_000);
  first.unref?.();
  const timer = setInterval(() => void run(), CHECK_MS);
  timer.unref?.();
}
