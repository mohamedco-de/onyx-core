import type { CaseRecord, SessionUser } from '../types';
import type { Store } from '../db/store';
import type { SystemsStore } from '../db/systems';

export const DEMO_USER: SessionUser = {
  id: '100000000000000001',
  username: 'Demo Owner',
  handle: 'demo',
  avatar: null,
  isAdmin: true,
  guilds: [
    { id: '1180000000000000001', name: 'Onyx Labs', owner: true, permissions: '32', icon: null },
    { id: '1180000000000000002', name: 'Capy Hub', owner: true, permissions: '32', icon: null },
    { id: '1180000000000000003', name: 'Nebula Market', owner: false, permissions: '32', icon: null },
  ],
};

const HOUR = 60 * 60 * 1000;

interface DemoCase {
  hoursAgo: number;
  module: CaseRecord['module'];
  severity: CaseRecord['severity'];
  title: string;
  detail: string;
  actorId: string | null;
  actorTag: string | null;
  action: string;
  status: CaseRecord['status'];
  evidence: CaseRecord['evidence'];
}

const CASES: DemoCase[] = [
  {
    hoursAgo: 1.2, module: 'antinuke', severity: 'critical', title: 'Nuke pattern detected',
    detail: 'vex.control performed 7 destructive actions across 1m: 4 channels deleted, 3 roles deleted.',
    actorId: '312905774418231296', actorTag: 'vex.control', action: 'ban', status: 'open',
    evidence: [
      { label: 'Trigger', value: '4x channelDelete / limit 3' },
      { label: 'Burst', value: '7 actions / limit 7' },
      { label: 'Rollback', value: '2 bans reversed' },
      { label: 'Outcome', value: 'banned' },
    ],
  },
  {
    hoursAgo: 2.4, module: 'antispam', severity: 'medium', title: 'Spam blocked',
    detail: 'promo.nexus: 9 messages in 5s, 7 duplicate messages, 7 mentions, Discord invite posted.',
    actorId: '771204559308177410', actorTag: 'promo.nexus', action: 'timeout', status: 'open',
    evidence: [
      { label: 'Rate', value: '9 / 6 per 5s' },
      { label: 'Duplicates', value: '7' },
      { label: 'Outcome', value: 'timed out 10m' },
    ],
  },
  {
    hoursAgo: 3.1, module: 'antiraid', severity: 'medium', title: 'New account blocked',
    detail: 'join_wave_04 joined with a 1-day-old account (minimum 7).',
    actorId: '984510221183746051', actorTag: 'join_wave_04', action: 'kick', status: 'resolved',
    evidence: [
      { label: 'Account age', value: '1d' },
      { label: 'Raid mode', value: 'active' },
    ],
  },
  {
    hoursAgo: 4.6, module: 'webhookguard', severity: 'high', title: 'Webhook created by unauthorised member',
    detail: 'mod.alex created webhook "alerts" in #general. Webhook deleted before first use.',
    actorId: '440918237751328801', actorTag: 'mod.alex', action: 'delete-webhook', status: 'open',
    evidence: [
      { label: 'Webhook', value: 'hook_9921' },
      { label: 'Channel', value: 'general' },
      { label: 'Outcome', value: 'webhook deleted' },
    ],
  },
  {
    hoursAgo: 5.1, module: 'automod', severity: 'critical', title: 'Phishing link blocked',
    detail: 'promo.nexus posted discord-gift.ru/claim — matched the nitro-bait pattern, message deleted and member timed out.',
    actorId: '771204559308177410', actorTag: 'promo.nexus', action: 'timeout', status: 'open',
    evidence: [
      { label: 'Phishing host', value: 'discord-gift.ru' },
      { label: 'Outcome', value: 'message removed, timed out 10m' },
    ],
  },
  {
    hoursAgo: 6.2, module: 'antiraid', severity: 'critical', title: 'Raid detected',
    detail: '10 joins in 30s. Lockdown engaged, verification raised to Highest, 8 invites cleared.',
    actorId: null, actorTag: null, action: 'lockdown', status: 'open',
    evidence: [
      { label: 'Join rate', value: '10 / 30s' },
      { label: 'Lockdown', value: 'engaged' },
      { label: 'Invites', value: '8 deleted' },
    ],
  },
  {
    hoursAgo: 7.3, module: 'automod', severity: 'medium', title: 'AutoMod blocked a message',
    detail: 'A member sent a 100% caps message (64 letters) in #general.',
    actorId: '603811477222719500', actorTag: 'sara.ops', action: 'delete-message', status: 'resolved',
    evidence: [
      { label: 'Caps', value: '100% of 64 letters' },
      { label: 'Outcome', value: 'message deleted' },
    ],
  },
  {
    hoursAgo: 8.4, module: 'massdelete', severity: 'high', title: 'Mass message deletion',
    detail: 'mod.alex deleted 14 messages in #general within 20s.',
    actorId: '440918237751328801', actorTag: 'mod.alex', action: 'timeout', status: 'open',
    evidence: [
      { label: 'Deletions', value: '14 / 8' },
      { label: 'Channel', value: 'general' },
      { label: 'Outcome', value: 'timed out 30m' },
    ],
  },
  {
    hoursAgo: 9.8, module: 'antinuke', severity: 'high', title: 'Mass channel deletion',
    detail: 'vex.control exceeded the channelDelete limit: 4 in 1m.',
    actorId: '312905774418231296', actorTag: 'vex.control', action: 'ban', status: 'resolved',
    evidence: [
      { label: 'Trigger', value: '4x channelDelete / limit 3' },
      { label: 'Outcome', value: 'banned' },
    ],
  },
  {
    hoursAgo: 11.3, module: 'botguard', severity: 'high', title: 'Unauthorised bot added',
    detail: 'A bot application was added by an account that is not on the whitelist.',
    actorId: '603811477222719500', actorTag: 'sara.ops', action: 'kick', status: 'resolved',
    evidence: [
      { label: 'Bot', value: 'verify-helper' },
      { label: 'Outcome', value: 'kicked' },
    ],
  },
  {
    hoursAgo: 13.1, module: 'automod', severity: 'low', title: 'Invite link removed',
    detail: 'A member posted discord.gg/claim-fast in #general.',
    actorId: '771204559308177410', actorTag: 'promo.nexus', action: 'delete-message', status: 'resolved',
    evidence: [{ label: 'Invite', value: 'claim-fast' }],
  },
  {
    hoursAgo: 15.6, module: 'antiraid', severity: 'high', title: 'Raid join removed',
    detail: '3 accounts from the same wave were removed during lockdown.',
    actorId: '984510221183746051', actorTag: 'join_wave_04', action: 'kick', status: 'resolved',
    evidence: [
      { label: 'Accounts', value: '3' },
      { label: 'Raid mode', value: 'active' },
    ],
  },
  {
    hoursAgo: 16.4, module: 'automod', severity: 'low', title: 'Emoji flood removed',
    detail: '14 emojis in one message in #media.',
    actorId: '440918237751328801', actorTag: 'mod.alex', action: 'delete-message', status: 'resolved',
    evidence: [
      { label: 'Emojis', value: '14 / 8' },
      { label: 'Outcome', value: 'message deleted' },
    ],
  },
  {
    hoursAgo: 18.2, module: 'antinuke', severity: 'low', title: 'Whitelisted action spike',
    detail: 'Owner deleted 3 channels during a restructure. Logged, not punished.',
    actorId: '100000000000000001', actorTag: 'demo-user', action: 'alert', status: 'resolved',
    evidence: [{ label: 'Count', value: '3 / 3' }],
  },
  {
    hoursAgo: 21.5, module: 'antispam', severity: 'medium', title: 'Mention spam blocked',
    detail: 'An account mentioned 14 members in one message and repeated it 4 times.',
    actorId: '440918237751328801', actorTag: 'mod.alex', action: 'timeout', status: 'resolved',
    evidence: [
      { label: 'Mentions', value: '14 / 6' },
      { label: 'Outcome', value: 'timed out 10m' },
    ],
  },
];

const ACTIVITY: Array<{ hoursAgo: number; level: 'info' | 'warn' | 'critical'; module: string; message: string; messageKey?: string }> = [
  { hoursAgo: 0.4, level: 'info', module: 'system', messageKey: 'demo.act.1', message: 'Heartbeat — audit log listener healthy, 0 dropped events' },
  { hoursAgo: 1.2, level: 'critical', module: 'antinuke', messageKey: 'demo.act.2', message: 'Nuke pattern detected — vex.control banned, 2 bans rolled back' },
  { hoursAgo: 2.4, level: 'warn', module: 'antispam', messageKey: 'demo.act.3', message: 'Spam blocked — promo.nexus timed out 10m for invite spam' },
  { hoursAgo: 3.1, level: 'warn', module: 'antiraid', messageKey: 'demo.act.4', message: 'New account blocked — 1-day-old account kicked during raid mode' },
  { hoursAgo: 4.6, level: 'warn', module: 'webhookguard', messageKey: 'demo.act.5', message: 'Webhook deleted — "alerts" created outside the whitelist' },
  { hoursAgo: 5.1, level: 'critical', module: 'automod', messageKey: 'demo.act.6', message: 'Phishing link blocked — discord-gift.ru removed, member timed out' },
  { hoursAgo: 5.9, level: 'info', module: 'antiraid', messageKey: 'demo.act.7', message: 'Lockdown lifted — verification level restored to High' },
  { hoursAgo: 6.2, level: 'critical', module: 'antiraid', messageKey: 'demo.act.8', message: 'Raid detected — 10 joins in 30s, lockdown engaged' },
  { hoursAgo: 7.3, level: 'warn', module: 'automod', messageKey: 'demo.act.9', message: 'AutoMod blocked a message — 100% caps in #general' },
  { hoursAgo: 8.4, level: 'warn', module: 'massdelete', messageKey: 'demo.act.10', message: 'Mass deletion stopped — 14 messages purged in #general' },
  { hoursAgo: 9.8, level: 'warn', module: 'antinuke', messageKey: 'demo.act.11', message: 'Mass channel deletion — 4 channels deleted by vex.control' },
  { hoursAgo: 11.3, level: 'warn', module: 'botguard', messageKey: 'demo.act.12', message: 'Unauthorised bot removed — verify-helper kicked' },
  { hoursAgo: 13.1, level: 'info', module: 'automod', messageKey: 'demo.act.13', message: 'Invite link removed in #general' },
  { hoursAgo: 15.6, level: 'warn', module: 'antiraid', messageKey: 'demo.act.14', message: 'Raid join removed — 3 accounts from the same wave' },
  { hoursAgo: 16.4, level: 'info', module: 'automod', messageKey: 'demo.act.15', message: 'Emoji flood removed — 14 emojis in #media' },
  { hoursAgo: 18.2, level: 'info', module: 'antinuke', messageKey: 'demo.act.16', message: 'Whitelisted action spike — owner deleted 3 channels, no punishment' },
  { hoursAgo: 19.4, level: 'info', module: 'whitelist', messageKey: 'demo.act.17', message: 'sara.ops whitelisted by Mohamed' },
  { hoursAgo: 21.5, level: 'warn', module: 'antispam', messageKey: 'demo.act.18', message: 'Mention spam blocked — 14 mentions in one message' },
  { hoursAgo: 23.1, level: 'info', module: 'system', messageKey: 'demo.act.19', message: 'Onyx Core deployed to Onyx Labs' },
];

export function seed(store: Store): SessionUser {
  const primary = store.ensureGuild('1180000000000000001', {
    name: 'Onyx Labs',
    ownerId: DEMO_USER.id,
    memberCount: 4820,
    locale: 'ar',
  });
  store.ensureGuild('1180000000000000002', { name: 'Capy Hub', ownerId: DEMO_USER.id, memberCount: 11240 });
  const third = store.ensureGuild('1180000000000000003', { name: 'Nebula Market', memberCount: 2180 });
  store.upsertGuild(third.id, { modules: { antiraid: { enabled: false }, automod: { enabled: false } } });
  store.upsertGuild(primary.id, { logChannelId: '1180000000000000912' });

  if (primary.whitelist.length === 0) {
    store.addWhitelist(primary.id, { userId: DEMO_USER.id, tag: 'mohamed', note: 'Owner', addedBy: 'system' });
    store.addWhitelist(primary.id, {
      userId: '603811477222719500',
      tag: 'sara.ops',
      note: 'Ops lead, night shift',
      addedBy: 'Mohamed',
    });
  }

  if (store.listCases({ guildId: primary.id, limit: 1 }).total === 0) {
    for (const item of [...CASES].sort((a, b) => b.hoursAgo - a.hoursAgo)) {
      const record = store.addCase({
        guildId: primary.id,
        module: item.module,
        severity: item.severity,
        title: item.title,
        detail: item.detail,
        actorId: item.actorId,
        actorTag: item.actorTag,
        action: item.action,
        status: item.status,
        evidence: item.evidence,
      });
      record.createdAt = new Date(Date.now() - item.hoursAgo * HOUR).toISOString();
      if (item.status === 'resolved') {
        record.resolvedAt = new Date(Date.now() - item.hoursAgo * HOUR + 22 * 60000).toISOString();
      }
    }
  }

  if (store.listEvents({ guildId: primary.id, limit: 1 }).length === 0) {
    for (const item of ACTIVITY) {
      store.addEvent({
        guildId: primary.id,
        ts: new Date(Date.now() - item.hoursAgo * HOUR).toISOString(),
        level: item.level,
        module: item.module,
        message: item.message,
        messageKey: item.messageKey,
      });
    }
  }

  if (store.listAdminActions(1).length === 0) {
    const adminLog = [
      { hoursAgo: 2.1, action: 'automod-sync', scope: 'Onyx Labs', detail: '3 rules created, 1 updated' },
      { hoursAgo: 6.8, action: 'restore-defaults', scope: 'Nebula Market', detail: 'modules restored' },
      { hoursAgo: 19.5, action: 'enable-protection', scope: 'Onyx Labs', detail: '' },
      { hoursAgo: 26.0, action: 'disable-protection', scope: 'Nebula Market', detail: 'paused during migration' },
    ];
    for (const item of adminLog) {
      const record = store.addAdminAction({
        actorId: DEMO_USER.id,
        actorTag: 'Mohamed',
        action: item.action,
        scope: item.scope,
        detail: item.detail,
      });
      record.ts = new Date(Date.now() - item.hoursAgo * HOUR).toISOString();
    }
  }

  store.data.events.sort((a, b) => (a.ts < b.ts ? 1 : -1));
  store.data.cases.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  store.save(true);
  return DEMO_USER;
}

/* ------------------------------------------------------------------ systems */

export interface DemoChannel {
  id: string;
  name: string;
  type: number;
}

export interface DemoRole {
  id: string;
  name: string;
}

const GUILD = '1180000000000000001';

export const DEMO_CHANNELS: DemoChannel[] = [
  { id: '1180000000000000101', name: 'welcome', type: 0 },
  { id: '1180000000000000102', name: 'verify', type: 0 },
  { id: '1180000000000000103', name: 'open-a-ticket', type: 0 },
  { id: '1180000000000000104', name: 'announcements', type: 0 },
  { id: '1180000000000000105', name: 'onyx-logs', type: 0 },
  { id: '1180000000000000106', name: 'transcripts', type: 0 },
  { id: '1180000000000000107', name: 'voice-control', type: 0 },
  { id: '1180000000000000111', name: 'Join to create', type: 2 },
  { id: '1180000000000000112', name: 'Lounge', type: 2 },
  { id: '1180000000000000113', name: 'Gaming', type: 2 },
  { id: '1180000000000000121', name: 'Tickets', type: 4 },
  { id: '1180000000000000122', name: 'Voice rooms', type: 4 },
  { id: '1180000000000000123', name: 'Support', type: 4 },
];

export const DEMO_ROLES: DemoRole[] = [
  { id: '1180000000000000201', name: 'Owner' },
  { id: '1180000000000000202', name: 'Admin' },
  { id: '1180000000000000203', name: 'Moderator' },
  { id: '1180000000000000204', name: 'Verified' },
  { id: '1180000000000000205', name: 'DJ' },
  { id: '1180000000000000206', name: 'VIP' },
  { id: '1180000000000000207', name: 'Member' },
];

/** Fill the systems store so every new page has something real to show. */
export function seedSystems(systems: SystemsStore): void {
  const cfg = systems.getGuild(GUILD);
  systems.patchGuild(GUILD, {
    ai: {
      ...cfg.ai,
      enabled: true,
      keyCipher: null,
      keyHint: null,
      model: 'gemini-2.0-flash',
      capabilities: { answer: true, moderation: false, welcome: false },
      dailyLimit: 200,
      used: 37,
      usedDay: new Date().toISOString().slice(0, 10),
      lastCheck: { at: new Date().toISOString(), ok: true, note: 'Key works.' },
    },
    activation: {
      ...cfg.activation,
      enabled: true,
      channelId: '1180000000000000102',
      roleId: '1180000000000000204',
      mode: 'button',
      minAccountAgeDays: 3,
      stripRoles: true,
      verified: 412,
      lastPanelAt: new Date().toISOString(),
    },
    economy: {
      ...cfg.economy,
      enabled: true,
      currency: { name: 'Onyx Coin', nameAr: 'أونكس كوين', symbol: '◈', icon: null },
      shop: [
        { id: 'item1', name: 'VIP role', nameAr: 'رتبة VIP', description: 'Coloured name and a private lounge', price: 5000, roleId: '1180000000000000206', stock: 25, sold: 7 },
        { id: 'item2', name: 'Custom colour', nameAr: 'لون مخصص', description: 'Pick any hex colour for your name', price: 2500, roleId: null, stock: null, sold: 12 },
        { id: 'item3', name: 'DJ access', nameAr: 'صلاحية DJ', description: 'Control the music without the queue', price: 1200, roleId: '1180000000000000205', stock: null, sold: 31 },
      ],
    },
    tickets: {
      ...cfg.tickets,
      enabled: true,
      categoryId: '1180000000000000121',
      panelChannelId: '1180000000000000103',
      supportRoleId: '1180000000000000203',
      logChannelId: '1180000000000000106',
      maxPerMember: 1,
      counter: 148,
    },
    giveaways: { ...cfg.giveaways, enabled: true, defaultMinutes: 60, defaultWinners: 1, emoji: '🎉' },
    voice: {
      ...cfg.voice,
      enabled: true,
      hubChannelId: '1180000000000000111',
      categoryId: '1180000000000000122',
      panelChannelId: '1180000000000000107',
      nameTemplate: "{user}'s room",
      defaultLimit: 0,
      maxRoomsPerUser: 1,
    },
    music: { ...cfg.music, enabled: true, djRoleId: '1180000000000000205', defaultVolume: 60, maxQueue: 100 },
  });

  const people = [
    ['1000000000000000101', 'mohamed', 18420, 12, 62, 2440, 31],
    ['1000000000000000102', 'layla.k', 12780, 10, 48, 1980, 24],
    ['1000000000000000103', 'vex', 9640, 9, 51, 1420, 19],
    ['1000000000000000104', 'noor', 8115, 8, 33, 1210, 16],
    ['1000000000000000105', 'sajjad', 7640, 8, 41, 1180, 22],
    ['1000000000000000106', 'omar', 5920, 7, 27, 890, 12],
    ['1000000000000000107', 'hana', 4810, 6, 19, 640, 9],
    ['1000000000000000108', 'ziad', 3640, 6, 22, 520, 14],
    ['1000000000000000109', 'malak', 2870, 5, 16, 410, 7],
    ['1000000000000000110', 'yousef', 1980, 4, 12, 260, 5],
    ['1000000000000000111', 'tarek', 1240, 3, 9, 180, 4],
    ['1000000000000000112', 'farah', 780, 2, 6, 90, 3],
  ] as const;

  for (const [id, tag, balance, level, streak, messages, xp] of people) {
    const profile = systems.profile(GUILD, id, tag);
    profile.balance = balance;
    profile.level = level;
    profile.streak = streak;
    profile.messages = messages;
    profile.xp = xp;
    profile.totalEarned = balance * 2;
    profile.verified = true;
    profile.lastDaily = new Date(Date.now() - 6 * 3600_000).toISOString();
  }
  systems.save();

  const now = Date.now();
  const hoursAgo = (hours: number): string => new Date(now - hours * 3600_000).toISOString();
  systems.addTicket({
    id: 'T-0146', guildId: GUILD, channelId: '1180000000000000301', userId: '1000000000000000102', userTag: 'layla.k',
    subject: 'Bought VIP and the role never arrived', status: 'open', claimedBy: null, claimedByTag: null,
    createdAt: hoursAgo(2.4), closedAt: null, closedByTag: null, messages: 6, rating: null,
  });
  systems.addTicket({
    id: 'T-0147', guildId: GUILD, channelId: '1180000000000000302', userId: '1000000000000000106', userTag: 'omar',
    subject: 'Server invite is not working', status: 'claimed', claimedBy: '1000000000000000105', claimedByTag: 'sajjad',
    createdAt: hoursAgo(1.1), closedAt: null, closedByTag: null, messages: 3, rating: null,
  });
  systems.addTicket({
    id: 'T-0145', guildId: GUILD, channelId: '1180000000000000303', userId: '1000000000000000107', userTag: 'hana',
    subject: 'Report a member for spam', status: 'closed', claimedBy: '1000000000000000105', claimedByTag: 'sajjad',
    createdAt: hoursAgo(9), closedAt: hoursAgo(7.5), closedByTag: 'sajjad', messages: 14, rating: 5,
  });
  systems.addTicket({
    id: 'T-0144', guildId: GUILD, channelId: '1180000000000000304', userId: '1000000000000000108', userTag: 'ziad',
    subject: 'Boost perk question', status: 'closed', claimedBy: null, claimedByTag: null,
    createdAt: hoursAgo(26), closedAt: hoursAgo(25), closedByTag: 'mohamed', messages: 5, rating: 4,
  });

  systems.addGiveaway({
    id: 'G-001', guildId: GUILD, channelId: '1180000000000000104', messageId: '1180000000000000401',
    prize: 'Discord Nitro — 1 month', winners: 1, hostId: '1000000000000000101', hostTag: 'mohamed',
    endsAt: new Date(now + 3 * 3600_000).toISOString(), createdAt: hoursAgo(1.5), status: 'running',
    entries: Array.from({ length: 84 }, (_value, index) => `10000000000000001${String(index).padStart(2, '0')}`),
    winnerIds: [], endedAt: null,
  });
  systems.addGiveaway({
    id: 'G-002', guildId: GUILD, channelId: '1180000000000000104', messageId: '1180000000000000402',
    prize: 'VIP role for a month', winners: 3, hostId: '1000000000000000105', hostTag: 'sajjad',
    endsAt: new Date(now + 26 * 3600_000).toISOString(), createdAt: hoursAgo(4), status: 'running',
    entries: Array.from({ length: 137 }, (_value, index) => `10000000000000002${String(index).padStart(2, '0')}`),
    winnerIds: [], endedAt: null,
  });
  systems.addGiveaway({
    id: 'G-000', guildId: GUILD, channelId: '1180000000000000104', messageId: '1180000000000000400',
    prize: 'Onyx Core hoodie', winners: 2, hostId: '1000000000000000101', hostTag: 'mohamed',
    endsAt: hoursAgo(20), createdAt: hoursAgo(44), status: 'ended',
    entries: Array.from({ length: 212 }, (_value, index) => `10000000000000003${String(index).padStart(2, '0')}`),
    winnerIds: ['1000000000000000104', '1000000000000000109'], endedAt: hoursAgo(20),
  });

  for (const room of [
    { channelId: '1180000000000000501', ownerId: '1000000000000000103', ownerTag: 'vex', name: "vex's room", locked: false, limit: 0 },
    { channelId: '1180000000000000502', ownerId: '1000000000000000107', ownerTag: 'hana', name: 'study session', locked: true, limit: 5 },
    { channelId: '1180000000000000503', ownerId: '1000000000000000108', ownerTag: 'ziad', name: 'ranked grind', locked: false, limit: 4 },
  ]) {
    systems.addRoom({
      guildId: GUILD,
      createdAt: hoursAgo(1.2),
      panelChannelId: '1180000000000000107',
      ...room,
    });
  }
}
