import {
  AutoModerationActionType,
  AutoModerationRuleEventType,
  AutoModerationRuleKeywordPresetType,
  AutoModerationRuleTriggerType,
  type AutoModerationActionOptions,
  type AutoModerationRuleCreateOptions,
  type Guild,
} from 'discord.js';
import type { GuildConfig } from '../../types';
import { scoped } from '../../logger';

const log = scoped('automod');
const PREFIX = 'Onyx Core';

export function rulesFor(cfg: GuildConfig, alertChannelId: string | null): AutoModerationRuleCreateOptions[] {
  // a module that is switched off deploys nothing, whatever its filters say.
  // Without this a sync pushes live filters onto a server that never armed them.
  if (!cfg.modules.automod.enabled) return [];
  const filters = cfg.modules.automod.filters;
  const actions: AutoModerationActionOptions[] = [
    {
      type: AutoModerationActionType.BlockMessage,
      metadata: { customMessage: "Onyx Core: that message was blocked by this server's filter." },
    },
  ];
  if (alertChannelId) {
    actions.push({ type: AutoModerationActionType.SendAlertMessage, metadata: { channel: alertChannelId } });
  }
  if (cfg.modules.automod.punishment === 'timeout') {
    actions.push({
      type: AutoModerationActionType.Timeout,
      metadata: { durationSeconds: cfg.modules.automod.timeoutMinutes * 60 },
    });
  }

  const rules: AutoModerationRuleCreateOptions[] = [];

  if (filters.nsfw.enabled) {
    rules.push({
      name: `${PREFIX} · explicit content`,
      eventType: AutoModerationRuleEventType.MessageSend,
      triggerType: AutoModerationRuleTriggerType.KeywordPreset,
      triggerMetadata: {
        presets: [
          AutoModerationRuleKeywordPresetType.Profanity,
          AutoModerationRuleKeywordPresetType.SexualContent,
          AutoModerationRuleKeywordPresetType.Slurs,
        ],
      },
      actions,
      enabled: true,
    });
  }

  const keywords = [
    ...filters.badwords.words.filter(Boolean).map((word) => word.toLowerCase()),
    ...filters.phishing.domains.filter(Boolean).map((domain) => `*${domain.toLowerCase()}*`),
  ].slice(0, 900);

  if (keywords.length) {
    rules.push({
      name: `${PREFIX} · keywords`,
      eventType: AutoModerationRuleEventType.MessageSend,
      triggerType: AutoModerationRuleTriggerType.Keyword,
      triggerMetadata: { keywordFilter: keywords },
      actions,
      enabled: true,
    });
  }

  if (filters.links.enabled && filters.links.blockInvites) {
    rules.push({
      name: `${PREFIX} · invites`,
      eventType: AutoModerationRuleEventType.MessageSend,
      triggerType: AutoModerationRuleTriggerType.Keyword,
      triggerMetadata: { keywordFilter: ['discord.gg/*', 'discord.com/invite/*'] },
      actions,
      enabled: true,
    });
  }

  if (cfg.modules.antispam.enabled) {
    rules.push({
      name: `${PREFIX} · mention spam`,
      eventType: AutoModerationRuleEventType.MessageSend,
      triggerType: AutoModerationRuleTriggerType.MentionSpam,
      triggerMetadata: { mentionTotalLimit: cfg.modules.antispam.mentionLimit },
      actions,
      enabled: true,
    });
  }

  return rules;
}

export interface NativeSyncResult {
  created: string[];
  updated: string[];
  removed: string[];
  total: number;
}

export async function deployNativeRules(guild: Guild, cfg: GuildConfig): Promise<NativeSyncResult> {
  const desired = rulesFor(cfg, cfg.logChannelId);
  const existing = await guild.autoModerationRules.fetch();
  const byName = new Map(existing.map((rule) => [rule.name, rule]));
  const created: string[] = [];
  const updated: string[] = [];
  const removed: string[] = [];

  for (const rule of desired) {
    const current = byName.get(rule.name);
    if (current) {
      await current.edit({ ...rule, reason: 'Onyx Core: settings sync' });
      updated.push(rule.name);
    } else {
      await guild.autoModerationRules.create({ ...rule, reason: 'Onyx Core: settings sync' });
      created.push(rule.name);
    }
  }

  for (const [name, rule] of byName) {
    if (name.startsWith(PREFIX) && !desired.some((entry) => entry.name === name)) {
      await rule.delete('Onyx Core: rule no longer configured');
      removed.push(name);
    }
  }

  if (cfg.modules.automod.filters.nsfw.enabled && guild.explicitContentFilter !== 2) {
    await guild.setExplicitContentFilter(2, 'Onyx Core: explicit media filter').catch(() => null);
  }

  log.info('native rules synced', {
    guild: guild.id,
    created: created.length,
    updated: updated.length,
    removed: removed.length,
  });
  return { created, updated, removed, total: desired.length };
}
