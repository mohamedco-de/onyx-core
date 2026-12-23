import { translator, type Lang } from '../i18n';
import type { GuildConfig, GuildStats, ModuleKey } from '../types';

export interface ModuleMeta {
  label: string;
  icon: string;
  blurb: string;
  weight: number;
}

const BASE: Record<ModuleKey, { icon: string; weight: number }> = {
  antinuke: { icon: 'nuke', weight: 25 },
  antiraid: { icon: 'wave', weight: 20 },
  antispam: { icon: 'spam', weight: 12 },
  automod: { icon: 'filter', weight: 20 },
  massdelete: { icon: 'trash', weight: 8 },
  webhookguard: { icon: 'hook', weight: 8 },
  botguard: { icon: 'bot', weight: 7 },
};

export const MODULE_KEYS = Object.keys(BASE) as ModuleKey[];

export function moduleLabel(key: ModuleKey, lang: Lang = 'en'): string {
  return translator(lang)(`bot.module.${key}.label`);
}

export function moduleBlurb(key: ModuleKey, lang: Lang = 'en'): string {
  return translator(lang)(`bot.module.${key}.blurb`);
}

/** Module metadata in one language, shaped for the dashboard views. */
export function moduleMeta(lang: Lang = 'en'): Record<ModuleKey, ModuleMeta> {
  const out = {} as Record<ModuleKey, ModuleMeta>;
  for (const key of MODULE_KEYS) {
    out[key] = { label: moduleLabel(key, lang), blurb: moduleBlurb(key, lang), ...BASE[key] };
  }
  return out;
}

export const MODULE_META = moduleMeta('en');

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
  for (const key of MODULE_KEYS) {
    if (guild.modules[key].enabled) score += BASE[key].weight;
  }
  if (!guild.logChannelId) score -= 10;
  if (guild.whitelist.length === 0) score -= 5;
  if (guild.raidMode.active) score -= 10;
  const criticalOpen = stats?.bySeverity.critical ?? 0;
  score -= Math.min(15, criticalOpen * 5);
  return Math.max(0, Math.min(100, Math.round(score)));
}

export interface ScoreGap {
  id: string;
  label: string;
  points: number;
  href: string;
}

/** Everything that would raise the score, biggest first, with where to fix it. */
export function scoreGaps(guild: GuildConfig | null, stats: GuildStats | undefined, lang: Lang = 'en'): ScoreGap[] {
  if (!guild) return [];
  const t = translator(lang);
  const gaps: ScoreGap[] = [];
  for (const key of MODULE_KEYS) {
    if (guild.modules[key].enabled) continue;
    gaps.push({
      id: `module-${key}`,
      label: t(`bot.module.${key}.label`),
      points: BASE[key].weight,
      href: `/app/${guild.id}/m/${key}`,
    });
  }
  if (!guild.logChannelId) {
    gaps.push({ id: 'log', label: t('score.gap-log'), points: 10, href: `/app/${guild.id}/settings` });
  }
  if (guild.whitelist.length === 0) {
    gaps.push({ id: 'whitelist', label: t('score.gap-whitelist'), points: 5, href: `/app/${guild.id}/whitelist` });
  }
  if (guild.raidMode.active) {
    gaps.push({ id: 'raid', label: t('score.gap-raid'), points: 10, href: `/app/${guild.id}/settings` });
  }
  const critical = stats?.bySeverity.critical ?? 0;
  if (critical > 0) {
    gaps.push({ id: 'cases', label: t('score.gap-cases', [critical]), points: Math.min(15, critical * 5), href: `/app/${guild.id}/cases` });
  }
  return gaps.sort((a, b) => b.points - a.points);
}

export function moduleList(guild: GuildConfig | null, lang: Lang = 'en'): ModuleView[] {
  const meta = moduleMeta(lang);
  return MODULE_KEYS.map((key) => ({
    key,
    label: meta[key].label,
    icon: meta[key].icon,
    blurb: meta[key].blurb,
    enabled: Boolean(guild?.modules[key]?.enabled),
    config: guild?.modules[key] as ModuleView['config'],
  }));
}

export type PostureKey = 'fortified' | 'armed' | 'partial' | 'exposed';

export function postureKey(score: number): PostureKey {
  if (score >= 90) return 'fortified';
  if (score >= 70) return 'armed';
  if (score >= 45) return 'partial';
  return 'exposed';
}

export function postureLabel(score: number, lang: Lang = 'en'): string {
  return translator(lang)(`posture.${postureKey(score)}`);
}
