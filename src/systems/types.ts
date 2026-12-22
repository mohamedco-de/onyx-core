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
  /** button: one click. code: the member types a short code from the panel */
  mode: 'button' | 'code';
  code: string;
  /** accounts younger than this are turned away by the gate */
  minAccountAgeDays: number;
  /** strip every other role until the member verifies */
  stripRoles: boolean;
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
  joinedAt: string;
  inventory: Array<{ itemId: string; name: string; at: string }>;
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

export interface SystemsConfig {
  activation: ActivationConfig;
  economy: EconomyConfig;
  tickets: TicketConfig;
  giveaways: GiveawayConfig;
  voice: VoiceConfig;
  music: MusicConfig;
  ai: AiConfig;
}

export type SystemKey = keyof SystemsConfig;
