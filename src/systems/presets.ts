import type { ModuleKey, GuildConfig } from '../types';
import type { Store } from '../db/store';

/* Ready modes. A preset is a starting point, not a lock: it writes real values
   into the module settings, and every field stays editable afterwards. */

export type PresetKey = 'strict' | 'balanced' | 'quiet';

export const PRESET_KEYS: PresetKey[] = ['strict', 'balanced', 'quiet'];

type ModulePatch = Record<string, unknown>;

interface Preset {
  /** what the mode is for, in one line, both languages */
  blurb: { en: string; ar: string };
  modules: Partial<Record<ModuleKey, ModulePatch>>;
}

export const PRESETS: Record<PresetKey, Preset> = {
  strict: {
    blurb: {
      en: 'Small thresholds, long punishments. For a server under attack or one that wants no room for mistakes.',
      ar: 'حدود ضيقة وعقوبات طويلة. لسيرفر تحت هجوم أو سيرفر ما يقبلش أي خطأ.',
    },
    modules: {
      antinuke: { enabled: true, punishment: 'ban', burst: { count: 4, windowMs: 60000 } },
      antiraid: { enabled: true, punishment: 'kick', minAccountAgeDays: 14, joinRate: { count: 5, windowMs: 30000 }, lockdown: true },
      antispam: { enabled: true, punishment: 'timeout', timeoutMinutes: 30, rate: { count: 4, windowMs: 5000 }, escalateAfter: 2 },
      automod: { enabled: true, punishment: 'timeout', timeoutMinutes: 15 },
      massdelete: { enabled: true, punishment: 'timeout', timeoutMinutes: 60, count: 5 },
      webhookguard: { enabled: true, action: 'delete' },
      botguard: { enabled: true, action: 'kick' },
    },
  },
  balanced: {
    blurb: {
      en: 'The defaults the bot ships with: real protection, normal thresholds.',
      ar: 'الإعدادات الافتراضية: حماية فعلية بحدود طبيعية.',
    },
    modules: {
      antinuke: { enabled: true, punishment: 'ban', burst: { count: 7, windowMs: 60000 } },
      antiraid: { enabled: true, punishment: 'kick', minAccountAgeDays: 7, joinRate: { count: 10, windowMs: 30000 }, lockdown: true },
      antispam: { enabled: true, punishment: 'timeout', timeoutMinutes: 10, rate: { count: 6, windowMs: 5000 }, escalateAfter: 3 },
      automod: { enabled: true, punishment: 'delete', timeoutMinutes: 10 },
      massdelete: { enabled: true, punishment: 'timeout', timeoutMinutes: 30, count: 8 },
      webhookguard: { enabled: true, action: 'delete' },
      botguard: { enabled: true, action: 'kick' },
    },
  },
  quiet: {
    blurb: {
      en: 'Only the loud things get punished: nukes, raids and webhook spam. Normal chat is left alone.',
      ar: 'اللي بيتعاقب بس هو الكبير: النيوك والريد واسپام الويب هوك. الكلام العادي مفتوح.',
    },
    modules: {
      antinuke: { enabled: true, punishment: 'ban', burst: { count: 10, windowMs: 60000 } },
      antiraid: { enabled: true, punishment: 'kick', minAccountAgeDays: 3, joinRate: { count: 20, windowMs: 30000 }, lockdown: true },
      antispam: { enabled: false, punishment: 'timeout', timeoutMinutes: 5, rate: { count: 12, windowMs: 5000 }, escalateAfter: 5 },
      automod: { enabled: true, punishment: 'delete', timeoutMinutes: 5 },
      massdelete: { enabled: true, punishment: 'timeout', timeoutMinutes: 15, count: 12 },
      webhookguard: { enabled: true, action: 'delete' },
      botguard: { enabled: true, action: 'kick' },
    },
  },
};

/** Writes the preset's values into the guild and remembers which one is active. */
export function applyPreset(store: Store, guildId: string, key: PresetKey): GuildConfig {
  const preset = PRESETS[key];
  const cfg = store.upsertGuild(guildId, {
    modules: preset.modules as never,
    preset: key,
  } as never);
  store.addEvent({
    guildId: cfg.id,
    level: 'info',
    module: 'system',
    message: `Protection preset set to ${key}`,
  });
  return cfg;
}
