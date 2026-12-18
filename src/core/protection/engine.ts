import type { Decision, EngineEvent, EngineEventType, GuildConfig, Severity } from '../../types';
import type { Store } from '../../db/store';

export const DESTRUCTIVE: EngineEventType[] = [
  'channelDelete',
  'roleDelete',
  'ban',
  'kick',
  'channelCreate',
  'roleCreate',
  'webhookCreate',
  'emojiDelete',
];

const INVITE_RE = /(?:discord\.(?:gg|com\/invite|me)\/)([a-z0-9-]{2,32})/i;
const HOST_RE = /(?:https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,})(?:\/[^\s]*)?/gi;

const SEVERITY_ORDER: Record<Severity, number> = { low: 1, medium: 2, high: 3, critical: 4 };

export function humanDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.round(minutes / 60)}h`;
}

class WindowSet {
  private map = new Map<string, number[]>();

  hit(key: string, now: number, windowMs: number): number {
    const arr = this.map.get(key) ?? [];
    const cutoff = now - windowMs;
    while (arr.length && (arr[0] as number) < cutoff) arr.shift();
    arr.push(now);
    this.map.set(key, arr);
    return arr.length;
  }

  count(key: string, now: number, windowMs: number): number {
    const arr = this.map.get(key) ?? [];
    const cutoff = now - windowMs;
    return arr.filter((ts) => ts >= cutoff).length;
  }

  entries(): IterableIterator<[string, number[]]> {
    return this.map.entries();
  }

  sweep(now: number, maxAgeMs: number): void {
    for (const [key, arr] of this.map) {
      const kept = arr.filter((ts) => ts >= now - maxAgeMs);
      if (kept.length) this.map.set(key, kept);
      else this.map.delete(key);
    }
  }
}

export interface EngineState {
  raidActive: boolean;
  counters: Record<string, Record<string, number>>;
}

export interface EngineOptions {
  store: Store;
  now?: () => number;
}

export class ProtectionEngine {
  private readonly store: Store;
  private readonly now: () => number;
  private readonly actions = new WindowSet();
  private readonly messages = new WindowSet();
  private readonly joins = new WindowSet();
  private readonly duplicates = new Map<string, { fingerprint: string; count: number; ts: number }>();
  private readonly raidState = new Map<string, { since: number; count: number; lastJoin: number }>();
  private readonly cooldowns = new Map<string, number>();
  private lastSweep = 0;

  constructor({ store, now = () => Date.now() }: EngineOptions) {
    this.store = store;
    this.now = now;
  }

  private maybeSweep(now: number): void {
    if (now - this.lastSweep < 60000) return;
    this.lastSweep = now;
    this.actions.sweep(now, 10 * 60 * 1000);
    this.messages.sweep(now, 10 * 60 * 1000);
    this.joins.sweep(now, 10 * 60 * 1000);
    if (this.duplicates.size > 5000) this.duplicates.clear();
  }

  isTrusted(guildId: string, userId: string | null, selfId?: string): boolean {
    if (!userId) return false;
    if (selfId && userId === selfId) return true;
    return this.store.isWhitelisted(guildId, userId);
  }

  priorOffences(guildId: string, actorId: string | null): number {
    if (!actorId) return 0;
    const cutoff = this.now() - 24 * 60 * 60 * 1000;
    return this.store.data.cases.filter(
      (record) =>
        record.guildId === guildId &&
        record.actorId === actorId &&
        record.action !== 'alert' &&
        !record.dryRun &&
        new Date(record.createdAt).getTime() >= cutoff,
    ).length;
  }

  raidActive(guildId: string): boolean {
    const guild = this.store.getGuild(guildId);
    if (!guild) return false;
    const state = this.raidState.get(guildId);
    if (!state) return false;
    if (this.now() - state.lastJoin > guild.modules.antiraid.raidCooldownMs) {
      this.raidState.delete(guildId);
      return false;
    }
    return true;
  }

  state(guildId: string): EngineState {
    const guild = this.store.getGuild(guildId);
    const now = this.now();
    const counters: Record<string, Record<string, number>> = {};
    if (guild) {
      for (const type of DESTRUCTIVE) counters[type] = {};
      for (const [key, arr] of this.actions.entries()) {
        const [guildKey, type, actor] = key.split('|');
        if (guildKey !== guildId || !type || !actor || !counters[type]) continue;
        const windowMs = guild.modules.antinuke.thresholds[type]?.windowMs ?? 60000;
        const live = arr.filter((ts) => ts >= now - windowMs).length;
        if (live) (counters[type] as Record<string, number>)[actor] = live;
      }
    }
    return { raidActive: this.raidActive(guildId), counters };
  }

  evaluate(event: EngineEvent): Decision[] {
    const now = this.now();
    this.maybeSweep(now);

    const guild = this.store.getGuild(event.guildId);
    if (!guild || guild.enabled === false) return [];
    const modules = guild.modules;
    const trusted = this.isTrusted(event.guildId, event.actorId, event.selfId);
    const decisions: Decision[] = [];

    switch (event.type) {
      case 'channelDelete':
      case 'roleDelete':
      case 'ban':
      case 'kick':
      case 'channelCreate':
      case 'roleCreate':
      case 'webhookCreate':
      case 'emojiDelete': {
        if (modules.antinuke.enabled) {
          const decision = this.antiNuke(event, guild, trusted, now);
          if (decision) decisions.push(decision);
        }
        if (event.type === 'webhookCreate' && modules.webhookguard.enabled && !trusted) {
          decisions.push(this.webhookGuard(event, guild));
        }
        break;
      }

      case 'memberJoin': {
        if (modules.antiraid.enabled) {
          const decision = this.antiRaid(event, guild, trusted, now);
          if (decision) decisions.push(decision);
        }
        if (event.meta?.isBot && modules.botguard.enabled && !trusted) {
          decisions.push(this.botGuard(event, guild));
        }
        break;
      }

      case 'message': {
        if (modules.antispam.enabled && !trusted) {
          const decision = this.antiSpam(event, guild, now);
          if (decision) decisions.push(decision);
        }
        if (modules.automod.enabled && !trusted) {
          const decision = this.autoMod(event, guild);
          if (decision) decisions.push(decision);
        }
        break;
      }

      case 'messageDelete': {
        if (modules.massdelete.enabled && !trusted) {
          const decision = this.massDelete(event, guild, now);
          if (decision) decisions.push(decision);
        }
        break;
      }

      default:
        break;
    }

    // One punishment per actor per module per minute.
    const filtered: Decision[] = [];
    for (const decision of decisions) {
      const key = `${event.guildId}|${decision.module}|${event.actorId ?? 'system'}`;
      const last = this.cooldowns.get(key) ?? 0;
      if (now - last < 60000) continue;
      filtered.push(decision);
      if (decision.action !== 'alert') this.cooldowns.set(key, now);
    }
    return filtered;
  }

  /* -------------------------------------------------------------- anti-nuke */

  private antiNuke(event: EngineEvent, guild: GuildConfig, trusted: boolean, now: number): Decision | null {
    const cfg = guild.modules.antinuke;
    const threshold = cfg.thresholds[event.type];
    if (!threshold) return null;

    const key = `${event.guildId}|${event.type}|${event.actorId ?? 'unknown'}`;
    const hits = this.actions.hit(key, now, threshold.windowMs);
    const burstKey = `${event.guildId}|burst|${event.actorId ?? 'unknown'}`;
    const burstHits = this.actions.hit(burstKey, now, cfg.burst.windowMs);

    const overLimit = hits > threshold.count;
    const overBurst = burstHits > cfg.burst.count;

    if (trusted) {
      if (!overLimit) return null;
      return {
        module: 'antinuke',
        severity: 'low',
        action: 'alert',
        title: 'Whitelisted action spike',
        detail: `${event.actorTag ?? event.actorId ?? 'unknown'} hit ${hits}x ${event.type} in ${humanDuration(threshold.windowMs)} while whitelisted. No punishment applied.`,
        evidence: [
          { label: 'Actor', value: event.actorId ?? 'unknown' },
          { label: 'Type', value: event.type },
          { label: 'Count', value: `${hits} / ${threshold.count}` },
        ],
      };
    }

    if (!overLimit && !overBurst) return null;

    const offence = this.priorOffences(event.guildId, event.actorId);
    let punishment: Decision['action'] = cfg.punishment;
    if (guild.punishment.escalate && offence >= 1) punishment = 'ban';

    return {
      module: 'antinuke',
      severity: overBurst ? 'critical' : 'high',
      action: punishment,
      title: overBurst ? 'Nuke pattern detected' : `Mass ${labelFor(event.type)}`,
      detail: overBurst
        ? `${event.actorTag ?? event.actorId ?? 'unknown'} performed ${burstHits} destructive actions across ${humanDuration(cfg.burst.windowMs)}.`
        : `${event.actorTag ?? event.actorId ?? 'unknown'} exceeded the ${event.type} limit: ${hits} in ${humanDuration(threshold.windowMs)}.`,
      reason: `Onyx Core anti-nuke: ${hits}x ${event.type} within ${humanDuration(threshold.windowMs)}`,
      escalate: offence >= 1,
      evidence: [
        { label: 'Actor', value: event.actorId ?? 'unknown' },
        { label: 'Trigger', value: `${hits}x ${event.type} / limit ${threshold.count}` },
        { label: 'Burst', value: `${burstHits} actions / limit ${cfg.burst.count}` },
        { label: 'Prior offences', value: String(offence) },
      ],
      meta: {
        actorId: event.actorId,
        targetId: event.targetId ?? null,
        targetTag: event.targetTag ?? null,
        count: hits,
        type: event.type,
      },
    };
  }

  /* -------------------------------------------------------------- anti-raid */

  private antiRaid(event: EngineEvent, guild: GuildConfig, trusted: boolean, now: number): Decision | null {
    const cfg = guild.modules.antiraid;
    const key = `${event.guildId}|joins`;
    const joins = this.joins.hit(key, now, cfg.joinRate.windowMs);

    const wasActive = this.raidActive(event.guildId);
    let raid = this.raidState.get(event.guildId);

    if (joins >= cfg.joinRate.count) {
      raid = raid ?? { since: now, count: 0, lastJoin: now };
      raid.lastJoin = now;
      raid.count += 1;
      this.raidState.set(event.guildId, raid);
    } else if (raid) {
      raid.lastJoin = now;
    }

    const accountAgeDays = event.meta?.accountAgeDays ?? null;
    const youngAccount = accountAgeDays !== null && accountAgeDays < cfg.minAccountAgeDays;
    const activeRaid = this.raidActive(event.guildId);

    if (trusted) return null;
    if (!activeRaid && !(cfg.strictNewAccounts && youngAccount)) return null;

    if (activeRaid && !wasActive) {
      return {
        module: 'antiraid',
        severity: 'critical',
        action: cfg.lockdown ? 'lockdown' : 'alert',
        title: 'Raid detected',
        detail: `${joins} joins in ${humanDuration(cfg.joinRate.windowMs)}. Lockdown engaged${cfg.lockdown ? ' and new joins are being removed' : ''}.`,
        reason: `Onyx Core anti-raid: ${joins} joins in ${humanDuration(cfg.joinRate.windowMs)}`,
        evidence: [
          { label: 'Join rate', value: `${joins} / ${cfg.joinRate.windowMs / 1000}s` },
          { label: 'Trigger member', value: event.actorTag ?? event.actorId ?? 'unknown' },
          { label: 'Account age', value: accountAgeDays === null ? 'unknown' : `${accountAgeDays}d` },
          { label: 'Lockdown', value: cfg.lockdown ? 'engaged' : 'off' },
        ],
        meta: { actorId: event.actorId, joinCount: joins, raid: true },
      };
    }

    return {
      module: 'antiraid',
      severity: activeRaid ? 'high' : 'medium',
      action: cfg.punishment,
      title: activeRaid ? 'Raid join removed' : 'New account blocked',
      detail: activeRaid
        ? `${event.actorTag ?? event.actorId ?? 'unknown'} joined during an active raid.`
        : `${event.actorTag ?? event.actorId ?? 'unknown'} joined with a ${accountAgeDays}-day-old account (minimum ${cfg.minAccountAgeDays}).`,
      reason: activeRaid
        ? 'Onyx Core anti-raid: join during lockdown'
        : `Onyx Core anti-raid: account younger than ${cfg.minAccountAgeDays} days`,
      evidence: [
        { label: 'Member', value: event.actorId ?? 'unknown' },
        { label: 'Account age', value: accountAgeDays === null ? 'unknown' : `${accountAgeDays}d` },
        { label: 'Raid mode', value: activeRaid ? 'active' : 'inactive' },
      ],
      meta: { actorId: event.actorId, raid: activeRaid, accountAgeDays },
    };
  }

  /* -------------------------------------------------------------- anti-spam */

  private antiSpam(event: EngineEvent, guild: GuildConfig, now: number): Decision | null {
    const cfg = guild.modules.antispam;
    const content = String(event.meta?.content ?? '');
    const key = `${event.guildId}|msg|${event.actorId ?? 'unknown'}`;
    const rate = this.messages.hit(key, now, cfg.rate.windowMs);

    const dupKey = `${event.guildId}|dup|${event.actorId ?? 'unknown'}`;
    const fingerprint = content.trim().toLowerCase().slice(0, 140);
    const previous = this.duplicates.get(dupKey);
    const duplicate =
      previous && previous.fingerprint === fingerprint && now - previous.ts < cfg.duplicate.windowMs
        ? { fingerprint, count: previous.count + 1, ts: now }
        : { fingerprint, count: 1, ts: now };
    this.duplicates.set(dupKey, duplicate);

    const mentions = event.meta?.mentions ?? 0;

    const reasons: string[] = [];
    if (rate > cfg.rate.count) reasons.push(`${rate} messages in ${humanDuration(cfg.rate.windowMs)}`);
    if (duplicate.count >= cfg.duplicate.count) reasons.push(`${duplicate.count} duplicate messages`);
    if (mentions >= cfg.mentionLimit) reasons.push(`${mentions} mentions`);
    if (!reasons.length) return null;

    const offence = this.priorOffences(event.guildId, event.actorId);
    const action: Decision['action'] =
      guild.punishment.escalate && offence >= cfg.escalateAfter ? 'kick' : cfg.punishment;

    return {
      module: 'antispam',
      severity: offence >= cfg.escalateAfter ? 'high' : 'medium',
      action,
      timeoutMs: action === 'timeout' ? cfg.timeoutMinutes * 60000 : undefined,
      title: 'Spam blocked',
      detail: `${event.actorTag ?? event.actorId ?? 'unknown'}: ${reasons.join(', ')}.`,
      reason: `Onyx Core anti-spam: ${reasons.join(', ')}`,
      evidence: [
        { label: 'Member', value: event.actorId ?? 'unknown' },
        { label: 'Messages', value: `${rate} / ${cfg.rate.count} per ${humanDuration(cfg.rate.windowMs)}` },
        { label: 'Duplicates', value: String(duplicate.count) },
        { label: 'Mentions', value: String(mentions) },
      ],
      meta: { actorId: event.actorId, channelId: event.meta?.channelId, preview: content.slice(0, 180) },
    };
  }

  /* ----------------------------------------------------------------- automod */

  private autoMod(event: EngineEvent, guild: GuildConfig): Decision | null {
    const cfg = guild.modules.automod;
    const filters = cfg.filters;
    const content = String(event.meta?.content ?? '');
    const reasons: string[] = [];
    let severity: Severity = 'medium';
    let action: Decision['action'] = cfg.punishment === 'timeout' ? 'timeout' : 'delete-message';
    const evidence = [{ label: 'Member', value: event.actorId ?? 'unknown' }];

    if (filters.badwords.enabled && filters.badwords.words.length) {
      const hit = filters.badwords.words.find((word) => {
        if (!word) return false;
        const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, 'iu').test(content);
      });
      if (hit) {
        reasons.push(`blocked word "${hit}"`);
        evidence.push({ label: 'Filter', value: 'bad words' });
        if (filters.badwords.action === 'timeout') action = 'timeout';
      }
    }

    if (filters.caps.enabled) {
      const letters = content.replace(/[^\p{L}]/gu, '');
      const upper = content.replace(/[^\p{Lu}]/gu, '');
      if (letters.length >= filters.caps.minLength) {
        const ratio = Math.round((upper.length / letters.length) * 100);
        if (ratio >= filters.caps.percent) {
          reasons.push(`${ratio}% caps`);
          evidence.push({ label: 'Caps', value: `${ratio}% of ${letters.length} letters` });
        }
      }
    }

    if (filters.emojis.enabled) {
      const custom = (content.match(/<a?:\w+:\d+>/g) ?? []).length;
      const unicode = (content.match(/\p{Extended_Pictographic}/gu) ?? []).length;
      const total = custom + unicode;
      if (total > filters.emojis.max) {
        reasons.push(`${total} emojis`);
        evidence.push({ label: 'Emojis', value: `${total} / ${filters.emojis.max}` });
        severity = 'low';
      }
    }

    if (filters.newlines.enabled) {
      const breaks = (content.match(/\n/g) ?? []).length;
      if (breaks > filters.newlines.max) {
        reasons.push(`${breaks} line breaks`);
        evidence.push({ label: 'Newlines', value: `${breaks} / ${filters.newlines.max}` });
        severity = 'low';
      }
    }

    if (filters.links.enabled) {
      const invite = content.match(INVITE_RE);
      if (invite && filters.links.blockInvites) {
        reasons.push('Discord invite');
        evidence.push({ label: 'Invite', value: invite[1] ?? '' });
      } else if (filters.links.blockLinks) {
        const links = [...content.matchAll(HOST_RE)].map((match) => (match[1] ?? '').toLowerCase());
        const allowed = filters.links.allowlist.map((host) => host.toLowerCase());
        const blocked = links.find((host) => !allowed.some((entry) => host === entry || host.endsWith(`.${entry}`)));
        if (blocked) {
          reasons.push(`link to ${blocked}`);
          evidence.push({ label: 'Host', value: blocked });
        }
      }
    }

    if (filters.phishing.enabled) {
      const hosts = [...content.matchAll(HOST_RE)].map((match) => (match[1] ?? '').toLowerCase());
      const scam = hosts.find((host) => isPhishing(host, filters.phishing.domains));
      if (scam) {
        reasons.push(`phishing link ${scam}`);
        evidence.push({ label: 'Phishing host', value: scam });
        severity = 'critical';
        if (filters.phishing.action !== 'delete') action = 'timeout';
      }
    }

    if (!reasons.length) return null;

    return {
      module: 'automod',
      severity,
      action,
      timeoutMs: action === 'timeout' ? cfg.timeoutMinutes * 60000 : undefined,
      title: 'AutoMod blocked a message',
      detail: `${event.actorTag ?? event.actorId ?? 'unknown'}: ${reasons.join(', ')}.`,
      reason: `Onyx Core AutoMod: ${reasons.join(', ')}`,
      evidence,
      meta: { actorId: event.actorId, channelId: event.meta?.channelId, preview: content.slice(0, 180) },
    };
  }

  /* ------------------------------------------------------------ mass delete */

  private massDelete(event: EngineEvent, guild: GuildConfig, now: number): Decision | null {
    const cfg = guild.modules.massdelete;
    const key = `${event.guildId}|del|${event.actorId ?? 'unknown'}`;
    const hits = this.actions.hit(key, now, cfg.windowMs);
    if (hits <= cfg.count) return null;

    return {
      module: 'massdelete',
      severity: 'high',
      action: cfg.punishment,
      timeoutMs: cfg.timeoutMinutes * 60000,
      title: 'Mass message deletion',
      detail: `${event.actorTag ?? event.actorId ?? 'unknown'} deleted ${hits} messages in ${humanDuration(cfg.windowMs)}.`,
      reason: `Onyx Core mass-delete: ${hits} deletions in ${humanDuration(cfg.windowMs)}`,
      evidence: [
        { label: 'Actor', value: event.actorId ?? 'unknown' },
        { label: 'Deletions', value: `${hits} / ${cfg.count}` },
      ],
      meta: { actorId: event.actorId, channelId: event.meta?.channelId },
    };
  }

  /* ---------------------------------------------------------- webhook guard */

  private webhookGuard(event: EngineEvent, guild: GuildConfig): Decision {
    return {
      module: 'webhookguard',
      severity: 'high',
      action: guild.modules.webhookguard.action === 'delete' ? 'delete-webhook' : 'alert',
      title: 'Webhook created by unauthorised member',
      detail: `${event.actorTag ?? event.actorId ?? 'unknown'} created webhook "${event.meta?.name ?? 'unnamed'}" in ${event.meta?.channelName ?? 'a channel'}.`,
      reason: 'Onyx Core webhook guard: webhook created outside the whitelist',
      evidence: [
        { label: 'Actor', value: event.actorId ?? 'unknown' },
        { label: 'Webhook', value: event.meta?.webhookId ?? 'unknown' },
        { label: 'Channel', value: event.meta?.channelName ?? 'unknown' },
      ],
      meta: { actorId: event.actorId, webhookId: event.meta?.webhookId },
    };
  }

  /* -------------------------------------------------------------- bot guard */

  private botGuard(event: EngineEvent, guild: GuildConfig): Decision {
    return {
      module: 'botguard',
      severity: 'high',
      action: guild.modules.botguard.action === 'kick' ? 'kick' : 'alert',
      title: 'Unauthorised bot added',
      detail: `${event.meta?.adderId ?? 'An account'} added bot ${event.meta?.botTag ?? event.actorTag ?? 'unknown'}.`,
      reason: 'Onyx Core bot guard: bot added outside the whitelist',
      evidence: [
        { label: 'Added by', value: event.meta?.adderId ?? 'unknown' },
        { label: 'Bot', value: event.meta?.botTag ?? event.actorId ?? 'unknown' },
      ],
      meta: { actorId: event.actorId, targetId: event.actorId, botId: event.actorId ?? undefined },
    };
  }
}

const PHISHING_PATTERNS: RegExp[] = [
  /discord(?:-|\.)?(?:gift|nitro|airdrop)/i,
  /(?:free|claim|steam)(?:-|\.)?(?:nitro|gift|airdrop)/i,
  /steamcommunity\.[a-z]{2,}\/(?:gift|trade)/i,
  /(?:nitro|gift)-[a-z0-9]{4,}\./i,
  /\b(?:bit\.ly|tinyurl\.com|is\.gd|cut\.ly|cutt\.ly)\b/i,
  /\b\d{1,3}(?:\.\d{1,3}){3}\b/,
  /xn--[a-z0-9]{4,}/i,
];

export function isPhishing(host: string, custom: string[] = []): boolean {
  if (!host) return false;
  if (custom.some((entry) => host === entry.toLowerCase() || host.endsWith(`.${entry.toLowerCase()}`))) return true;
  if (host.startsWith('discord.com') || host.startsWith('discord.gg')) return false;
  return PHISHING_PATTERNS.some((pattern) => pattern.test(host));
}

function labelFor(type: EngineEventType): string {
  const labels: Partial<Record<EngineEventType, string>> = {
    channelDelete: 'channel deletion',
    roleDelete: 'role deletion',
    ban: 'bans',
    kick: 'kicks',
    channelCreate: 'channel creation',
    roleCreate: 'role creation',
    webhookCreate: 'webhook creation',
    emojiDelete: 'emoji deletion',
  };
  return labels[type] ?? type;
}

export { SEVERITY_ORDER, INVITE_RE, HOST_RE };
