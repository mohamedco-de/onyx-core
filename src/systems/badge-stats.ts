import type { Activity } from 'discord.js';
import type { SystemsContext } from './context';
import type { BadgeStats } from './badge-cards';

/* Presence counters for the badge tracker. The gateway hands us what a member
   is doing; we bank the elapsed time against the previous activity whenever it
   changes, and once a minute for sessions still running, into the member's
   profile. Streaming and playtime therefore start counting from the day this
   shipped — the bot has no history to backfill. */

type Live = { kind: 'stream' | 'game' | null; game: string | null; since: number };

const live = new Map<string, Live>();
const MAX_GAMES = 300;

const keyOf = (guildId: string, userId: string): string => `${guildId}:${userId}`;

const read = (ctx: SystemsContext, guildId: string, userId: string): BadgeStats => {
  const profile = ctx.systems.getProfile(guildId, userId);
  return {
    streamSeconds: profile?.streamSeconds ?? 0,
    gameSeconds: profile?.gameSeconds ?? 0,
    games: profile?.games ?? [],
  };
};

function bank(ctx: SystemsContext, guildId: string, userId: string, at: number): void {
  const entry = live.get(keyOf(guildId, userId));
  if (!entry || !entry.kind) return;
  const seconds = Math.floor((at - entry.since) / 1000);
  if (seconds < 10) {
    entry.since = at;
    return;
  }
  const stats = read(ctx, guildId, userId);
  if (entry.kind === 'stream') {
    ctx.systems.patchProfile(guildId, userId, { streamSeconds: stats.streamSeconds + seconds });
  } else if (entry.kind === 'game' && entry.game) {
    const games = stats.games.includes(entry.game) ? stats.games : [...stats.games, entry.game].slice(-MAX_GAMES);
    ctx.systems.patchProfile(guildId, userId, { gameSeconds: stats.gameSeconds + seconds, games });
  }
  entry.since = at;
}

const pick = (activities: readonly Activity[]): { kind: 'stream' | 'game' | null; game: string | null } => {
  const streaming = activities.find((entry) => entry.type === 1);
  if (streaming) return { kind: 'stream', game: null };
  const playing = activities.find((entry) => entry.type === 0 && entry.name !== 'Custom Status');
  if (playing) return { kind: 'game', game: playing.name };
  return { kind: null, game: null };
};

/** Bank the time on the previous activity, then start the new one. */
export function trackPresence(
  ctx: SystemsContext,
  guildId: string,
  userId: string,
  activities: readonly Activity[],
  now = Date.now(),
): void {
  const key = keyOf(guildId, userId);
  const current = pick(activities);
  if (live.has(key)) bank(ctx, guildId, userId, now);
  const previous = live.get(key);
  if (!current.kind) {
    live.delete(key);
    return;
  }
  live.set(key, {
    kind: current.kind,
    game: current.game,
    since: previous && previous.kind === current.kind && previous.game === current.game ? previous.since : now,
  });
}

/** Fold the running sessions in, so a member who never goes offline still counts. */
export function flushPresence(ctx: SystemsContext, now = Date.now()): void {
  for (const [key] of live) {
    const [guildId, userId] = key.split(':');
    bank(ctx, guildId, userId, now);
  }
}

export function badgeStats(ctx: SystemsContext, guildId: string, userId: string): BadgeStats {
  const stats = read(ctx, guildId, userId);
  const entry = live.get(keyOf(guildId, userId));
  if (!entry || !entry.kind) return stats;
  const seconds = Math.floor((Date.now() - entry.since) / 1000);
  if (seconds < 1) return stats;
  if (entry.kind === 'stream') return { ...stats, streamSeconds: stats.streamSeconds + seconds };
  if (entry.game) {
    return {
      ...stats,
      gameSeconds: stats.gameSeconds + seconds,
      games: stats.games.includes(entry.game) ? stats.games : [...stats.games, entry.game],
    };
  }
  return stats;
}
