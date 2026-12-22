import crypto from 'node:crypto';
import config from '../config';
import type { GuildConfig, SessionUser } from '../types';

const MANAGE_GUILD = 0x20n;

export interface DiscordGuild {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
  permissions: string;
}

export interface DiscordProfile {
  id: string;
  username: string;
  global_name?: string | null;
  avatar: string | null;
}

export function loginUrl(state: string, challenge?: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: `${config.baseUrl}/auth/callback`,
    response_type: 'code',
    scope: config.discord.scopes.join(' '),
    state,
    prompt: 'none',
  });
  // PKCE: the verifier never leaves the server session
  if (challenge) {
    params.set('code_challenge', challenge);
    params.set('code_challenge_method', 'S256');
  }
  return `${config.discord.authorize}?${params.toString()}`;
}

export const newState = (): string => crypto.randomBytes(16).toString('hex');

export async function exchangeCode(code: string, verifier?: string): Promise<{ access_token: string }> {
  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: 'authorization_code',
    code,
    redirect_uri: `${config.baseUrl}/auth/callback`,
  });
  if (verifier) body.set('code_verifier', verifier);
  const res = await fetch(config.discord.token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) throw new Error(`token exchange failed (${res.status})`);
  return (await res.json()) as { access_token: string };
}

export async function fetchMe(accessToken: string): Promise<DiscordProfile> {
  const res = await fetch(`${config.discord.api}/users/@me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`user fetch failed (${res.status})`);
  return (await res.json()) as DiscordProfile;
}

export async function fetchGuilds(accessToken: string): Promise<DiscordGuild[]> {
  const res = await fetch(`${config.discord.api}/users/@me/guilds`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`guild fetch failed (${res.status})`);
  const guilds = (await res.json()) as Array<{
    id: string;
    name: string;
    icon: string | null;
    owner: boolean;
    permissions: string;
  }>;
  return guilds.map((guild) => ({
    id: guild.id,
    name: guild.name,
    icon: guild.icon,
    owner: Boolean(guild.owner),
    permissions: guild.permissions,
  }));
}

export function canManage(user: SessionUser | undefined, guildId: string, guildCfg: GuildConfig | null): boolean {
  if (!user) return false;
  if (user.isAdmin) return true;
  if (guildCfg?.ownerId && guildCfg.ownerId === user.id) return true;
  const entry = user.guilds.find((guild) => guild.id === guildId);
  if (!entry) return false;
  if (entry.owner) return true;
  try {
    return (BigInt(entry.permissions) & MANAGE_GUILD) === MANAGE_GUILD;
  } catch {
    return false;
  }
}

export function avatarUrl(id: string, hash: string | null, size = 64): string | null {
  if (hash) {
    const ext = hash.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${id}/${hash}.${ext}?size=${size}`;
  }
  try {
    const index = Number((BigInt(id) >> 22n) % 6n);
    return `https://cdn.discordapp.com/embed/avatars/${Number.isNaN(index) ? 0 : index}.png`;
  } catch {
    return null;
  }
}
