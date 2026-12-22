import type {
  Client,
  Guild,
  GuildAuditLogsEntry,
  GuildMember,
  Message,
} from 'discord.js';
import fs from 'node:fs';
import path from 'node:path';
import config from '../config';
import type { CaseRecord, Decision, GuildConfig, GuildModules, ModuleOptions } from '../types';
import type { Store } from '../db/store';
import type { ProtectionEngine } from './protection/engine';
import { caseEmbed, incidentEmbed } from './ui/embeds';
import { scoped } from '../logger';
import { translator } from '../i18n';

const log = scoped('executor');

/* Which guild-level channel a module's logs belong to when no per-module
   channel is set. Modules not listed fall back to the master log channel. */
const MODULE_CHANNEL: Record<string, 'moderation' | 'members' | 'messages'> = {
  antinuke: 'moderation',
  antiraid: 'members',
  antispam: 'messages',
  automod: 'messages',
  massdelete: 'messages',
  webhookguard: 'moderation',
  botguard: 'moderation',
  moderation: 'moderation',
};

export interface ExecutionContext {
  guild: Guild;
  entry?: GuildAuditLogsEntry;
  member?: GuildMember | null;
  message?: Message | null;
  actorId?: string | null;
  actorTag?: string | null;
}

interface PunishOutcome {
  applied: boolean;
  note: string;
}

type WebhookTarget = { delete?: (reason?: string) => Promise<unknown> };

export class Executor {
  private readonly client: Client;
  private readonly store: Store;
  private readonly engine: ProtectionEngine;
  private readonly lastAction = new Map<string, number>();
  private lastPrune = 0;

  constructor(input: { client: Client; store: Store; engine: ProtectionEngine }) {
    this.client = input.client;
    this.store = input.store;
    this.engine = input.engine;
  }

  private moduleOptions(guildId: string, module: string): ModuleOptions | null {
    const cfg = this.store.getGuild(guildId);
    const mod = cfg?.modules?.[module as keyof GuildModules] as { options?: ModuleOptions } | undefined;
    return mod?.options ?? null;
  }

  private logChannelFor(guild: Guild, module: string): string | null {
    const guildCfg = this.store.getGuild(guild.id);
    if (!guildCfg) return null;
    const opts = this.moduleOptions(guild.id, module);
    if (opts?.logChannelId) return opts.logChannelId;
    const category = MODULE_CHANNEL[module];
    const scopedChannel = category ? guildCfg.channels?.[category] : null;
    if (scopedChannel) return scopedChannel;
    return guildCfg.logChannelId;
  }

  private async postLog(guild: Guild, embed: ReturnType<typeof caseEmbed>, module: string): Promise<boolean> {
    const channelId = this.logChannelFor(guild, module);
    if (!channelId) return false;
    const channel = guild.channels.cache.get(channelId);
    if (!channel || !channel.isTextBased() || channel.isDMBased()) return false;
    try {
      await channel.send({ embeds: [embed] });
      return true;
    } catch (err) {
      log.warn('could not post to log channel', { guild: guild.id, error: (err as Error).message });
      return false;
    }
  }

  /** Cases older than the module's retention window are dropped from the log. */
  private pruneOldCases(guildId: string): void {
    const cfg = this.store.getGuild(guildId);
    if (!cfg) return;
    let shortest = 0;
    for (const key of Object.keys(cfg.modules) as Array<keyof GuildModules>) {
      const days = cfg.modules[key].options?.logRetentionDays ?? 0;
      if (days > 0 && (shortest === 0 || days < shortest)) shortest = days;
    }
    if (!shortest) return;
    const cutoff = new Date(Date.now() - shortest * 86400000).toISOString();
    this.store.pruneCases(guildId, cutoff);
  }

  private async applyPunishment(decision: Decision, ctx: ExecutionContext): Promise<PunishOutcome> {
    const { guild, entry, member, message } = ctx;
    const t = translator(this.store.getGuild(guild.id)?.locale ?? 'en');
    const actorId = decision.meta?.actorId ?? ctx.actorId ?? null;
    const reason = decision.reason ?? decision.title;

    switch (decision.action) {
      case 'ban': {
        if (!actorId) return { applied: false, note: t('bot.outcome.no-actor') };
        if (guild.ownerId === actorId) return { applied: false, note: t('bot.outcome.owner-exempt') };
        const target = await guild.members.fetch(actorId).catch(() => null);
        if (target && !target.bannable) return { applied: false, note: t('bot.outcome.hierarchy') };
        await guild.members.ban(actorId, { reason, deleteMessageSeconds: 3600 });
        return { applied: true, note: 'banned' };
      }
      case 'kick': {
        const target = member ?? (actorId ? await guild.members.fetch(actorId).catch(() => null) : null);
        if (!target) return { applied: false, note: 'member not found' };
        if (!target.kickable) return { applied: false, note: t('bot.outcome.hierarchy') };
        await target.kick(reason);
        return { applied: true, note: 'kicked' };
      }
      case 'timeout': {
        const target = member ?? (actorId ? await guild.members.fetch(actorId).catch(() => null) : null);
        if (message) await message.delete().catch(() => null);
        if (!target) return { applied: Boolean(message), note: 'message removed, member not found' };
        if (!target.moderatable) {
          return { applied: Boolean(message), note: 'message removed, member is above the bot in hierarchy' };
        }
        const ms = decision.timeoutMs ?? 600000;
        await target.timeout(ms, reason);
        return { applied: true, note: `message removed, timed out ${Math.round(ms / 60000)}m` };
      }
      case 'delete-webhook': {
        const target = entry?.target as WebhookTarget | null | undefined;
        if (!target || typeof target.delete !== 'function') return { applied: false, note: 'webhook not resolvable' };
        await target.delete(reason).catch(() => null);
        return { applied: true, note: 'webhook deleted' };
      }
      case 'delete-message': {
        if (!message) return { applied: false, note: t('bot.outcome.message-gone') };
        await message.delete().catch(() => null);
        return { applied: true, note: t('bot.outcome.message-deleted') };
      }
      case 'lockdown': {
        await this.lockdown(guild, true);
        return { applied: true, note: t('bot.outcome.lockdown') };
      }
      default:
        return { applied: false, note: t('bot.outcome.alert-only') };
    }
  }


  /* ------------------------------------------------ lockdown level snapshot */

  private snapshotPath(): string {
    return path.join(config.dataDir, 'lockdown-levels.json');
  }

  private writeLockdownSnapshot(guildId: string, level: number): void {
    try {
      const file = this.snapshotPath();
      const current = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, number>) : {};
      current[guildId] = level;
      fs.writeFileSync(file, JSON.stringify(current, null, 1));
    } catch (err) {
      log.warn('could not write lockdown snapshot', { error: (err as Error).message });
    }
  }

  private readLockdownSnapshot(guildId: string): number | null {
    try {
      const file = this.snapshotPath();
      if (!fs.existsSync(file)) return null;
      const all = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, number>;
      const level = all[guildId];
      return typeof level === 'number' ? level : null;
    } catch {
      return null;
    }
  }

  private clearLockdownSnapshot(guildId: string): void {
    try {
      const file = this.snapshotPath();
      if (!fs.existsSync(file)) return;
      const all = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, number>;
      delete all[guildId];
      fs.writeFileSync(file, JSON.stringify(all, null, 1));
    } catch {
      /* best effort */
    }
  }

  async lockdown(guild: Guild, on: boolean): Promise<GuildConfig> {
    const guildCfg = this.store.ensureGuild(guild.id, { name: guild.name, ownerId: guild.ownerId });
    if (on) {
      // The cached guild can carry a stale verification level, so read it fresh before
      // recording it: a stale snapshot is what would later lower the server's level.
      const fresh = await guild.fetch().catch(() => guild);
      guildCfg.lockdownSnapshot = guildCfg.lockdownSnapshot ?? { verificationLevel: fresh.verificationLevel };
      guildCfg.raidMode = { active: true, since: new Date().toISOString() };
      await guild.setVerificationLevel(4, 'Onyx Core: raid lockdown').catch(() => null);
      const invites = await guild.invites.fetch().catch(() => null);
      if (invites) {
        for (const invite of invites.values()) {
          await invite.delete('Onyx Core: raid lockdown').catch(() => null);
        }
      }
      this.writeLockdownSnapshot(guild.id, fresh.verificationLevel);
    } else {
      // Never lower the level on a guess: prefer the stored snapshot, then the durable
      // copy on disk, and if neither exists leave verification alone and say so.
      const stored = guildCfg.lockdownSnapshot?.verificationLevel;
      const durable = this.readLockdownSnapshot(guild.id);
      const previous = stored ?? durable;
      guildCfg.raidMode = { active: false, since: null };
      guildCfg.lockdownSnapshot = null;
      if (typeof previous === 'number') {
        await guild.setVerificationLevel(previous, 'Onyx Core: lockdown lifted').catch(() => null);
      } else {
        this.store.addEvent({
          guildId: guild.id,
          level: 'warn',
          module: 'antiraid',
          message: 'Lockdown lifted, but the previous verification level was not recorded — it was left as it is rather than lowered.',
        });
      }
      this.clearLockdownSnapshot(guild.id);
    }
    this.store.save();
    return guildCfg;
  }

  async handle(decision: Decision, ctx: ExecutionContext): Promise<CaseRecord> {
    const { guild } = ctx;
    const lang = this.store.getGuild(guild.id)?.locale ?? 'en';
    const t = translator(lang);
    this.store.ensureGuild(guild.id, { name: guild.name, ownerId: guild.ownerId });

    const opts = this.moduleOptions(guild.id, decision.module);
    if (Date.now() - this.lastPrune > 60_000) {
      this.lastPrune = Date.now();
      this.pruneOldCases(guild.id);
    }
    const actorId = decision.meta?.actorId ?? ctx.actorId ?? null;

    // trusted roles: a member holding one of them is watched, never punished
    let trustedRole = false;
    if (opts?.trustedRoleIds?.length && actorId) {
      const trustedMember = ctx.member ?? (await guild.members.fetch(actorId).catch(() => null));
      trustedRole = Boolean(trustedMember && opts.trustedRoleIds.some((id) => trustedMember.roles.cache.has(id)));
    }

    // cooldown: one enforced action per module per window
    const cooldownKey = `${guild.id}|${decision.module}`;
    const lastAt = this.lastAction.get(cooldownKey) ?? 0;
    const cooling = Boolean(opts?.cooldownMs && Date.now() - lastAt < opts.cooldownMs);

    let outcome: PunishOutcome;
    if (trustedRole) {
      outcome = { applied: false, note: t('bot.outcome.trusted-role') };
    } else if (opts?.dryRun) {
      outcome = { applied: false, note: t('bot.outcome.dry-run') };
    } else if (cooling) {
      outcome = { applied: false, note: t('bot.outcome.cooldown') };
    } else {
    try {
      outcome = await this.applyPunishment(decision, ctx);
    } catch (err) {
      log.error('punishment failed', { guild: guild.id, action: decision.action, error: (err as Error).message });
      outcome = { applied: false, note: t('bot.outcome.failed', [(err as Error).message]) };
    }
    }
    if (outcome.applied) this.lastAction.set(cooldownKey, Date.now());

    const record = this.store.addCase({
      guildId: guild.id,
      module: decision.module,
      severity: decision.severity,
      title: decision.title,
      titleKey: decision.titleKey,
      titleVars: decision.titleVars,
      detail: decision.detail,
      detailKey: decision.detailKey,
      detailVars: decision.detailVars,
      actorId: decision.meta?.actorId ?? ctx.actorId ?? null,
      actorTag: ctx.actorTag ?? null,
      targetId: decision.meta?.targetId ?? null,
      targetTag: decision.meta?.targetTag ?? null,
      action: outcome.applied ? decision.action : decision.action === 'alert' ? 'alert' : `${decision.action} (not applied)`,
      dryRun: Boolean(opts?.dryRun),
      evidence: [...decision.evidence, { label: t('bot.field.outcome'), value: outcome.note }],
      status: 'open',
    });

    this.store.addEvent({
      guildId: guild.id,
      level: decision.severity === 'critical' ? 'critical' : decision.severity === 'low' ? 'info' : 'warn',
      module: decision.module,
      message: `${decision.title} — ${outcome.applied ? outcome.note : t('bot.outcome.alert-only')}${ctx.actorTag ? ` (${ctx.actorTag})` : ''}`,
      meta: { caseId: record.id },
    });

    const embed =
      decision.action === 'lockdown' || decision.severity === 'critical'
        ? incidentEmbed({
            title: decision.title,
            description: decision.detail,
            severity: decision.severity,
            lang,
            fields: [
              { name: t('bot.field.module'), value: decision.module, inline: true },
              { name: t('bot.field.case'), value: record.id, inline: true },
              { name: t('bot.field.outcome'), value: outcome.note, inline: true },
            ],
          })
        : caseEmbed(record, { guildName: guild.name, lang });

    await this.postLog(guild, embed, decision.module);

    if (decision.action === 'ban' && outcome.applied) {
      await this.undoRecentBans(guild, record.actorId).catch(() => null);
    }

    return record;
  }

  private async undoRecentBans(guild: Guild, actorId: string | null): Promise<void> {
    if (!actorId || !guild.members.me?.permissions.has('BanMembers')) return;
    const t = translator(this.store.getGuild(guild.id)?.locale ?? 'en');
    const logs = await guild.fetchAuditLogs({ type: 22, limit: 20 }).catch(() => null);
    if (!logs) return;
    const cutoff = Date.now() - 10 * 60 * 1000;
    const undone: string[] = [];
    for (const entry of logs.entries.values()) {
      if (entry.executorId !== actorId) continue;
      if (entry.createdTimestamp < cutoff) continue;
      const targetId = entry.targetId;
      if (!targetId) continue;
      const ok = await guild.members.unban(targetId, `Onyx Core: reversing ban issued by ${actorId}`).catch(() => null);
      if (ok) undone.push(targetId);
    }
    if (undone.length) {
      this.store.addEvent({
        guildId: guild.id,
        level: 'info',
        module: 'antinuke',
        message: t('bot.log.rollback', [undone.length]),
        meta: { undone },
      });
    }
  }
}
