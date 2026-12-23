import fs from 'node:fs';
import { scoped } from '../logger';

/* The self-bot: a user-account token kept in its own file, never in the bot's env.
   Stage one reads only — account age, Nitro, boosts. Nothing here sends, joins or
   reacts; the token is only ever used for these GETs. */

const log = scoped('selfbot');
const TOKEN_PATH = process.env.SELF_TOKEN_FILE ?? '/opt/onyx-self/token';
const API = 'https://discord.com/api/v9';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let cachedToken: string | null | undefined;

export function selfToken(): string | null {
  if (cachedToken !== undefined) return cachedToken;
  try {
    const raw = fs.readFileSync(TOKEN_PATH, 'utf8').trim();
    cachedToken = raw.length > 20 ? raw : null;
  } catch {
    cachedToken = null;
  }
  return cachedToken;
}

export const selfBotReady = (): boolean => Boolean(selfToken());

export type SelfState = 'ok' | 'hidden' | 'dead' | 'error';

export interface AccountBadge {
  id: string;
  label: string;
  icon: string | null;
}

export interface AccountInfo {
  state: SelfState;
  note?: string;
  createdMs: number;
  ageDays: number;
  nitroType: number;
  nitroSince: number | null;
  boostingSince: number | null;
  bio: string | null;
  badges: AccountBadge[];
}

const createdFromId = (id: string): number => {
  try {
    return Number((BigInt(id) >> 22n) + 1420070400000n);
  } catch {
    return 0;
  }
};

type ProfileBadge = { id?: string; description?: string; icon?: string | null };

type ProfileBody = {
  user?: { id?: string };
  badges?: ProfileBadge[];
  bio?: string | null;
  premium_type?: number | null;
  premium_since?: string | null;
  premium_guild_since?: string | null;
  user_profile?: {
    bio?: string | null;
    premium_type?: number | null;
    premium_since?: string | null;
    premium_guild_since?: string | null;
  } | null;
};

const toMs = (value: string | null | undefined): number | null => {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
};

/** Token alive? Cached for a minute so a dead token is reported once, not on every call. */
let alive: { at: number; ok: boolean } | null = null;

async function tokenAlive(token: string): Promise<boolean> {
  if (alive && Date.now() - alive.at < 60_000) return alive.ok;
  try {
    const res = await fetch(`${API}/users/@me`, {
      headers: { authorization: token, 'user-agent': UA },
      signal: AbortSignal.timeout(8000),
    });
    alive = { at: Date.now(), ok: res.ok };
    return res.ok;
  } catch {
    alive = { at: Date.now(), ok: false };
    return false;
  }
}

export async function lookupAccount(userId: string, guildId?: string): Promise<AccountInfo> {
  const createdMs = createdFromId(userId);
  const base: AccountInfo = {
    state: 'ok',
    createdMs,
    ageDays: createdMs ? Math.floor((Date.now() - createdMs) / 86_400_000) : 0,
    nitroType: 0,
    nitroSince: null,
    boostingSince: null,
    bio: null,
    badges: [],
  };

  const token = selfToken();
  if (!token) return { ...base, state: 'dead', note: 'no token file' };
  if (!(await tokenAlive(token))) return { ...base, state: 'dead', note: 'token rejected' };

  const query = new URLSearchParams({ with_mutual_guilds: 'false' });
  if (guildId) query.set('guild_id', guildId);
  try {
    const res = await fetch(`${API}/users/${userId}/profile?${query.toString()}`, {
      headers: { authorization: token, 'user-agent': UA },
      signal: AbortSignal.timeout(9000),
    });
    if (res.status === 401) return { ...base, state: 'dead', note: 'token rejected' };
    if (res.status === 403 || res.status === 404) return { ...base, state: 'hidden' };
    if (!res.ok) return { ...base, state: 'error', note: `profile ${res.status}` };
    const body = (await res.json()) as ProfileBody;
    // the API carries these at the top level; user_profile is the older shape
    const profile = body.user_profile ?? {};
    const premiumType = body.premium_type ?? profile.premium_type ?? 0;
    return {
      ...base,
      nitroType: premiumType ?? 0,
      nitroSince: toMs(body.premium_since ?? profile.premium_since),
      boostingSince: toMs(body.premium_guild_since ?? profile.premium_guild_since),
      bio: body.bio ?? profile.bio ?? null,
      badges: (body.badges ?? [])
        .filter((badge) => Boolean(badge.id))
        .map((badge) => ({
          id: badge.id as string,
          label: badge.description ?? (badge.id as string),
          icon: badge.icon ?? null,
        })),
    };
  } catch (error) {
    log.warn('profile lookup failed', { error: (error as Error).message });
    return { ...base, state: 'error', note: (error as Error).message };
  }
}
