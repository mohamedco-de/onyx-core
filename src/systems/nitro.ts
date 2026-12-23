import type { Client, Guild, GuildMember, User } from 'discord.js';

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

  return {
    id: raw.id,
    username: raw.username,
    displayName: user?.displayName ?? raw.global_name ?? raw.username,
    inGuild: Boolean(member),
    perks,
    detected: perks.filter((perk) => perk.present).length,
    premiumSince: member?.premiumSince?.getTime() ?? null,
    guildBoosts: guild?.premiumSubscriptionCount ?? 0,
    guildTier: Number(guild?.premiumTier ?? 0),
  };
}
