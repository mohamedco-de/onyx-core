import type { GuildConfig, GuildStats, ModuleKey } from '../types';

export interface ModuleMeta {
  label: string;
  icon: string;
  blurb: string;
  weight: number;
}

export const MODULE_META: Record<ModuleKey, ModuleMeta> = {
  antinuke: {
    label: 'Anti-Nuke',
    icon: 'nuke',
    blurb: 'Catches mass channel, role, ban and webhook destruction from a compromised staff account.',
    weight: 25,
  },
  antiraid: {
    label: 'Anti-Raid',
    icon: 'wave',
    blurb: 'Join-rate detection, new-account gate and automatic lockdown when a wave hits.',
    weight: 20,
  },
  antispam: {
    label: 'Anti-Spam',
    icon: 'spam',
    blurb: 'Rate limits, duplicate floods and mention spam, with timeouts that escalate.',
    weight: 12,
  },
  automod: {
    label: 'AutoMod',
    icon: 'filter',
    blurb: 'Bad words, caps, emoji floods, phishing links, invites and NSFW content.',
    weight: 20,
  },
  massdelete: {
    label: 'Mass Delete',
    icon: 'trash',
    blurb: 'Watches audit-log deletions and stops a member purging a channel.',
    weight: 8,
  },
  webhookguard: {
    label: 'Webhook Guard',
    icon: 'hook',
    blurb: 'Deletes webhooks created outside the whitelist before they can be used.',
    weight: 8,
  },
  botguard: {
    label: 'Bot Guard',
    icon: 'bot',
    blurb: 'Removes bots that were added without authorisation.',
    weight: 7,
  },
};

export interface ModuleView {
  key: ModuleKey;
  label: string;
  icon: string;
  blurb: string;
  enabled: boolean;
  config: GuildConfig['modules'][ModuleKey];
}

export function protectionScore(guild: GuildConfig | null, stats?: GuildStats): number {
  if (!guild) return 0;
  let score = 0;
  for (const [key, meta] of Object.entries(MODULE_META)) {
    if (guild.modules[key as ModuleKey].enabled) score += meta.weight;
  }
  if (!guild.logChannelId) score -= 10;
  if (guild.whitelist.length === 0) score -= 5;
  if (guild.raidMode.active) score -= 10;
  const criticalOpen = stats?.bySeverity.critical ?? 0;
  score -= Math.min(15, criticalOpen * 5);
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function moduleList(guild: GuildConfig | null): ModuleView[] {
  return (Object.keys(MODULE_META) as ModuleKey[]).map((key) => {
    const meta = MODULE_META[key];
    return {
      key,
      label: meta.label,
      icon: meta.icon,
      blurb: meta.blurb,
      enabled: Boolean(guild?.modules[key]?.enabled),
      config: guild?.modules[key] as ModuleView['config'],
    };
  });
}

export function postureLabel(score: number): string {
  if (score >= 90) return 'Fortified';
  if (score >= 70) return 'Armed';
  if (score >= 45) return 'Partial';
  return 'Exposed';
}
