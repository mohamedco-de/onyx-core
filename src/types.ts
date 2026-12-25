export type Severity = 'critical' | 'high' | 'medium' | 'low';
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type ModuleKey =
  | 'antinuke'
  | 'antiraid'
  | 'antispam'
  | 'automod'
  | 'massdelete'
  | 'webhookguard'
  | 'botguard';

export type PunishmentAction =
  | 'ban'
  | 'kick'
  | 'timeout'
  | 'alert'
  | 'delete-message'
  | 'delete-webhook'
  | 'lockdown';

export type EngineEventType =
  | 'channelCreate'
  | 'channelDelete'
  | 'roleCreate'
  | 'roleDelete'
  | 'ban'
  | 'kick'
  | 'webhookCreate'
  | 'emojiDelete'
  | 'memberJoin'
  | 'message'
  | 'messageDelete';

export interface Threshold {
  count: number;
  windowMs: number;
}

export interface ModuleOptions {
  /* Behaviour every protection module shares, all read by the executor. */
  dryRun: boolean;
  cooldownMs: number;
  logChannelId: string | null;
  logRetentionDays: number;
  trustedRoleIds: string[];
  /** rebuild anything a destructive actor deletes, from the last snapshot */
  restore: boolean;
}

export interface AntiNukeConfig {
  enabled: boolean;
  punishment: 'ban' | 'kick' | 'timeout';
  thresholds: Record<string, Threshold>;
  burst: Threshold;
  options: ModuleOptions;
}

export interface AntiRaidConfig {
  enabled: boolean;
  /** roles handed to every new member, in order */
  autoRoles: string[];
  joinRate: Threshold;
  raidCooldownMs: number;
  minAccountAgeDays: number;
  strictNewAccounts: boolean;
  punishment: 'kick' | 'ban' | 'timeout';
  lockdown: boolean;
  options: ModuleOptions;
}

export interface AntiSpamConfig {
  enabled: boolean;
  rate: Threshold;
  duplicate: Threshold;
  mentionLimit: number;
  punishment: 'timeout' | 'kick' | 'ban';
  timeoutMinutes: number;
  escalateAfter: number;
  options: ModuleOptions;
}

export interface AutoModFilters {
  badwords: { enabled: boolean; words: string[]; action: 'delete' | 'timeout' };
  caps: { enabled: boolean; minLength: number; percent: number };
  emojis: { enabled: boolean; max: number };
  newlines: { enabled: boolean; max: number };
  links: { enabled: boolean; blockLinks: boolean; blockInvites: boolean; allowlist: string[] };
  phishing: { enabled: boolean; action: 'delete' | 'timeout'; domains: string[] };
  nsfw: { enabled: boolean; mode: 'native' };
}

export interface AutoModConfig {
  enabled: boolean;
  punishment: 'delete' | 'timeout';
  timeoutMinutes: number;
  filters: AutoModFilters;
  options: ModuleOptions;
}

export interface MassDeleteConfig {
  enabled: boolean;
  count: number;
  windowMs: number;
  punishment: 'timeout' | 'kick' | 'ban';
  timeoutMinutes: number;
  options: ModuleOptions;
}

export interface WebhookGuardConfig {
  enabled: boolean;
  action: 'delete' | 'alert';
  options: ModuleOptions;
}

export interface BotGuardConfig {
  enabled: boolean;
  action: 'kick' | 'alert';
  options: ModuleOptions;
}

export interface GuildModules {
  antinuke: AntiNukeConfig;
  antiraid: AntiRaidConfig;
  antispam: AntiSpamConfig;
  automod: AutoModConfig;
  massdelete: MassDeleteConfig;
  webhookguard: WebhookGuardConfig;
  botguard: BotGuardConfig;
}

export interface WhitelistEntry {
  userId: string;
  tag: string | null;
  addedBy: string | null;
  note: string;
  addedAt: string;
}

export interface GuildConfig {
  id: string;
  name: string;
  icon: string | null;
  ownerId: string | null;
  memberCount: number;
  locale: 'en' | 'ar';
  enabled: boolean;
  modules: GuildModules;
  whitelist: WhitelistEntry[];
  logChannelId: string | null;
  channels: { moderation: string | null; members: string | null; messages: string | null; welcome: string | null };
  quarantineRoleId: string | null;
  punishment: { default: 'ban' | 'kick' | 'timeout'; escalate: boolean; notifyMember: boolean };
  raidMode: { active: boolean; since: string | null };
  lockdownSnapshot?: { verificationLevel: number } | null;
  preset?: 'strict' | 'balanced' | 'quiet';
  createdAt: string;
  updatedAt: string;
}

export interface Evidence {
  label: string;
  value: string;
}

export interface CaseRecord {
  id: string;
  guildId: string;
  module: ModuleKey | 'system';
  severity: Severity;
  title: string;
  titleKey?: string;
  titleVars?: Array<string | number>;
  detail: string;
  detailKey?: string;
  detailVars?: Array<string | number>;
  actorId: string | null;
  actorTag: string | null;
  targetId: string | null;
  targetTag: string | null;
  action: string;
  status: 'open' | 'resolved';
  dryRun: boolean;
  evidence: Evidence[];
  createdAt: string;
  resolvedAt: string | null;
  updatedAt?: string;
}

export interface ActivityEvent {
  id: number;
  guildId: string;
  ts: string;
  level: 'info' | 'warn' | 'critical';
  module: string;
  message: string;
  messageKey?: string;
  messageVars?: Array<string | number>;
  meta: Record<string, unknown> | null;
}

export interface AdminAction {
  id: string;
  ts: string;
  actorId: string;
  actorTag: string | null;
  action: string;
  scope: string | null;
  detail: string;
}

export interface EngineEventMeta {
  content?: string;
  mentions?: number;
  channelId?: string;
  channelName?: string;
  accountAgeDays?: number;
  isBot?: boolean;
  botTag?: string;
  adderId?: string | null;
  webhookId?: string;
  name?: string;
  count?: number;
}

export interface EngineEvent {
  guildId: string;
  type: EngineEventType;
  actorId: string | null;
  actorTag: string | null;
  targetId?: string | null;
  targetTag?: string | null;
  selfId?: string;
  meta?: EngineEventMeta;
}

export interface DecisionMeta {
  actorId?: string | null;
  targetId?: string | null;
  targetTag?: string | null;
  botId?: string;
  channelId?: string;
  preview?: string;
  count?: number;
  type?: string;
  raid?: boolean;
  accountAgeDays?: number | null;
  webhookId?: string;
  joinCount?: number;
}

export interface Decision {
  module: ModuleKey;
  severity: Severity;
  action: PunishmentAction;
  title: string;
  titleKey?: string;
  titleVars?: Array<string | number>;
  detail: string;
  detailKey?: string;
  detailVars?: Array<string | number>;
  reason?: string;
  timeoutMs?: number;
  escalate?: boolean;
  evidence: Evidence[];
  meta?: DecisionMeta;
}

export interface SessionUser {
  id: string;
  username: string;
  handle: string;
  avatar: string | null;
  isAdmin: boolean;
  guilds: Array<{ id: string; name: string; icon: string | null; owner: boolean; permissions: string }>;
}

export interface UserRecord {
  id: string;
  username: string;
  handle: string;
  avatar: string | null;
  createdAt: string;
  lastLoginAt: string;
  logins: number;
  onboarded: Record<string, boolean>;
}

export interface GuildStats {
  window: number;
  total: number;
  blocked: number;
  open: number;
  byModule: Record<string, number>;
  bySeverity: Record<string, number>;
  buckets: number[];
  score?: number;
  posture?: string;
}
