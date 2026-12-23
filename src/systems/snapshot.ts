import fs from 'node:fs';
import path from 'node:path';
import {
  ChannelType,
  OverwriteType,
  PermissionsBitField,
  type Client,
  type Guild,
  type GuildBasedChannel,
} from 'discord.js';
import config from '../config';
import { scoped } from '../logger';
import type { Store } from '../db/store';

/* Automatic restore: a light snapshot of the server's shape (roles and
   channels with their permissions) is kept on disk. When a channel or a role
   is deleted, the bot puts it back from the newest snapshot before the
   punishment lands, so a compromised admin cannot leave a hole behind. */

const log = scoped('restore');

export interface RoleSnap {
  id: string;
  name: string;
  color: number;
  hoist: boolean;
  mentionable: boolean;
  permissions: string;
  position: number;
}

export interface ChannelSnap {
  id: string;
  name: string;
  type: number;
  parentId: string | null;
  position: number;
  topic: string | null;
  nsfw: boolean;
  rateLimitPerUser: number;
  bitrate: number | null;
  userLimit: number | null;
  overwrites: Array<{ id: string; type: number; allow: string; deny: string }>;
}

export interface GuildSnap {
  at: number;
  name: string;
  roles: RoleSnap[];
  channels: ChannelSnap[];
}

interface SnapFile {
  guilds: Record<string, GuildSnap[]>;
}

const KEEP = 6;

export class SnapshotStore {
  private readonly filePath: string;
  private data: SnapFile = { guilds: {} };

  constructor(filePath = path.join(config.dataDir, 'snapshots.json')) {
    this.filePath = filePath;
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as SnapFile;
      if (parsed && typeof parsed === 'object' && parsed.guilds) this.data = parsed;
    } catch {
      /* first run: nothing captured yet */
    }
  }

  save(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.filePath);
  }

  latest(guildId: string): GuildSnap | null {
    return this.data.guilds[guildId]?.[0] ?? null;
  }

  list(guildId: string): GuildSnap[] {
    return this.data.guilds[guildId] ?? [];
  }

  put(snap: GuildSnap, guildId: string): void {
    const rows = this.data.guilds[guildId] ?? [];
    rows.unshift(snap);
    this.data.guilds[guildId] = rows.slice(0, KEEP);
    this.save();
  }
}

export const snapshots = new SnapshotStore();

function channelSnap(channel: GuildBasedChannel): ChannelSnap {
  const anyChannel = channel as unknown as {
    topic?: string | null;
    nsfw?: boolean;
    rateLimitPerUser?: number;
    bitrate?: number;
    userLimit?: number;
    parentId?: string | null;
  };
  return {
    id: channel.id,
    name: channel.name,
    type: channel.type,
    parentId: anyChannel.parentId ?? null,
    position: 'rawPosition' in channel ? channel.rawPosition : 0,
    topic: anyChannel.topic ?? null,
    nsfw: Boolean(anyChannel.nsfw),
    rateLimitPerUser: anyChannel.rateLimitPerUser ?? 0,
    bitrate: anyChannel.bitrate ?? null,
    userLimit: anyChannel.userLimit ?? null,
    overwrites: ((channel as unknown as { permissionOverwrites?: { cache: Map<string, { id: string; type: number; allow: { bitfield: bigint }; deny: { bitfield: bigint } }> } }).permissionOverwrites?.cache
      ? [...((channel as unknown as { permissionOverwrites: { cache: Map<string, { id: string; type: number; allow: { bitfield: bigint }; deny: { bitfield: bigint } }> } }).permissionOverwrites.cache.values())]
      : []).map((row) => ({
      id: row.id,
      type: row.type === OverwriteType.Member ? 1 : 0,
      allow: row.allow.bitfield.toString(),
      deny: row.deny.bitfield.toString(),
    })),
  };
}

export async function takeSnapshot(guild: Guild): Promise<GuildSnap> {
  const snap: GuildSnap = {
    at: Date.now(),
    name: guild.name,
    roles: guild.roles.cache
      .filter((role) => role.id !== guild.id)
      .map((role) => ({
        id: role.id,
        name: role.name,
        color: role.color,
        hoist: role.hoist,
        mentionable: role.mentionable,
        permissions: role.permissions.bitfield.toString(),
        position: role.position,
      })),
    channels: guild.channels.cache.filter((channel) => channel.type !== ChannelType.PublicThread && channel.type !== ChannelType.PrivateThread && channel.type !== ChannelType.AnnouncementThread).map(channelSnap),
  };
  snapshots.put(snap, guild.id);
  return snap;
}

const TYPE_MAP: Record<number, ChannelType> = {
  [ChannelType.GuildText]: ChannelType.GuildText,
  [ChannelType.GuildVoice]: ChannelType.GuildVoice,
  [ChannelType.GuildCategory]: ChannelType.GuildCategory,
  [ChannelType.GuildAnnouncement]: ChannelType.GuildAnnouncement,
  [ChannelType.GuildStageVoice]: ChannelType.GuildStageVoice,
  [ChannelType.GuildForum]: ChannelType.GuildForum,
};

/** Puts a deleted channel back with its name, place and permissions. */
export async function restoreChannel(guild: Guild, snap: ChannelSnap): Promise<string | null> {
  const type = TYPE_MAP[snap.type] ?? ChannelType.GuildText;
  const parentChannel = snap.parentId ? guild.channels.cache.get(snap.parentId) : null;
  const parent = parentChannel && parentChannel.type === ChannelType.GuildCategory ? parentChannel : null;
  const overwrites = snap.overwrites
    .filter((row) => guild.roles.cache.has(row.id) || guild.members.cache.has(row.id))
    .map((row) => ({
      id: row.id,
      type: row.type === 1 ? OverwriteType.Member : OverwriteType.Role,
      allow: BigInt(row.allow),
      deny: BigInt(row.deny),
    }));
  try {
    const options = {
      name: snap.name,
      type: type as never,
      ...(parent ? { parent } : {}),
      ...(snap.topic ? { topic: snap.topic } : {}),
      ...(snap.nsfw ? { nsfw: true } : {}),
      ...(snap.rateLimitPerUser ? { rateLimitPerUser: snap.rateLimitPerUser } : {}),
      ...(snap.bitrate && type !== ChannelType.GuildText ? { bitrate: snap.bitrate } : {}),
      ...(snap.userLimit && type !== ChannelType.GuildText ? { userLimit: snap.userLimit } : {}),
      permissionOverwrites: overwrites,
      reason: 'Onyx Core: restoring a deleted channel',
    } as never;
    const created = await guild.channels.create(options);
    log.info(`restored channel ${snap.name} (${snap.id} -> ${created.id})`);
    return created.id;
  } catch (error) {
    log.warn(`restore failed for ${snap.name}: ${String((error as Error)?.message ?? error)}`);
    return null;
  }
}

/** Puts a deleted role back with its colour and permissions. */
export async function restoreRole(guild: Guild, snap: RoleSnap): Promise<string | null> {
  try {
    const role = await guild.roles.create({
      name: snap.name,
      color: snap.color,
      hoist: snap.hoist,
      mentionable: snap.mentionable,
      permissions: new PermissionsBitField(BigInt(snap.permissions)),
      reason: 'Onyx Core: restoring a deleted role',
    });
    log.info(`restored role ${snap.name} (${snap.id} -> ${role.id})`);
    return role.id;
  } catch (error) {
    log.warn(`restore failed for role ${snap.name}: ${String((error as Error)?.message ?? error)}`);
    return null;
  }
}

export function findChannel(snap: GuildSnap | null, id: string | null | undefined): ChannelSnap | null {
  if (!snap || !id) return null;
  return snap.channels.find((row) => row.id === id) ?? null;
}

export function findRole(snap: GuildSnap | null, id: string | null | undefined): RoleSnap | null {
  if (!snap || !id) return null;
  return snap.roles.find((row) => row.id === id) ?? null;
}

const LOOP_MS = 10 * 60 * 1000;

/** Keeps one fresh snapshot per guild; runs at boot and then every ten minutes. */
export function startSnapshots(client: Client, store: Store): NodeJS.Timeout {
  const run = async (): Promise<void> => {
    for (const guild of client.guilds.cache.values()) {
      const cfg = store.getGuild(guild.id) as unknown as { modules?: { antinuke?: { enabled?: boolean } } } | null;
      if (!cfg?.modules?.antinuke?.enabled) continue;
      try {
        await takeSnapshot(guild);
      } catch (error) {
        log.warn(`snapshot failed for ${guild.id}: ${String((error as Error)?.message ?? error)}`);
      }
    }
  };
  void run();
  const timer = setInterval(() => void run(), LOOP_MS);
  timer.unref?.();
  return timer;
}
