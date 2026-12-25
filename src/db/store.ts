import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import config from '../config';
import type {
  ActivityEvent,
  AdminAction,
  CaseRecord,
  Evidence,
  GuildConfig,
  GuildModules,
  GuildStats,
  ModuleKey,
  ModuleOptions,
  Severity,
  UserRecord,
  WhitelistEntry,
} from '../types';

const SCHEMA = 1;

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<infer U> ? U[] : T[K] extends object ? DeepPartial<T[K]> : T[K];
};

function deepMerge<T>(base: T, patch: DeepPartial<T>): T {
  if (patch === undefined || patch === null) return base;
  if (typeof base !== 'object' || base === null || Array.isArray(base)) return patch as T;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
    if (value === undefined) continue;
    const current = out[key];
    if (typeof value === 'object' && value !== null && !Array.isArray(value) && typeof current === 'object' && current !== null) {
      out[key] = deepMerge(current, value as DeepPartial<typeof current>);
    } else {
      out[key] = value;
    }
  }
  return out as T;
}

export const DEFAULT_OPTIONS: ModuleOptions = {
  dryRun: false,
  cooldownMs: 0,
  logChannelId: null,
  logRetentionDays: 30,
  trustedRoleIds: [],
  restore: true,
};

export const DEFAULT_MODULES: GuildModules = {
  antinuke: {
    enabled: true,
    options: { ...DEFAULT_OPTIONS },
    punishment: 'ban',
    thresholds: {
      channelDelete: { count: 3, windowMs: 60000 },
      roleDelete: { count: 3, windowMs: 60000 },
      ban: { count: 5, windowMs: 60000 },
      kick: { count: 5, windowMs: 60000 },
      channelCreate: { count: 6, windowMs: 60000 },
      roleCreate: { count: 6, windowMs: 60000 },
      webhookCreate: { count: 3, windowMs: 60000 },
      emojiDelete: { count: 10, windowMs: 60000 },
    },
    burst: { count: 7, windowMs: 60000 },
  },
  antiraid: {
    enabled: true,
    autoRoles: [],
    options: { ...DEFAULT_OPTIONS },
    joinRate: { count: 10, windowMs: 30000 },
    raidCooldownMs: 300000,
    minAccountAgeDays: 7,
    strictNewAccounts: false,
    punishment: 'kick',
    lockdown: true,
  },
  antispam: {
    enabled: true,
    options: { ...DEFAULT_OPTIONS },
    rate: { count: 6, windowMs: 5000 },
    duplicate: { count: 4, windowMs: 20000 },
    mentionLimit: 6,
    punishment: 'timeout',
    timeoutMinutes: 10,
    escalateAfter: 3,
  },
  automod: {
    enabled: true,
    options: { ...DEFAULT_OPTIONS },
    punishment: 'delete',
    timeoutMinutes: 10,
    filters: {
      badwords: { enabled: true, words: [], action: 'delete' },
      caps: { enabled: true, minLength: 12, percent: 70 },
      emojis: { enabled: true, max: 8 },
      newlines: { enabled: true, max: 8 },
      links: { enabled: true, blockLinks: false, blockInvites: true, allowlist: [] },
      phishing: { enabled: true, action: 'timeout', domains: [] },
      nsfw: { enabled: true, mode: 'native' },
    },
  },
  massdelete: {
    enabled: true,
    options: { ...DEFAULT_OPTIONS },
    count: 8,
    windowMs: 20000,
    punishment: 'timeout',
    timeoutMinutes: 30,
  },
  webhookguard: { enabled: true, action: 'delete', options: { ...DEFAULT_OPTIONS } },
  botguard: { enabled: true, action: 'kick', options: { ...DEFAULT_OPTIONS } },
};

interface StoreData {
  schema: number;
  meta: { caseSeq: number; eventSeq: number; adminSeq: number; createdAt: string };
  guilds: Record<string, GuildConfig>;
  users: Record<string, UserRecord>;
  cases: CaseRecord[];
  events: ActivityEvent[];
  adminActions: AdminAction[];
}

export interface GuildSeed {
  name?: string;
  icon?: string | null;
  ownerId?: string | null;
  memberCount?: number;
  locale?: 'en' | 'ar';
}

export interface GuildPatch extends GuildSeed {
  enabled?: boolean;
  preset?: 'strict' | 'balanced' | 'quiet';
  modules?: Partial<{ [K in ModuleKey]: DeepPartial<GuildModules[K]> }>;
  logChannelId?: string | null;
  quarantineRoleId?: string | null;
  punishment?: Partial<GuildConfig['punishment']>;
  channels?: Partial<GuildConfig['channels']>;
}

export interface CaseInput {
  guildId: string;
  module: ModuleKey | 'system';
  severity?: Severity;
  title: string;
  titleKey?: string;
  titleVars?: Array<string | number>;
  detail?: string;
  detailKey?: string;
  detailVars?: Array<string | number>;
  actorId?: string | null;
  actorTag?: string | null;
  targetId?: string | null;
  targetTag?: string | null;
  action?: string;
  status?: 'open' | 'resolved';
  dryRun?: boolean;
  evidence?: Evidence[];
}

export interface EventInput {
  guildId: string;
  ts?: string;
  level?: 'info' | 'warn' | 'critical';
  module?: string;
  message: string;
  messageKey?: string;
  messageVars?: Array<string | number>;
  meta?: Record<string, unknown> | null;
}

export interface CaseQuery {
  guildId?: string;
  module?: string;
  severity?: string;
  status?: string;
  q?: string;
  limit?: number;
  offset?: number;
}

const emptyData = (): StoreData => ({
  schema: SCHEMA,
  meta: { caseSeq: 1000, eventSeq: 1, adminSeq: 1, createdAt: new Date().toISOString() },
  guilds: {},
  users: {},
  cases: [],
  events: [],
  adminActions: [],
});

export class Store extends EventEmitter {
  readonly filePath: string;
  readonly now: () => number;
  data: StoreData;
  private timer: NodeJS.Timeout | null = null;
  private dirty = false;

  constructor(filePath: string, options: { now?: () => number } = {}) {
    super();
    this.setMaxListeners(50);
    this.filePath = filePath;
    this.now = options.now ?? (() => Date.now());
    this.data = emptyData();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    this.load();
  }

  private load(): void {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      this.data = {
        ...emptyData(),
        ...parsed,
        meta: { ...emptyData().meta, ...(parsed.meta ?? {}) },
      } as StoreData;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') {
        const broken = `${this.filePath}.broken-${Date.now()}`;
        fs.copyFileSync(this.filePath, broken);
        process.stderr.write(`[store] unreadable data file, kept a copy at ${broken}\n`);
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

  guildDefaults(id: string, extra: GuildSeed = {}): GuildConfig {
    const now = new Date(this.now()).toISOString();
    return {
      id,
      name: extra.name ?? 'Unknown server',
      icon: extra.icon ?? null,
      ownerId: extra.ownerId ?? null,
      memberCount: extra.memberCount ?? 0,
      locale: extra.locale ?? config.defaultLang,
      enabled: true,
      modules: clone(DEFAULT_MODULES),
      whitelist: [],
      logChannelId: null,
      channels: { moderation: null, members: null, messages: null, welcome: null },
      quarantineRoleId: null,
      punishment: { default: 'ban', escalate: true, notifyMember: true },
      preset: 'balanced',
      raidMode: { active: false, since: null },
      lockdownSnapshot: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  getGuild(id: string): GuildConfig | null {
    return this.data.guilds[id] ?? null;
  }

  ensureGuild(id: string, extra: GuildSeed = {}): GuildConfig {
    const existing = this.data.guilds[id];
    if (!existing) {
      const created = this.guildDefaults(id, extra);
      this.data.guilds[id] = created;
      this.save();
      return created;
    }
    if (extra.name) {
      existing.name = extra.name;
      if (extra.icon !== undefined) existing.icon = extra.icon;
      if (extra.memberCount !== undefined) existing.memberCount = extra.memberCount;
      if (extra.ownerId) existing.ownerId = extra.ownerId;
    }
    return existing;
  }

  upsertGuild(id: string, patch: GuildPatch = {}): GuildConfig {
    const guild = this.ensureGuild(id, patch);
    if (patch.modules) {
      for (const key of Object.keys(patch.modules) as ModuleKey[]) {
        const next = patch.modules[key];
        if (!next) continue;
        const merged = deepMerge(guild.modules[key], next as DeepPartial<GuildModules[typeof key]>);
        (guild.modules as unknown as Record<string, unknown>)[key] = merged;
      }
    }
    const shallow: Array<keyof GuildPatch> = ['name', 'icon', 'ownerId', 'memberCount', 'locale', 'enabled', 'logChannelId', 'quarantineRoleId', 'preset'];
    for (const key of shallow) {
      const value = patch[key];
      if (value !== undefined) {
        (guild as unknown as Record<string, unknown>)[key] = value;
      }
    }
    if (patch.punishment) guild.punishment = { ...guild.punishment, ...patch.punishment };
    if (patch.channels) guild.channels = { ...guild.channels, ...patch.channels };
    guild.updatedAt = new Date(this.now()).toISOString();
    this.save();
    this.emit('guild:update', guild);
    return guild;
  }

  listGuilds(): GuildConfig[] {
    return Object.values(this.data.guilds).sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
  }

  removeGuild(id: string): void {
    delete this.data.guilds[id];
    this.save(true);
  }

  /* ------------------------------------------------------------------ users */

  upsertUser(input: { id: string; username: string; handle: string; avatar: string | null }): {
    user: UserRecord;
    firstLogin: boolean;
  } {
    const now = new Date(this.now()).toISOString();
    const existing = this.data.users[input.id];
    if (!existing) {
      const created: UserRecord = {
        id: input.id,
        username: input.username,
        handle: input.handle,
        avatar: input.avatar,
        createdAt: now,
        lastLoginAt: now,
        logins: 1,
        onboarded: {},
      };
      this.data.users[input.id] = created;
      this.save();
      return { user: created, firstLogin: true };
    }
    existing.username = input.username;
    existing.handle = input.handle;
    existing.avatar = input.avatar ?? existing.avatar;
    existing.lastLoginAt = now;
    existing.logins += 1;
    this.save();
    return { user: existing, firstLogin: false };
  }

  getUser(id: string): UserRecord | null {
    return this.data.users[id] ?? null;
  }

  markOnboarded(userId: string, guildId: string): void {
    const user = this.data.users[userId];
    if (!user) return;
    user.onboarded[guildId] = true;
    this.save();
  }

  listUsers(): UserRecord[] {
    return Object.values(this.data.users).sort((a, b) => (a.lastLoginAt < b.lastLoginAt ? 1 : -1));
  }

  /* ------------------------------------------------------------- whitelist */

  isWhitelisted(guildId: string, userId: string | null): boolean {
    const guild = this.getGuild(guildId);
    if (!guild || !userId) return false;
    if (guild.ownerId && guild.ownerId === userId) return true;
    return guild.whitelist.some((entry) => entry.userId === userId);
  }

  addWhitelist(
    guildId: string,
    input: { userId: string; tag?: string | null; addedBy?: string | null; note?: string },
  ): { ok: true; entry: WhitelistEntry } | { ok: false; error: string } {
    const guild = this.ensureGuild(guildId);
    if (guild.whitelist.some((entry) => entry.userId === input.userId)) {
      return { ok: false, error: 'already_whitelisted' };
    }
    const entry: WhitelistEntry = {
      userId: input.userId,
      tag: input.tag ?? null,
      addedBy: input.addedBy ?? null,
      note: input.note ?? '',
      addedAt: new Date(this.now()).toISOString(),
    };
    guild.whitelist.push(entry);
    guild.updatedAt = entry.addedAt;
    this.save();
    this.emit('guild:update', guild);
    return { ok: true, entry };
  }

  removeWhitelist(guildId: string, userId: string): { ok: boolean; error?: string } {
    const guild = this.getGuild(guildId);
    if (!guild) return { ok: false, error: 'unknown_guild' };
    const before = guild.whitelist.length;
    guild.whitelist = guild.whitelist.filter((entry) => entry.userId !== userId);
    if (guild.whitelist.length === before) return { ok: false, error: 'not_whitelisted' };
    guild.updatedAt = new Date(this.now()).toISOString();
    this.save();
    this.emit('guild:update', guild);
    return { ok: true };
  }

  /* ----------------------------------------------------------------- cases */

  private nextCaseId(): string {
    this.data.meta.caseSeq += 1;
    return `C-${this.data.meta.caseSeq}`;
  }

  /** Drop cases older than the retention window a module is configured with. */
  pruneCases(guildId: string, olderThanIso: string): number {
    const before = this.data.cases.length;
    this.data.cases = this.data.cases.filter(
      (record) => record.guildId !== guildId || record.createdAt >= olderThanIso,
    );
    const removed = before - this.data.cases.length;
    if (removed) this.save();
    return removed;
  }

  addCase(input: CaseInput): CaseRecord {
    const record: CaseRecord = {
      id: this.nextCaseId(),
      guildId: input.guildId,
      module: input.module,
      severity: input.severity ?? 'high',
      title: input.title,
      ...(input.titleKey ? { titleKey: input.titleKey, titleVars: input.titleVars } : {}),
      ...(input.detailKey ? { detailKey: input.detailKey, detailVars: input.detailVars } : {}),
      detail: input.detail ?? '',
      actorId: input.actorId ?? null,
      actorTag: input.actorTag ?? null,
      targetId: input.targetId ?? null,
      targetTag: input.targetTag ?? null,
      action: input.action ?? 'alert',
      status: input.status ?? 'open',
      dryRun: Boolean(input.dryRun),
      evidence: input.evidence ?? [],
      createdAt: new Date(this.now()).toISOString(),
      resolvedAt: null,
    };
    this.data.cases.unshift(record);
    if (this.data.cases.length > 5000) this.data.cases.length = 5000;
    this.save();
    this.emit('case:new', record);
    return record;
  }

  getCase(id: string): CaseRecord | null {
    return this.data.cases.find((record) => record.id === id) ?? null;
  }

  updateCase(id: string, patch: Partial<CaseRecord>): CaseRecord | null {
    const record = this.getCase(id);
    if (!record) return null;
    Object.assign(record, patch, { updatedAt: new Date(this.now()).toISOString() });
    if (patch.status === 'resolved' && !record.resolvedAt) record.resolvedAt = new Date(this.now()).toISOString();
    this.save();
    this.emit('case:update', record);
    return record;
  }

  listCases(query: CaseQuery = {}): { total: number; rows: CaseRecord[] } {
    const { guildId, module, severity, status, q, limit = 50, offset = 0 } = query;
    let rows = this.data.cases;
    if (guildId) rows = rows.filter((record) => record.guildId === guildId);
    if (module) rows = rows.filter((record) => record.module === module);
    if (severity) rows = rows.filter((record) => record.severity === severity);
    if (status) rows = rows.filter((record) => record.status === status);
    if (q) {
      const needle = q.toLowerCase();
      rows = rows.filter((record) =>
        [record.title, record.detail, record.actorTag, record.targetTag, record.id].some((value) =>
          String(value ?? '').toLowerCase().includes(needle),
        ),
      );
    }
    return { total: rows.length, rows: rows.slice(offset, offset + limit) };
  }

  /* ---------------------------------------------------------------- events */

  addEvent(input: EventInput): ActivityEvent {
    this.data.meta.eventSeq += 1;
    const record: ActivityEvent = {
      id: this.data.meta.eventSeq,
      guildId: input.guildId,
      ts: input.ts ?? new Date(this.now()).toISOString(),
      level: input.level ?? 'info',
      module: input.module ?? 'system',
      message: input.message,
      ...(input.messageKey ? { messageKey: input.messageKey, messageVars: input.messageVars } : {}),
      meta: input.meta ?? null,
    };
    this.data.events.unshift(record);
    if (this.data.events.length > 4000) this.data.events.length = 4000;
    this.save();
    this.emit('event:new', record);
    return record;
  }

  listEvents(options: { guildId?: string; limit?: number; sinceMs?: number | null; level?: string } = {}): ActivityEvent[] {
    const { guildId, limit = 40, sinceMs = null, level } = options;
    let rows = this.data.events;
    if (guildId) rows = rows.filter((event) => event.guildId === guildId);
    if (level) rows = rows.filter((event) => event.level === level);
    if (sinceMs) {
      const cutoff = new Date(this.now() - sinceMs).toISOString();
      rows = rows.filter((event) => event.ts >= cutoff);
    }
    return rows.slice(0, limit);
  }

  /* ----------------------------------------------------------------- stats */

  stats(guildId: string, windowMs = 24 * 60 * 60 * 1000): GuildStats {
    const cutoff = new Date(this.now() - windowMs).toISOString();
    const cases = this.data.cases.filter(
      (record) => record.guildId === guildId && record.createdAt >= cutoff && !record.dryRun,
    );
    const byModule: Record<string, number> = {};
    const bySeverity: Record<string, number> = {};
    for (const record of cases) {
      byModule[record.module] = (byModule[record.module] ?? 0) + 1;
      bySeverity[record.severity] = (bySeverity[record.severity] ?? 0) + 1;
    }
    const buckets = new Array<number>(12).fill(0);
    const bucketMs = windowMs / 12;
    for (const record of cases) {
      const age = this.now() - new Date(record.createdAt).getTime();
      const index = Math.min(11, Math.max(0, 11 - Math.floor(age / bucketMs)));
      buckets[index] = (buckets[index] ?? 0) + 1;
    }
    return {
      window: windowMs,
      total: cases.length,
      blocked: cases.filter((record) => record.action && record.action !== 'alert').length,
      open: this.data.cases.filter((record) => record.guildId === guildId && record.status === 'open').length,
      byModule,
      bySeverity,
      buckets,
    };
  }

  /* ----------------------------------------------------------------- admin */

  addAdminAction(input: { actorId: string; actorTag?: string | null; action: string; scope?: string | null; detail?: string }): AdminAction {
    this.data.meta.adminSeq += 1;
    const record: AdminAction = {
      id: `A-${this.data.meta.adminSeq}`,
      ts: new Date(this.now()).toISOString(),
      actorId: input.actorId,
      actorTag: input.actorTag ?? null,
      action: input.action,
      scope: input.scope ?? null,
      detail: input.detail ?? '',
    };
    this.data.adminActions.unshift(record);
    if (this.data.adminActions.length > 1000) this.data.adminActions.length = 1000;
    this.save();
    this.emit('admin:new', record);
    return record;
  }

  listAdminActions(limit = 50): AdminAction[] {
    return this.data.adminActions.slice(0, limit);
  }
}
