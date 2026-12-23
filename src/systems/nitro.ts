import fs from 'node:fs';
import path from 'node:path';
import type { Client, Guild, GuildMember, User } from 'discord.js';
import config from '../config';

/* What a bot can actually see about a member's Nitro and boost status.
   Discord never sends a premium_type field to bots, so "has Nitro" is read from
   the cosmetics a Nitro account carries (name styles, avatar decoration, banner,
   nameplate collectible, accent colour). Boost comes from the guild member
   endpoint, which only answers while the member is in the guild. */

export interface NitroPerk {
  key: string;
  labelAr: string;
  labelEn: string;
  /** what Discord returned, in the member's own values */
  valueAr: string;
  valueEn: string;
  present: boolean;
}

/** The optional user-account token, read from the environment or a file in the data
    directory. Without it the Nitro read falls back to what a bot token can see. */
export function userToken(): string | null {
  if (String(process.env.NITRO_USER_TOKEN ?? 'true').toLowerCase() === 'false') return null;
  const fromEnv = String(process.env.USER_TOKEN ?? '').trim();
  if (fromEnv.length > 20) return fromEnv.replace(/^Bot\s+/i, '').replace(/^["']|["']$/g, '');
  try {
    const file = path.join(config.dataDir, 'user-token');
    const raw = fs.readFileSync(file, 'utf8').trim().replace(/^Bot\s+/i, '').replace(/^["']|["']$/g, '');
    return raw.length > 20 ? raw : null;
  } catch {
    return null;
  }
}

export interface UserProfile {
  premiumSince: number | null;
  premiumGuildSince: number | null;
  /** months from the premium_tenure_N_month badge, when Discord exposes one */
  tenureMonths: number | null;
  badgeIds: string[];
}

const profileCache = new Map<string, { at: number; data: UserProfile | null }>();
const PROFILE_TTL = 30 * 60 * 1000;
let lastCall = 0;

/** GET /users/{id}/profile with the user token — the only place premium_since and the
    tenure badge are exposed. One call every 2.5s at most, cached for half an hour. */
export async function fetchUserProfile(userId: string): Promise<UserProfile | null> {
  const token = userToken();
  if (!token) return null;
  const hit = profileCache.get(userId);
  if (hit && Date.now() - hit.at < PROFILE_TTL) return hit.data;
  const wait = 2500 - (Date.now() - lastCall);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastCall = Date.now();
  try {
    const response = await fetch(
      `https://discord.com/api/v9/users/${userId}/profile?with_mutual_guilds=false&with_mutual_friends=false`,
      { headers: { Authorization: token, 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(10000) },
    );
    if (!response.ok) {
      profileCache.set(userId, { at: Date.now(), data: null });
      return null;
    }
    const body = (await response.json()) as {
      premium_since?: string | null;
      premium_guild_since?: string | null;
      badges?: Array<{ id?: string }>;
    };
    const badgeIds = (body.badges ?? []).map((badge) => String(badge.id ?? ''));
    const tenure = badgeIds.map((id) => id.match(/^premium_tenure_(\d+)_month/)).find(Boolean);
    const data: UserProfile = {
      premiumSince: body.premium_since ? Date.parse(body.premium_since) : null,
      premiumGuildSince: body.premium_guild_since ? Date.parse(body.premium_guild_since) : null,
      tenureMonths: tenure ? Number(tenure[1]) : null,
      badgeIds,
    };
    profileCache.set(userId, { at: Date.now(), data });
    return data;
  } catch {
    profileCache.set(userId, { at: Date.now(), data: null });
    return null;
  }
}

export interface NitroInfo {
  id: string;
  username: string;
  displayName: string;
  inGuild: boolean;
  perks: NitroPerk[];
  detected: number;
  premiumSince: number | null;
  guildBoosts: number;
  guildTier: number;
  /** nitro read through the user token, when one is configured */
  nitroSince: number | null;
  nitroTenureMonths: number | null;
  nitroSource: 'user' | 'bot';
}

interface RawUser {
  id: string;
  username: string;
  global_name?: string | null;
  banner?: string | null;
  accent_color?: number | null;
  avatar_decoration_data?: { asset?: string; sku_id?: string; expires_at?: string | null } | null;
  display_name_styles?: { font_id?: number; effect_id?: number; colors?: unknown } | null;
  collectibles?: { nameplate?: { label?: string; palette?: string; sku_id?: string } } | null;
}

const none = (ar: boolean): string => (ar ? 'لا يوجد' : 'none');

/** The user object as Discord returns it, plus the guild member view when we share a guild. */
export async function readNitro(
  client: Client,
  userId: string,
  guild: Guild | null,
  lang: 'ar' | 'en',
): Promise<NitroInfo | null> {
  const ar = lang === 'ar';
  let raw: RawUser | null = null;
  try {
    const response = await fetch(`https://discord.com/api/v10/users/${userId}`, {
      headers: { Authorization: `Bot ${client.token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) raw = (await response.json()) as RawUser;
  } catch {
    raw = null;
  }
  if (!raw) return null;

  let member: GuildMember | null = null;
  if (guild) member = await guild.members.fetch(userId).catch(() => null);
  const user: User | null = await client.users.fetch(userId).catch(() => null);

  const decoration = raw.avatar_decoration_data ?? null;
  const styles = raw.display_name_styles ?? null;
  const nameplate = raw.collectibles?.nameplate ?? null;
  const banner = raw.banner ?? null;
  const accent = raw.accent_color ?? null;

  const perks: NitroPerk[] = [
    {
      key: 'styles',
      labelAr: 'فونت وإفكت الاسم',
      labelEn: 'Name styles',
      valueAr: styles ? `فونت ${styles.font_id ?? '—'} · إفكت ${styles.effect_id ?? '—'}` : none(ar),
      valueEn: styles ? `font ${styles.font_id ?? '—'} · effect ${styles.effect_id ?? '—'}` : none(ar),
      present: Boolean(styles),
    },
    {
      key: 'decoration',
      labelAr: 'زينة الأفتار',
      labelEn: 'Avatar decoration',
      valueAr: decoration?.asset ? decoration.asset.slice(0, 18) : none(ar),
      valueEn: decoration?.asset ? decoration.asset.slice(0, 18) : none(ar),
      present: Boolean(decoration?.asset),
    },
    {
      key: 'nameplate',
      labelAr: 'لوحة الاسم',
      labelEn: 'Nameplate',
      valueAr: nameplate ? (nameplate.palette ?? 'مفعّلة') : none(ar),
      valueEn: nameplate ? (nameplate.palette ?? 'on') : none(ar),
      present: Boolean(nameplate),
    },
    {
      key: 'banner',
      labelAr: 'بانر البروفايل',
      labelEn: 'Profile banner',
      valueAr: banner ? 'موجود' : none(ar),
      valueEn: banner ? 'present' : none(ar),
      present: Boolean(banner),
    },
    {
      key: 'accent',
      labelAr: 'لون البروفايل',
      labelEn: 'Accent colour',
      valueAr: accent ? `#${accent.toString(16).padStart(6, '0')}` : none(ar),
      valueEn: accent ? `#${accent.toString(16).padStart(6, '0')}` : none(ar),
      present: Boolean(accent),
    },
  ];

  const profile = await fetchUserProfile(userId).catch(() => null);
  const nitroSince = profile?.premiumSince ?? null;
  const tenure = profile?.tenureMonths ?? null;

  return {
    id: raw.id,
    username: raw.username,
    displayName: user?.displayName ?? raw.global_name ?? raw.username,
    inGuild: Boolean(member),
    perks,
    detected: perks.filter((perk) => perk.present).length,
    premiumSince: member?.premiumSince?.getTime() ?? profile?.premiumGuildSince ?? null,
    guildBoosts: guild?.premiumSubscriptionCount ?? 0,
    guildTier: Number(guild?.premiumTier ?? 0),
    nitroSince,
    nitroTenureMonths: tenure,
    nitroSource: profile ? 'user' : 'bot',
  };
}
