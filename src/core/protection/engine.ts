import type { Decision, EngineEvent, EngineEventType, GuildConfig, Severity } from '../../types';
import { translator, type Translate } from '../../i18n';
import type { Store } from '../../db/store';


/** Localised case copy: keeps the key so the dashboard can re-render it in another language. */
const copy = (
  t: Translate,
  titleKey: string,
  titleVars?: Array<string | number>,
  detailKey?: string,
  detailVars?: Array<string | number>,
): { title: string; titleKey: string; titleVars?: Array<string | number>; detail: string; detailKey?: string; detailVars?: Array<string | number> } => ({
  title: t(titleKey, titleVars),
  titleKey,
  titleVars,
  detail: detailKey ? t(detailKey, detailVars) : '',
  ...(detailKey ? { detailKey, detailVars } : {}),
});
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
    const t = translator(guild.locale);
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
        ...copy(t, 'bot.case.whitelisted-spike.title', undefined, 'bot.case.whitelisted-spike.detail', [
          event.actorTag ?? event.actorId ?? t('status.unknown'),
          hits,
          event.type,
          humanDuration(threshold.windowMs),
        ]),
        evidence: [
          { label: t('bot.field.actor'), value: event.actorId ?? 'unknown' },
          { label: t('bot.field.type'), value: event.type },
          { label: t('bot.field.count'), value: `${hits} / ${threshold.count}` },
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
      ...(overBurst
        ? copy(t, 'bot.case.nuke-pattern.title', undefined, 'bot.case.nuke-pattern.detail', [
            event.actorTag ?? event.actorId ?? t('status.unknown'),
            burstHits,
            humanDuration(cfg.burst.windowMs),
          ])
        : copy(
            t,
            'bot.case.mass-action.title',
            [labelFor(event.type)],
            'bot.case.mass-action.detail',
            [event.actorTag ?? event.actorId ?? t('status.unknown'), event.type, hits, humanDuration(threshold.windowMs)],
          )),
      reason: t('bot.audit.antinuke', [hits, event.type, humanDuration(threshold.windowMs)]),
      escalate: offence >= 1,
      evidence: [
        { label: t('bot.field.actor'), value: event.actorId ?? 'unknown' },
        { label: t('bot.field.trigger'), value: `${hits}x ${event.type} / limit ${threshold.count}` },
        { label: t('bot.field.burst'), value: `${burstHits} actions / limit ${cfg.burst.count}` },
        { label: t('bot.field.prior-offences'), value: String(offence) },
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
    const t = translator(guild.locale);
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
        ...copy(t, 'bot.case.raid.title', undefined, cfg.lockdown ? 'bot.case.raid.detail-lockdown' : 'bot.case.raid.detail', [
          joins,
          humanDuration(cfg.joinRate.windowMs),
        ]),
        reason: t('bot.audit.antiraid', [joins, humanDuration(cfg.joinRate.windowMs)]),
        evidence: [
          { label: t('bot.field.join-rate'), value: `${joins} / ${cfg.joinRate.windowMs / 1000}s` },
          { label: t('bot.field.trigger-member'), value: event.actorTag ?? event.actorId ?? 'unknown' },
          { label: t('bot.field.account-age'), value: accountAgeDays === null ? 'unknown' : `${accountAgeDays}d` },
          { label: t('bot.field.lockdown'), value: cfg.lockdown ? 'engaged' : 'off' },
        ],
        meta: { actorId: event.actorId, joinCount: joins, raid: true },
      };
    }

    return {
      module: 'antiraid',
      severity: activeRaid ? 'high' : 'medium',
      action: cfg.punishment,
      ...(activeRaid
        ? copy(t, 'bot.case.raid-join.title', undefined, 'bot.case.raid-join.detail', [
            event.actorTag ?? event.actorId ?? t('status.unknown'),
          ])
        : copy(
            t,
            'bot.case.new-account.title',
            undefined,
            'bot.case.new-account.detail',
            [event.actorTag ?? event.actorId ?? t('status.unknown'), accountAgeDays ?? 0, cfg.minAccountAgeDays],
          )),
      reason: activeRaid
        ? t('bot.audit.antiraid-lockdown')
        : t('bot.audit.antiraid-age', [cfg.minAccountAgeDays]),
      evidence: [
        { label: t('bot.field.member'), value: event.actorId ?? 'unknown' },
        { label: t('bot.field.account-age'), value: accountAgeDays === null ? 'unknown' : `${accountAgeDays}d` },
        { label: 'Raid mode', value: activeRaid ? 'active' : 'inactive' },
      ],
      meta: { actorId: event.actorId, raid: activeRaid, accountAgeDays },
    };
  }

  /* -------------------------------------------------------------- anti-spam */

  private antiSpam(event: EngineEvent, guild: GuildConfig, now: number): Decision | null {
    const t = translator(guild.locale);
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
    if (rate > cfg.rate.count) reasons.push(t('bot.reason.rate', [rate, humanDuration(cfg.rate.windowMs)]));
    if (duplicate.count >= cfg.duplicate.count) reasons.push(t('bot.reason.duplicates', [duplicate.count]));
    if (mentions >= cfg.mentionLimit) reasons.push(t('bot.reason.mentions', [mentions]));
    if (!reasons.length) return null;

    const offence = this.priorOffences(event.guildId, event.actorId);
    const action: Decision['action'] =
      guild.punishment.escalate && offence >= cfg.escalateAfter ? 'kick' : cfg.punishment;

    return {
      module: 'antispam',
      severity: offence >= cfg.escalateAfter ? 'high' : 'medium',
      action,
      timeoutMs: action === 'timeout' ? cfg.timeoutMinutes * 60000 : undefined,
      ...copy(t, 'bot.case.spam.title', undefined, 'bot.case.spam.detail', [
        event.actorTag ?? event.actorId ?? t('status.unknown'),
        reasons.join(', '),
      ]),
      reason: t('bot.audit.antispam', [reasons.join(', ')]),
      evidence: [
        { label: t('bot.field.member'), value: event.actorId ?? 'unknown' },
        { label: t('bot.field.messages'), value: `${rate} / ${cfg.rate.count} per ${humanDuration(cfg.rate.windowMs)}` },
        { label: t('bot.field.duplicates'), value: String(duplicate.count) },
        { label: t('bot.field.mentions'), value: String(mentions) },
      ],
      meta: { actorId: event.actorId, channelId: event.meta?.channelId, preview: content.slice(0, 180) },
    };
  }

  /* ----------------------------------------------------------------- automod */

  private autoMod(event: EngineEvent, guild: GuildConfig): Decision | null {
    const t = translator(guild.locale);
    const cfg = guild.modules.automod;
    const filters = cfg.filters;
    const content = String(event.meta?.content ?? '');
    const reasons: string[] = [];
    let severity: Severity = 'medium';
    let action: Decision['action'] = cfg.punishment === 'timeout' ? 'timeout' : 'delete-message';
    const evidence = [{ label: t('bot.field.member'), value: event.actorId ?? 'unknown' }];

    if (filters.badwords.enabled && filters.badwords.words.length) {
      const hit = filters.badwords.words.find((word) => {
        if (!word) return false;
        const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, 'iu').test(content);
      });
      if (hit) {
        reasons.push(t('bot.reason.blocked-word', [hit]));
        evidence.push({ label: t('bot.field.filter'), value: 'bad words' });
        if (filters.badwords.action === 'timeout') action = 'timeout';
      }
    }

    if (filters.caps.enabled) {
      const letters = content.replace(/[^\p{L}]/gu, '');
      const upper = content.replace(/[^\p{Lu}]/gu, '');
      if (letters.length >= filters.caps.minLength) {
        const ratio = Math.round((upper.length / letters.length) * 100);
        if (ratio >= filters.caps.percent) {
          reasons.push(t('bot.reason.caps', [ratio]));
          evidence.push({ label: 'Caps', value: `${ratio}% of ${letters.length} letters` });
        }
      }
    }

    if (filters.emojis.enabled) {
      const custom = (content.match(/<a?:\w+:\d+>/g) ?? []).length;
      const unicode = (content.match(/\p{Extended_Pictographic}/gu) ?? []).length;
      const total = custom + unicode;
      if (total > filters.emojis.max) {
        reasons.push(t('bot.reason.emojis', [total]));
        evidence.push({ label: t('bot.field.emojis'), value: `${total} / ${filters.emojis.max}` });
        severity = 'low';
      }
    }

    if (filters.newlines.enabled) {
      const breaks = (content.match(/\n/g) ?? []).length;
      if (breaks > filters.newlines.max) {
        reasons.push(t('bot.reason.line-breaks', [breaks]));
        evidence.push({ label: t('bot.field.newlines'), value: `${breaks} / ${filters.newlines.max}` });
        severity = 'low';
      }
    }

    if (filters.links.enabled) {
      const invite = content.match(INVITE_RE);
      if (invite && filters.links.blockInvites) {
        reasons.push(t('bot.reason.invite'));
        evidence.push({ label: t('bot.field.invite'), value: invite[1] ?? '' });
      } else if (filters.links.blockLinks) {
        const links = [...content.matchAll(HOST_RE)].map((match) => (match[1] ?? '').toLowerCase());
        const allowed = filters.links.allowlist.map((host) => host.toLowerCase());
        const blocked = links.find((host) => !allowed.some((entry) => host === entry || host.endsWith(`.${entry}`)));
        if (blocked) {
          reasons.push(t('bot.reason.link', [blocked]));
          evidence.push({ label: t('bot.field.host'), value: blocked });
        }
      }
    }

    if (filters.phishing.enabled) {
      const hosts = [...content.matchAll(HOST_RE)].map((match) => (match[1] ?? '').toLowerCase());
      const scam = hosts.find((host) => isPhishing(host, filters.phishing.domains));
      if (scam) {
        reasons.push(t('bot.reason.phishing', [scam]));
        evidence.push({ label: t('bot.field.phishing-host'), value: scam });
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
      ...copy(t, 'bot.case.automod.title', undefined, 'bot.case.automod.detail', [
        event.actorTag ?? event.actorId ?? t('status.unknown'),
        reasons.join(', '),
      ]),
      reason: t('bot.audit.automod', [reasons.join(', ')]),
      evidence,
      meta: { actorId: event.actorId, channelId: event.meta?.channelId, preview: content.slice(0, 180) },
    };
  }

  /* ------------------------------------------------------------ mass delete */

  private massDelete(event: EngineEvent, guild: GuildConfig, now: number): Decision | null {
    const t = translator(guild.locale);
    const cfg = guild.modules.massdelete;
    const key = `${event.guildId}|del|${event.actorId ?? 'unknown'}`;
    const hits = this.actions.hit(key, now, cfg.windowMs);
    if (hits <= cfg.count) return null;

    return {
      module: 'massdelete',
      severity: 'high',
      action: cfg.punishment,
      timeoutMs: cfg.timeoutMinutes * 60000,
      ...copy(t, 'bot.case.massdelete.title', undefined, 'bot.case.massdelete.detail', [
        event.actorTag ?? event.actorId ?? t('status.unknown'),
        hits,
        humanDuration(cfg.windowMs),
      ]),
      reason: t('bot.audit.massdelete', [hits, humanDuration(cfg.windowMs)]),
      evidence: [
        { label: t('bot.field.actor'), value: event.actorId ?? 'unknown' },
        { label: t('bot.field.deletions'), value: `${hits} / ${cfg.count}` },
      ],
      meta: { actorId: event.actorId, channelId: event.meta?.channelId },
    };
  }

  /* ---------------------------------------------------------- webhook guard */

  private webhookGuard(event: EngineEvent, guild: GuildConfig): Decision {
    const t = translator(guild.locale);
    return {
      module: 'webhookguard',
      severity: 'high',
      action: guild.modules.webhookguard.action === 'delete' ? 'delete-webhook' : 'alert',
      ...copy(t, 'bot.case.webhook.title', undefined, 'bot.case.webhook.detail', [
        event.actorTag ?? event.actorId ?? t('status.unknown'),
        event.meta?.name ?? t('bot.value.unnamed'),
        event.meta?.channelName ?? t('bot.value.a-channel'),
      ]),
      reason: t('bot.audit.webhookguard'),
      evidence: [
        { label: t('bot.field.actor'), value: event.actorId ?? 'unknown' },
        { label: t('bot.field.webhook'), value: event.meta?.webhookId ?? 'unknown' },
        { label: t('bot.field.channel'), value: event.meta?.channelName ?? 'unknown' },
      ],
      meta: { actorId: event.actorId, webhookId: event.meta?.webhookId },
    };
  }

  /* -------------------------------------------------------------- bot guard */

  private botGuard(event: EngineEvent, guild: GuildConfig): Decision {
    const t = translator(guild.locale);
    return {
      module: 'botguard',
      severity: 'high',
      action: guild.modules.botguard.action === 'kick' ? 'kick' : 'alert',
      ...copy(t, 'bot.case.botguard.title', undefined, 'bot.case.botguard.detail', [
        event.meta?.adderId ?? t('bot.value.an-account'),
        event.meta?.botTag ?? event.actorTag ?? t('status.unknown'),
      ]),
      reason: t('bot.audit.botguard'),
      evidence: [
        { label: t('bot.field.added-by'), value: event.meta?.adderId ?? 'unknown' },
        { label: t('bot.field.bot'), value: event.meta?.botTag ?? event.actorId ?? 'unknown' },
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
