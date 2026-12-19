import ar from './ar.json';
import en from './en.json';
import config from '../config';

export type Lang = 'en' | 'ar';

type Table = Record<string, string>;

const tables: Record<Lang, Table> = {
  en: en as Table,
  ar: ar as Table,
};

export const LANGUAGES: Array<{ code: Lang; label: string; native: string }> = [
  { code: 'en', label: 'English', native: 'English' },
  { code: 'ar', label: 'Arabic', native: 'العربية' },
];

export type Translate = (key: string, vars?: Array<string | number | null | undefined>) => string;

/** Build a translate function for one language, falling back to English per key. */
export function translator(lang: Lang): Translate {
  const table = tables[lang] ?? tables.en;
  return (key, vars) => {
    const template = table[key] ?? tables.en[key] ?? key;
    if (!vars || vars.length === 0) return template;
    return template.replace(/\{(\d+)\}/g, (_match, index: string) => {
      const value = vars[Number(index)];
      return value === null || value === undefined ? '' : String(value);
    });
  };
}

export function normalizeLang(value: unknown): Lang {
  // anything that is not an explicit choice falls back to the configured default
  return value === 'en' ? 'en' : value === 'ar' ? 'ar' : config.defaultLang;
}

export function textDir(lang: Lang): 'ltr' | 'rtl' {
  return lang === 'ar' ? 'rtl' : 'ltr';
}

export function hasKey(key: string): boolean {
  return key in tables.en;
}
