import { scoped } from '../logger';

const log = scoped('broadcast');
const API = 'https://discord.com/api/v10';

export interface BroadcastBot {
  id: string;
  username: string;
  discriminator: string;
}

export interface BroadcastGuild {
  id: string;
  name: string;
  owner: boolean;
}

export interface BroadcastResult {
  sent: number;
  failed: number;
  skipped: number;
  lines: string[];
}

type Json = Record<string, unknown>;

async function call(token: string, path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: Json | null }> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bot ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => null)) as Json | null;
  if (res.status === 429 && body) {
    const wait = Number(body.retry_after ?? 1);
    await new Promise((resolve) => setTimeout(resolve, Math.min(10_000, wait * 1000)));
    return call(token, path, init);
  }
  return { ok: res.ok, status: res.status, body };
}

/** Who the token belongs to. A wrong token, or a user token, stops here. */
export async function identify(token: string): Promise<BroadcastBot | null> {
  const res = await call(token, '/users/@me');
  if (!res.ok || !res.body) return null;
  const bot = res.body as { id?: string; username?: string; discriminator?: string; bot?: boolean };
  if (!bot.id || !bot.username) return null;
  if (bot.bot === false) return null;
  return { id: bot.id, username: bot.username, discriminator: bot.discriminator ?? '0' };
}

/** Every server the token's bot sits in. */
export async function listGuilds(token: string): Promise<BroadcastGuild[]> {
  const res = await call(token, '/users/@me/guilds');
  if (!res.ok || !Array.isArray(res.body)) return [];
  return (res.body as Array<{ id: string; name: string; owner?: boolean }>).map((guild) => ({
    id: guild.id,
    name: guild.name,
    owner: Boolean(guild.owner),
  }));
}

/** Where the message goes in one server: the system channel if the bot can
 *  post there, otherwise the first text channel it can actually write to. */
async function targetChannel(token: string, guildId: string): Promise<string | null> {
  const guild = await call(token, `/guilds/${guildId}`);
  const systemId = guild.ok && guild.body ? String(guild.body.system_channel_id ?? '') : '';
  if (systemId) return systemId;
  const channels = await call(token, `/guilds/${guildId}/channels`);
  if (!channels.ok || !Array.isArray(channels.body)) return null;
  const text = (channels.body as Array<{ id: string; type: number; position?: number }>)
    .filter((channel) => channel.type === 0 || channel.type === 5)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  return text[0]?.id ?? null;
}

/**
 * Sends one message from the supplied bot token to every server it is in,
 * minus the skip list, with a delay between sends so the token never trips
 * Discord's rate limits. The token is the operator's own: nothing here is
 * shared between servers and nothing is stored in plain text.
 */
export async function runBroadcast(input: {
  token: string;
  message: string;
  skip: string[];
  throttleSeconds: number;
  onProgress?: (line: string) => void;
}): Promise<BroadcastResult> {
  const guilds = await listGuilds(input.token);
  const skip = new Set(input.skip);
  const result: BroadcastResult = { sent: 0, failed: 0, skipped: 0, lines: [] };
  const delay = Math.max(1, input.throttleSeconds) * 1000;

  for (const guild of guilds) {
    if (skip.has(guild.id)) {
      result.skipped += 1;
      result.lines.push(`skip  ${guild.name}`);
      continue;
    }
    const channelId = await targetChannel(input.token, guild.id);
    if (!channelId) {
      result.failed += 1;
      result.lines.push(`no channel  ${guild.name}`);
      continue;
    }
    const sent = await call(input.token, `/channels/${channelId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content: input.message, allowed_mentions: { parse: [] } }),
    });
    if (sent.ok) {
      result.sent += 1;
      result.lines.push(`sent  ${guild.name}`);
    } else {
      result.failed += 1;
      result.lines.push(`failed (${sent.status})  ${guild.name}`);
      log.warn('broadcast send failed', { guild: guild.id, status: sent.status });
    }
    input.onProgress?.(result.lines[result.lines.length - 1] ?? '');
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  return result;
}
