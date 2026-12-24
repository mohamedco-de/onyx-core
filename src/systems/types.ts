/** Types for the Onyx Core systems layer: activation, economy, tickets,
 *  giveaways, temporary voice and music. The protection modules keep their
 *  own types in ../types.ts; everything here lives in data/systems.json so a
 *  protection reset never touches a member's balance or an open ticket. */

export interface ActivationConfig {
  enabled: boolean;
  /** the channel the verify panel lives in */
  channelId: string | null;
  /** role handed out once a member verifies */
  roleId: string | null;
  /** button: one click. code: a code typed in the panel. dm: a 4-digit code
   *  the bot sends in a direct message and reads back from the same DM */
  mode: 'button' | 'code' | 'dm';
  code: string;
  /** accounts younger than this are turned away by the gate */
  minAccountAgeDays: number;
  /** strip every other role until the member verifies */
  stripRoles: boolean;
  /** wrong codes allowed before the gate stops answering, per member */
  maxAttempts: number;
  /** minutes a direct-message code stays valid */
  codeTtlMinutes?: number;
  /** only let verified members into the dashboard */
  gateDashboard?: boolean;
  verified: number;
  lastPanelAt: string | null;
}

export interface CurrencyStyle {
  name: string;
  nameAr: string;
  symbol: string;
  /** custom emoji id or url; null falls back to the symbol */
  icon: string | null;
}

export interface ShopItem {
  id: string;
  name: string;
  nameAr: string;
  description: string;
  price: number;
  roleId: string | null;
  /** null = unlimited */
  stock: number | null;
  sold: number;
}

export interface EconomyConfig {
  enabled: boolean;
  currency: CurrencyStyle;
  startBalance: number;
  daily: { amount: number; streakStep: number; streakMax: number; hours: number };
  work: { min: number; max: number; minutes: number };
  chat: { enabled: boolean; min: number; max: number; seconds: number };
  voice: { enabled: boolean; perMinute: number };
  transfer: { enabled: boolean; min: number; taxPercent: number };
  shop: ShopItem[];
}

export interface MemberProfile {
  userId: string;
  tag: string;
  balance: number;
  bank: number;
  xp: number;
  level: number;
  streak: number;
  lastDaily: string | null;
  lastWork: string | null;
  lastChat: string | null;
  totalEarned: number;
  totalSpent: number;
  messages: number;
  verified: boolean;
  /** seconds spent in voice channels, accumulated on leave */
  voiceSeconds: number;
  /** seconds seen streaming, and seconds seen playing, from presence updates */
  streamSeconds?: number;
  gameSeconds?: number;
  /** the games we have seen them play, for the variety badge */
  games?: string[];
  /** wrong verification codes so far, and when the last one happened */
  verifyFails?: number;
  verifyFailAt?: string | null;
  /** the 4-digit code sent in a DM, when it dies, and how many wrong tries */
  verifyCode?: string | null;
  verifyCodeExpiresAt?: string | null;
  verifyCodeTries?: number;
  joinedAt: string;
  inventory: Array<{ itemId: string; name: string; at: string }>;
}

export interface ShortcutEntry {
  id: string;
  /** the bare word someone types, e.g. "الساعات" */
  trigger: string;
  /** slash command name it runs, e.g. "profile" */
  command: string;
  /** fixed options handed to that command (ids for user/channel/role, text for the rest) */
  options: Record<string, string>;
  /** subcommand name, when the command has subcommands */
  sub?: string | null;
  /** only answer in this channel; null = any channel */
  channelId: string | null;
  enabled: boolean;
}

export interface ShortcutsConfig {
  enabled: boolean;
  entries: ShortcutEntry[];
}

export interface TicketConfig {
  enabled: boolean;
  categoryId: string | null;
  panelChannelId: string | null;
  supportRoleId: string | null;
  logChannelId: string | null;
  /** max open tickets per member, 0 = unlimited */
  maxPerMember: number;
  counter: number;
  /** panel wording; empty falls back to the built-in text */
  panelTitle: string;
  panelBody: string;
  buttonLabel: string;
  /** channel name pattern: {number} {user} {subject} */
  nameFormat: string;
  /** first message inside a new ticket: {user} {subject} */
  openMessage: string;
}

export interface TicketRecord {
  id: string;
  guildId: string;
  channelId: string;
  userId: string;
  userTag: string;
  subject: string;
  status: 'open' | 'claimed' | 'closed';
  claimedBy: string | null;
  claimedByTag: string | null;
  createdAt: string;
  closedAt: string | null;
  closedByTag: string | null;
  messages: number;
  rating: number | null;
  priority?: 'low' | 'normal' | 'high';
  cardMessageId?: string | null;
}

export interface GiveawayConfig {
  enabled: boolean;
  defaultMinutes: number;
  defaultWinners: number;
  emoji: string;
}

export interface GiveawayRecord {
  id: string;
  guildId: string;
  channelId: string;
  messageId: string | null;
  prize: string;
  winners: number;
  hostId: string;
  hostTag: string;
  endsAt: string;
  createdAt: string;
  status: 'running' | 'ended' | 'cancelled';
  entries: string[];
  winnerIds: string[];
  endedAt: string | null;
}

export interface VoiceConfig {
  enabled: boolean;
  /** members joining this channel get their own temporary room */
  hubChannelId: string | null;
  categoryId: string | null;
  nameTemplate: string;
  panelChannelId: string | null;
  defaultLimit: number;
  maxRoomsPerUser: number;
}

export interface VoiceRoom {
  channelId: string;
  guildId: string;
  ownerId: string;
  ownerTag: string;
  createdAt: string;
  locked: boolean;
  limit: number;
  name: string;
  /** text channel holding this room's control panel, if one was posted */
  panelChannelId: string | null;
}

export interface MusicConfig {
  enabled: boolean;
  djRoleId: string | null;
  defaultVolume: number;
  maxQueue: number;
}

export interface AiConfig {
  enabled: boolean;
  /** AES-256-GCM ciphertext of the guild's own Gemini key; never the raw key */
  keyCipher: string | null;
  /** last four characters, so the dashboard can show which key is loaded */
  keyHint: string | null;
  /** the guild owner's key, the guild owner's quota */
  model: string;
  capabilities: { answer: boolean; moderation: boolean; welcome: boolean };
  /** answers per day before the bot politely stops */
  dailyLimit: number;
  used: number;
  usedDay: string;
  lastCheck: { at: string; ok: boolean; note: string } | null;
}

export interface AutoLineConfig {
  enabled: boolean;
  /** the one channel the line lives in */
  channelId: string | null;
  /** image posted with every line */
  imageUrl: string;
  caption: string;
  /** when set, only this member's messages get a line */
  triggerUserId: string | null;
  /** delete the message that triggered the line, so the line stays last */
  deleteTrigger: boolean;
  /** minimum seconds between two lines in the channel */
  cooldownSeconds: number;
}

export interface SummonConfig {
  enabled: boolean;
  cooldownSeconds: number;
  /** how many members one call may pull */
  maxPerCall: number;
  /** also send the summoned member a DM */
  dm: boolean;
}

export interface BroadcastConfig {
  enabled: boolean;
  /** sealed bot token: the operator's own, encrypted at rest */
  tokenCipher: string | null;
  tokenHint: string | null;
  /** servers to leave out of every run */
  skipGuildIds: string[];
  /** seconds between two sends */
  throttleSeconds: number;
  lastRun: { at: string; sent: number; failed: number; skipped: number } | null;
}

export interface AfkEntry {
  userId: string;
  tag: string;
  reason: string;
  since: string;
}

export interface BroadcastRecord {
  id: string;
  at: string;
  by: string;
  message: string;
  sent: number;
  failed: number;
  skipped: number;
  lines: string[];
}

export interface PrefixConfig {
  /** the text prefix, empty string = prefix commands off */
  value: string;
}

export interface SelfRoleItem {
  roleId: string;
  label: string;
}

export interface SelfRolesConfig {
  enabled: boolean;
  channelId: string | null;
  messageId: string | null;
  items: SelfRoleItem[];
}

export interface WelcomeText {
  x: number;
  y: number;
  size: number;
  color: string;
  align: 'left' | 'center' | 'right';
}

export interface WelcomeConfig {
  enabled: boolean;
  channelId: string | null;
  /** uploaded file name under data/welcome, or an https URL */
  background: string | null;
  width: number;
  height: number;
  avatar: { x: number; y: number; size: number; ring: string | null };
  name: WelcomeText;
  /** the second line: {username}, {server} and friends */
  message: WelcomeText & { text: string };
  /** the line the bot also says in the channel, variables allowed */
  caption: string;
  /** leave message channel and text */
  goodbyeChannelId: string | null;
  goodbyeMessage: string;
  /** starboard channel and how many stars a message needs */
  starboardChannelId: string | null;
  starboardStars: number;
}

export interface ProfileRoomConfig {
  enabled: boolean;
  /** the one channel the plain-text triggers work in */
  channelId: string | null;
  /** delete the trigger message after the card is posted */
  deleteTrigger: boolean;
  /** seconds one member waits between cards */
  cooldownSeconds: number;
}

export interface CounterSlot {
  /** the voice channel whose name is kept in sync */
  channelId: string | null;
  /** name template; {count} is replaced with the number */
  template: string;
  /** short emoji shown before the bar: `💗┃All Members: 24` */
  emoji: string;
}

export interface CounterConfig {
  enabled: boolean;
  /** every member in the server */
  members: CounterSlot;
  /** members whose status is not offline */
  online: CounterSlot;
  /** human members only */
  humans: CounterSlot;
  /** bot accounts only */
  bots: CounterSlot;
  /** the server's permanent invite, shown as a locked voice channel */
  invite: CounterSlot;
  /** which counters the admin chose to run; anything off is deleted */
  kinds: { members: boolean; online: boolean; humans: boolean; bots: boolean; invite: boolean };
  /** invite code kept between restarts */
  inviteCode: string | null;
  /** text channel the permanent invite is created on */
  inviteChannelId: string | null;
}

export interface SystemsConfig {
  counters: CounterConfig;
  activation: ActivationConfig;
  economy: EconomyConfig;
  tickets: TicketConfig;
  giveaways: GiveawayConfig;
  voice: VoiceConfig;
  music: MusicConfig;
  ai: AiConfig;
  autoline: AutoLineConfig;
  summon: SummonConfig;
  broadcast: BroadcastConfig;
  prefix: PrefixConfig;
  selfRoles: SelfRolesConfig;
  welcome: WelcomeConfig;
  profileRoom: ProfileRoomConfig;
  shortcuts: ShortcutsConfig;
  backup: BackupConfig;
  watchdog: WatchdogConfig;
}

export interface WatchdogConfig {
  /** tell the owner when the bot was down or removed from a server */
  enabled: boolean;
}

export interface BackupConfig {
  /** take a backup on its own schedule */
  enabled: boolean;
  /** hours between automatic backups */
  intervalHours: number;
  /** ISO time of the last automatic backup */
  lastAt: string | null;
}

export type SystemKey = keyof SystemsConfig;
