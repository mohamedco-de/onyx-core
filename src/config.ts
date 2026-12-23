import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

const bool = (value: string | undefined, fallback = false): boolean =>
  value === undefined ? fallback : /^(1|true|yes|on)$/i.test(value.trim());

const port = Number(process.env.PORT ?? 4020);

export interface BrandConfig {
  name: string;
  tagline: string;
  copyright: string;
  color: number;
  colorSoft: number;
  colorDanger: number;
}

export interface AppConfig {
  demo: boolean;
  defaultLang: 'en' | 'ar';
  port: number;
  baseUrl: string;
  sessionSecret: string;
  token: string;
  clientId: string;
  clientSecret: string;
  ownerIds: string[];
  dataDir: string;
  /** the one server this install serves; empty means "largest guild the bot is in" */
  primaryGuildId: string;
  brand: BrandConfig;
  discord: {
    api: string;
    authorize: string;
    token: string;
    scopes: string[];
  };
}

const config: AppConfig = {
  demo: bool(process.env.ONYX_DEMO, false),
  // what a visitor with no session sees, link-preview crawlers included
  defaultLang: process.env.DEFAULT_LANG === 'ar' ? ('ar' as const) : ('en' as const),
  port,
  baseUrl: (process.env.BASE_URL ?? `http://localhost:${port}`).replace(/\/$/, ''),
  sessionSecret: process.env.SESSION_SECRET ?? 'onyx-core-local-session-secret',

  token: process.env.DISCORD_TOKEN ?? '',
  clientId: process.env.DISCORD_CLIENT_ID ?? '',
  clientSecret: process.env.DISCORD_CLIENT_SECRET ?? '',

  ownerIds: (process.env.OWNER_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean),

  dataDir: process.env.DATA_DIR ?? path.join(__dirname, '..', 'data'),
  primaryGuildId: (process.env.PRIMARY_GUILD_ID ?? '').trim(),

  brand: {
    name: 'Onyx Core',
    tagline: 'Server protection, engineered.',
    copyright: '© 2026 Mohamed — Onyx Core',
    color: 0x2563eb,
    colorSoft: 0x3b82f6,
    colorDanger: 0xef4444,
  },

  discord: {
    api: 'https://discord.com/api/v10',
    authorize: 'https://discord.com/oauth2/authorize',
    token: 'https://discord.com/api/oauth2/token',
    scopes: ['identify', 'guilds'],
  },
};

export default config;
