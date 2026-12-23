import fs from 'node:fs';
import path from 'node:path';

import type {
  AfkEntry,
  BroadcastRecord,
  GiveawayRecord,
  MemberProfile,
  SystemsConfig,
  TicketRecord,
  VoiceRoom,
} from '../systems/types';

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<unknown> ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K];
};

interface SystemsData {
  version: number;
  guilds: Record<string, SystemsConfig>;
  profiles: Record<string, Record<string, MemberProfile>>;
  tickets: TicketRecord[];
  giveaways: GiveawayRecord[];
  voice: Record<string, VoiceRoom>;
  warnings: Record<string, Record<string, WarningRecord[]>>;
  afk: Record<string, Record<string, AfkEntry>>;
  broadcasts: BroadcastRecord[];
  meta: { createdAt: string };
}

export interface WarningRecord {
  id: string;
  reason: string;
  byId: string;
  byTag: string;
  at: string;
}

export interface SystemsSeed {
  name?: string;
  icon?: string | null;
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function defaultSystems(): SystemsConfig {
  return {
    counters: {
      enabled: false,
      members: { channelId: null, template: 'الأعضاء: {count}', emoji: '💗' },
      online: { channelId: null, template: 'الأونلاين: {count}', emoji: '🟢' },
      humans: { channelId: null, template: 'الأعضاء الحقيقيين: {count}', emoji: '👥' },
      bots: { channelId: null, template: 'البوتات: {count}', emoji: '🤖' },
      invite: { channelId: null, template: 'رابط السيرفر', emoji: '✨' },
      kinds: { members: true, online: true, humans: false, bots: false, invite: true },
      inviteCode: null,
      inviteChannelId: null,
    },
    activation: {
      enabled: false,
      channelId: null,
      roleId: null,
      mode: 'button',
      code: 'ONYX',
      minAccountAgeDays: 0,
      stripRoles: false,
      maxAttempts: 5,
      codeTtlMinutes: 10,
      gateDashboard: false,
      verified: 0,
      lastPanelAt: null,
    },
    economy: {
      enabled: true,
      currency: { name: 'Onyx Coin', nameAr: 'أونكس كوين', symbol: '◈', icon: null },
      startBalance: 0,
      daily: { amount: 250, streakStep: 50, streakMax: 1000, hours: 24 },
      work: { min: 60, max: 160, minutes: 60 },
      chat: { enabled: true, min: 3, max: 9, seconds: 60 },
      voice: { enabled: true, perMinute: 2 },
      transfer: { enabled: true, min: 1, taxPercent: 0 },
      shop: [],
    },
    tickets: {
      enabled: false,
      categoryId: null,
      panelChannelId: null,
      supportRoleId: null,
      logChannelId: null,
      maxPerMember: 1,
      panelTitle: '',
      panelBody: '',
      buttonLabel: '',
      nameFormat: 'ticket-{number}',
      openMessage: '',
      counter: 0,
    },
    giveaways: { enabled: true, defaultMinutes: 60, defaultWinners: 1, emoji: '' },
    voice: {
      enabled: false,
      hubChannelId: null,
      categoryId: null,
      nameTemplate: "{user}'s room",
      panelChannelId: null,
      defaultLimit: 0,
      maxRoomsPerUser: 1,
    },
    music: { enabled: true, djRoleId: null, defaultVolume: 60, maxQueue: 100 },
    backup: { enabled: true, intervalHours: 24, lastAt: null },
    watchdog: { enabled: true },
    ai: {
      enabled: false,
      keyCipher: null,
      keyHint: null,
      model: 'gemini-2.0-flash',
      capabilities: { answer: true, moderation: false, welcome: false },
      dailyLimit: 200,
      used: 0,
      usedDay: '',
      lastCheck: null,
    },
    autoline: {
      enabled: false,
      channelId: null,
      imageUrl: '',
      caption: '',
      triggerUserId: null,
      deleteTrigger: false,
      cooldownSeconds: 8,
    },
    summon: { enabled: true, cooldownSeconds: 60, maxPerCall: 3, dm: true },
    broadcast: { enabled: false, tokenCipher: null, tokenHint: null, skipGuildIds: [], throttleSeconds: 2, lastRun: null },
    prefix: { value: '!' },
    selfRoles: { enabled: true, channelId: null, messageId: null, items: [] },
    profileRoom: { enabled: false, channelId: null, deleteTrigger: true, cooldownSeconds: 15 },
    shortcuts: { enabled: true, entries: [] },
    welcome: {
      enabled: false,
      channelId: null,
      background: null,
      width: 1024,
      height: 400,
      avatar: { x: 96, y: 200, size: 150, ring: '#2563EB' },
      name: { x: 280, y: 190, size: 54, color: '#FFFFFF', align: 'left' },
      message: { x: 280, y: 258, size: 30, color: '#B6C3D9', align: 'left', text: 'عضو رقم {membercount} في {server}' },
      caption: 'أهلاً {user} في **{server}**',
      goodbyeChannelId: null,
      goodbyeMessage: 'الله معك {user}',
      starboardChannelId: null,
      starboardStars: 3,
    },
  };
}

function emptyData(): SystemsData {
  return {
    version: 1,
    guilds: {},
    profiles: {},
    tickets: [],
    giveaways: [],
    voice: {},
    warnings: {},
    afk: {},
    broadcasts: [],
    meta: { createdAt: new Date().toISOString() },
  };
}

/**
 * Storage for everything that is not protection. Kept in its own JSON file so
 * the protection store's reset/export paths never see it.
 */
export class SystemsStore {
  private data: SystemsData;
  private timer: NodeJS.Timeout | null = null;
  private dirty = false;

  constructor(private readonly filePath: string, private readonly now: () => number = Date.now) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<SystemsData>;
      this.data = {
        ...emptyData(),
        ...parsed,
        meta: { ...emptyData().meta, ...(parsed.meta ?? {}) },
      };
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') {
        const broken = `${filePath}.broken-${Date.now()}`;
        fs.copyFileSync(filePath, broken);
        process.stderr.write(`[systems] unreadable data file, kept a copy at ${broken}\n`);
      }
      this.data = emptyData();
    }
  }

  save(immediate = false): void {
    this.dirty = true;
    if (immediate) {
      this.flush();
      return;
    }
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, 250);
    this.timer.unref?.();
  }

  private flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.dirty) return;
    this.dirty = false;
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.filePath);
  }

  close(): void {
    this.flush();
  }

  /* ---------------------------------------------------------------- guilds */

  getGuild(id: string): SystemsConfig {
    const existing = this.data.guilds[id];
    if (existing) {
      // fill in anything a newer build added
      const defaults = defaultSystems();
      for (const key of Object.keys(defaults) as Array<keyof SystemsConfig>) {
        (existing as unknown as Record<string, unknown>)[key] = {
          ...(defaults[key] as unknown as Record<string, unknown>),
          ...((existing[key] as unknown as Record<string, unknown>) ?? {}),
        };
      }
      if (!(existing.counters as unknown as { kinds?: unknown })?.kinds) {
        (existing.counters as unknown as { kinds: unknown }).kinds = { ...defaults.counters.kinds };
      }
      // a blank counter template would name the channel with a bare number, so
      // an empty one always falls back to the shipped default
      const counters = existing.counters as unknown as Record<string, { channelId: string | null; template: string; emoji: string }>;
      for (const key of ['members', 'online', 'humans', 'bots', 'invite'] as const) {
        if (counters[key] && !String(counters[key].template ?? '').trim()) {
          counters[key].template = defaults.counters[key].template;
        }
        if (counters[key] && !String(counters[key].emoji ?? '').trim()) {
          counters[key].emoji = defaults.counters[key].emoji;
        }
      }
      return existing;
    }
    const created = defaultSystems();
    this.data.guilds[id] = created;
    this.save();
    return created;
  }

  patchGuild(id: string, patch: DeepPartial<SystemsConfig>): SystemsConfig {
    const cfg = this.getGuild(id);
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      const current = (cfg as unknown as Record<string, unknown>)[key];
      if (value && typeof value === 'object' && !Array.isArray(value) && current && typeof current === 'object' && !Array.isArray(current)) {
        (cfg as unknown as Record<string, unknown>)[key] = { ...(current as object), ...(value as object) };
      } else {
        (cfg as unknown as Record<string, unknown>)[key] = value;
      }
    }
    this.save();
    return cfg;
  }

  listGuilds(): SystemsConfig[] {
    return Object.values(this.data.guilds);
  }

  /* -------------------------------------------------------------- profiles */

  profile(guildId: string, userId: string, tag = ''): MemberProfile {
    const guild = (this.data.profiles[guildId] ??= {});
    const existing = guild[userId];
    if (existing) {
      if (tag && existing.tag !== tag) {
        existing.tag = tag;
        this.save();
      }
      return existing;
    }
    const cfg = this.getGuild(guildId);
    const created: MemberProfile = {
      userId,
      tag,
      balance: cfg.economy.startBalance,
      bank: 0,
      xp: 0,
      level: 1,
      streak: 0,
      lastDaily: null,
      lastWork: null,
      lastChat: null,
      totalEarned: cfg.economy.startBalance,
      totalSpent: 0,
      messages: 0,
      verified: false,
      voiceSeconds: 0,
      joinedAt: new Date(this.now()).toISOString(),
      inventory: [],
    };
    guild[userId] = created;
    this.save();
    return created;
  }

  getProfile(guildId: string, userId: string): MemberProfile | null {
    return this.data.profiles[guildId]?.[userId] ?? null;
  }

  listProfiles(guildId: string): MemberProfile[] {
    return Object.values(this.data.profiles[guildId] ?? {});
  }

  /** Merge a few fields into one member profile without touching the rest. */
  patchProfile(guildId: string, userId: string, patch: Partial<MemberProfile>): MemberProfile {
    const profile = this.profile(guildId, userId);
    Object.assign(profile, patch);
    this.save();
    return profile;
  }

  markVerified(guildId: string, userId: string, tag: string): MemberProfile {
    const profile = this.profile(guildId, userId, tag);
    if (!profile.verified) {
      profile.verified = true;
      this.getGuild(guildId).activation.verified += 1;
      this.save();
    }
    return profile;
  }

  /** Credit or debit; returns the profile and whether the debit was possible. */
  adjust(guildId: string, userId: string, tag: string, amount: number): { profile: MemberProfile; ok: boolean } {
    const profile = this.profile(guildId, userId, tag);
    if (amount < 0 && profile.balance + amount < 0) return { profile, ok: false };
    profile.balance += amount;
    if (amount > 0) profile.totalEarned += amount;
    else profile.totalSpent += Math.abs(amount);
    this.save();
    return { profile, ok: true };
  }

  addXp(guildId: string, userId: string, tag: string, amount: number): { profile: MemberProfile; levelUp: boolean } {
    const profile = this.profile(guildId, userId, tag);
    profile.xp += amount;
    const needed = (level: number): number => 100 + (level - 1) * 75;
    let levelUp = false;
    while (profile.xp >= needed(profile.level)) {
      profile.xp -= needed(profile.level);
      profile.level += 1;
      levelUp = true;
    }
    this.save();
    return { profile, levelUp };
  }

  top(guildId: string, limit = 10): MemberProfile[] {
    return Object.values(this.data.profiles[guildId] ?? {})
      .sort((a, b) => b.balance + b.bank - (a.balance + a.bank))
      .slice(0, limit);
  }

  economyTotals(guildId: string): { members: number; supply: number; average: number; top: MemberProfile | null } {
    const rows = Object.values(this.data.profiles[guildId] ?? {});
    const supply = rows.reduce((sum, row) => sum + row.balance + row.bank, 0);
    const sorted = [...rows].sort((a, b) => b.balance + b.bank - (a.balance + a.bank));
    return {
      members: rows.length,
      supply,
      average: rows.length ? Math.round(supply / rows.length) : 0,
      top: sorted[0] ?? null,
    };
  }

  /* --------------------------------------------------------------- tickets */

  nextTicketNumber(guildId: string): number {
    const cfg = this.getGuild(guildId);
    cfg.tickets.counter += 1;
    this.save();
    return cfg.tickets.counter;
  }

  addTicket(record: TicketRecord): TicketRecord {
    this.data.tickets.push(record);
    this.save();
    return record;
  }

  getTicket(guildId: string, id: string): TicketRecord | null {
    return this.data.tickets.find((ticket) => ticket.guildId === guildId && ticket.id === id) ?? null;
  }

  ticketByChannel(channelId: string): TicketRecord | null {
    return this.data.tickets.find((ticket) => ticket.channelId === channelId && ticket.status !== 'closed') ?? null;
  }

  listTickets(guildId: string, status?: TicketRecord['status']): TicketRecord[] {
    return this.data.tickets
      .filter((ticket) => ticket.guildId === guildId && (!status || ticket.status === status))
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  updateTicket(guildId: string, id: string, patch: Partial<TicketRecord>): TicketRecord | null {
    const ticket = this.getTicket(guildId, id);
    if (!ticket) return null;
    Object.assign(ticket, patch);
    this.save();
    return ticket;
  }

  openTicketsFor(guildId: string, userId: string): number {
    return this.data.tickets.filter((ticket) => ticket.guildId === guildId && ticket.userId === userId && ticket.status !== 'closed').length;
  }

  /* ------------------------------------------------------------- giveaways */

  nextGiveawayNumber(guildId: string): number {
    const count = this.data.giveaways.filter((row) => row.guildId === guildId).length + 1;
    return count;
  }

  addGiveaway(record: GiveawayRecord): GiveawayRecord {
    this.data.giveaways.push(record);
    this.save();
    return record;
  }

  getGiveaway(guildId: string, id: string): GiveawayRecord | null {
    return this.data.giveaways.find((row) => row.guildId === guildId && row.id === id) ?? null;
  }

  listGiveaways(guildId: string): GiveawayRecord[] {
    return this.data.giveaways
      .filter((row) => row.guildId === guildId)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  updateGiveaway(guildId: string, id: string, patch: Partial<GiveawayRecord>): GiveawayRecord | null {
    const row = this.getGiveaway(guildId, id);
    if (!row) return null;
    Object.assign(row, patch);
    this.save();
    return row;
  }

  runningGiveaways(): GiveawayRecord[] {
    return this.data.giveaways.filter((row) => row.status === 'running');
  }

  /* ----------------------------------------------------------------- voice */

  addRoom(room: VoiceRoom): VoiceRoom {
    this.data.voice[room.channelId] = room;
    this.save();
    return room;
  }

  getRoom(channelId: string): VoiceRoom | null {
    return this.data.voice[channelId] ?? null;
  }

  removeRoom(channelId: string): VoiceRoom | null {
    const room = this.data.voice[channelId] ?? null;
    if (room) {
      delete this.data.voice[channelId];
      this.save();
    }
    return room;
  }

  listRooms(guildId: string): VoiceRoom[] {
    return Object.values(this.data.voice).filter((room) => room.guildId === guildId);
  }

  roomsOf(guildId: string, ownerId: string): VoiceRoom[] {
    return this.listRooms(guildId).filter((room) => room.ownerId === ownerId);
  }

  /* -------------------------------------------------------------- warnings */

  addWarning(guildId: string, userId: string, input: { reason: string; byId: string; byTag: string }): WarningRecord {
    const guild = (this.data.warnings[guildId] ??= {});
    const rows = (guild[userId] ??= []);
    const record: WarningRecord = {
      id: `W-${String(rows.length + 1).padStart(3, '0')}`,
      reason: input.reason,
      byId: input.byId,
      byTag: input.byTag,
      at: new Date(this.now()).toISOString(),
    };
    rows.push(record);
    this.save();
    return record;
  }

  listWarnings(guildId: string, userId: string): WarningRecord[] {
    return this.data.warnings[guildId]?.[userId] ?? [];
  }

  clearWarnings(guildId: string, userId: string): number {
    const rows = this.data.warnings[guildId]?.[userId] ?? [];
    if (this.data.warnings[guildId]) this.data.warnings[guildId][userId] = [];
    this.save();
    return rows.length;
  }

  /* ----------------------------------------------------------------- stats */

  /* -------------------------------------------------------------------- afk */

  afkGet(guildId: string, userId: string): AfkEntry | null {
    return this.data.afk[guildId]?.[userId] ?? null;
  }

  afkSet(guildId: string, entry: AfkEntry): AfkEntry {
    const guild = (this.data.afk[guildId] ??= {});
    guild[entry.userId] = entry;
    this.save();
    return entry;
  }

  afkClear(guildId: string, userId: string): AfkEntry | null {
    const guild = this.data.afk[guildId];
    const entry = guild?.[userId] ?? null;
    if (entry) {
      delete guild[userId];
      this.save();
    }
    return entry;
  }

  afkList(guildId: string): AfkEntry[] {
    return Object.values(this.data.afk[guildId] ?? {}).sort((a, b) => Date.parse(b.since) - Date.parse(a.since));
  }

  /* ------------------------------------------------------------- broadcasts */

  addBroadcast(record: BroadcastRecord): BroadcastRecord {
    this.data.broadcasts.unshift(record);
    this.data.broadcasts = this.data.broadcasts.slice(0, 50);
    this.save();
    return record;
  }

  listBroadcasts(limit = 10): BroadcastRecord[] {
    return this.data.broadcasts.slice(0, limit);
  }

  stats(guildId: string): {
    members: number;
    supply: number;
    openTickets: number;
    closedTickets: number;
    runningGiveaways: number;
    rooms: number;
    verified: number;
  } {
    const economy = this.economyTotals(guildId);
    const tickets = this.listTickets(guildId);
    return {
      members: economy.members,
      supply: economy.supply,
      openTickets: tickets.filter((ticket) => ticket.status !== 'closed').length,
      closedTickets: tickets.filter((ticket) => ticket.status === 'closed').length,
      runningGiveaways: this.listGiveaways(guildId).filter((row) => row.status === 'running').length,
      rooms: this.listRooms(guildId).length,
      verified: this.getGuild(guildId).activation.verified,
    };
  }
}

export { clone as cloneSystems };
