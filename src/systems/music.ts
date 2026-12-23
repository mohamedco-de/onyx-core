import { Connectors, Shoukaku, type NodeOption, type Player } from 'shoukaku';
import { MessageFlags, type ButtonInteraction, type ChatInputCommandInteraction, type Client, type GuildMember } from 'discord.js';
import config from '../config';
import { scoped } from '../logger';
import type { Lang } from '../i18n';
import type { SystemsContext } from './context';
import { panelEmbed, label } from './cards';
import { st } from './lang';
import { youtubeFirstVideoUrl } from './ytsearch';
import { nowPlayingRows, renderNowPlayingCard } from './music-card';
import { em, emojiRef } from './emojis';

const log = scoped('music');

interface TrackInfo {
  encoded: string;
  info: { title: string; author: string; length: number; uri?: string; artworkUrl?: string; isStream: boolean };
}

interface Queue {
  player: Player;
  tracks: TrackInfo[];
  textChannelId: string;
  loop: 'off' | 'track' | 'queue';
  volume: number;
  current: TrackInfo | null;
  paused: boolean;
  lang: Lang;
  requestedBy: string | null;
  card: { channelId: string; messageId: string } | null;
  lastCardAt: number;
}

function nodesFromEnv(): NodeOption[] {
  const raw = (process.env.LAVALINK_NODES ?? '').trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry, index) => {
      const [name, url, auth, secure] = entry.split('|');
      return {
        name: name || `node-${index + 1}`,
        url: (url ?? '').replace(/^https?:\/\//, ''),
        auth: auth ?? 'youshallnotpass',
        secure: secure === 'true' || (url ?? '').startsWith('https://'),
      } as NodeOption;
    })
    .filter((node) => Boolean(node.url));
}

export class MusicService {
  private shoukaku: Shoukaku | null = null;
  private queues = new Map<string, Queue>();
  private ready = false;

  constructor(private readonly client: Client) {}

  get online(): boolean {
    return this.ready;
  }

  async start(): Promise<void> {
    const nodes = nodesFromEnv();
    if (!nodes.length) {
      log.info('no lavalink nodes configured, music stays offline');
      return;
    }
    try {
      log.info(`connecting ${nodes.length} lavalink node(s): ${nodes.map((n) => `${n.name}@${n.url}`).join(', ')}`);
      this.shoukaku = new Shoukaku(new Connectors.DiscordJS(this.client), [], {
        resume: true,
        resumeTimeout: 30,
        reconnectTries: 3,
        moveOnDisconnect: false,
      });
      const manager = this.shoukaku as unknown as { id: string | null; addNode: (node: NodeOption) => void };
      if (!manager.id) manager.id = this.client.user?.id ?? null;
      log.info(`shoukaku ready; manager id=${String(manager.id)}, nodes=${nodes.length}`);
      for (const node of nodes) manager.addNode(node);
      this.shoukaku.on('ready', (name) => {
        this.ready = true;
        const session = this.shoukaku?.nodes.get(name)?.sessionId ?? null;
        log.info(`lavalink node ready: ${name} (session ${session})`);
      });
      this.shoukaku.on('error', (name, error) => log.error(`lavalink node ${name} error`, { error: String(error) }));
      this.shoukaku.on('reconnecting', (name, left) => log.warn(`lavalink node ${name} reconnecting, ${left} left`));
      this.shoukaku.on('debug', (name, info) => log.info(`[music-debug] ${name}: ${info}`));
      this.shoukaku.on('close', (name, code, reason) => log.warn(`lavalink node ${name} closed`, { code, reason }));
      // nodes connect asynchronously; a failure never blocks the bot
      setTimeout(() => {
        if (!this.ready) log.warn('no lavalink node came up; /music reports the engine as offline');
      }, 15000).unref?.();
    } catch (error) {
      log.error('music engine failed to start', { error: String(error) });
    }
  }

  private async join(guildId: string, channelId: string, textChannelId: string, lang: Lang): Promise<Queue | null> {
    if (!this.shoukaku || !this.ready) return null;
    const existing = this.queues.get(guildId);
    if (existing) {
      existing.textChannelId = textChannelId;
      existing.lang = lang;
      return existing;
    }
    try {
      const player = await this.shoukaku.joinVoiceChannel({ guildId, channelId, shardId: 0, deaf: true });
      const queue: Queue = {
        player,
        tracks: [],
        textChannelId,
        loop: 'off',
        volume: 60,
        current: null,
        paused: false,
        lang,
        requestedBy: null,
        card: null,
        lastCardAt: 0,
      };
      player.on('end', () => void this.next(guildId));
      player.on('exception', () => void this.next(guildId));
      player.on('start', (data: unknown) => {
        const payload = data as { track?: { info?: { title?: string; length?: number } }; info?: { title?: string; length?: number } };
        const info = payload?.track?.info ?? payload?.info ?? {};
        log.info(`track start: ${info.title ?? 'unknown'} (${Math.round((info.length ?? 0) / 1000)}s)`);
        void this.refreshCard(guildId, true);
      });
      // a heartbeat driven by the node's own player updates, so "playing" is
      // checked against a moving position and not against a node status tick
      let lastBeat = 0;
      player.on('update', () => {
        const now = Date.now();
        if (now - lastBeat < 10000) return;
        lastBeat = now;
        log.info(`position ${Math.round((player.position ?? 0) / 1000)}s on ${player.node?.name ?? '?'}`);
        void this.refreshCard(guildId);
      });
      this.queues.set(guildId, queue);
      return queue;
    } catch (error) {
      log.error('join failed', { error: String(error) });
      return null;
    }
  }

  private async next(guildId: string): Promise<void> {
    const queue = this.queues.get(guildId);
    if (!queue) return;
    if (queue.loop === 'track' && queue.current) {
      await queue.player.playTrack({ track: { encoded: queue.current.encoded } }).catch(() => undefined);
      return;
    }
    if (queue.loop === 'queue' && queue.current) queue.tracks.push(queue.current);
    const track = queue.tracks.shift() ?? null;
    queue.current = track;
    if (!track) {
      queue.player.stopTrack().catch(() => undefined);
      return;
    }
    await queue.player.playTrack({ track: { encoded: track.encoded } }).catch(() => undefined);
  }

  // resolution is the slow half of /music play. the public nodes lose youtube
  // search long before they lose playback, so the search runs on our side and
  // the node is only asked to load a URL it can actually fetch. both searches
  // run at once and the first usable answer wins.
  private resolveCache = new Map<string, TrackInfo>();

  private normalize(result: unknown): TrackInfo[] {
    const raw = (result ?? {}) as { loadType?: string; tracks?: TrackInfo[]; data?: TrackInfo[] | { tracks?: TrackInfo[] }; track?: TrackInfo };
    if (!raw.loadType || raw.loadType === 'empty' || raw.loadType === 'error') return [];
    const flat: TrackInfo[] = Array.isArray(raw.tracks)
      ? raw.tracks
      : Array.isArray(raw.data)
        ? raw.data
        : Array.isArray(raw.data?.tracks)
          ? raw.data.tracks
          : raw.track
            ? [raw.track]
            : [];
    return raw.loadType === 'search' ? flat.slice(0, 1) : flat;
  }

  private async resolveQuery(
    node: { rest: { resolve: (id: string) => Promise<unknown> } },
    query: string,
  ): Promise<TrackInfo[]> {
    const key = query.trim().toLowerCase();
    const cached = this.resolveCache.get(key);
    if (cached) {
      log.info(`resolve cache hit "${query.slice(0, 40)}"`);
      return [cached];
    }
    const started = Date.now();
    const attempt = async (identifier: string, timeoutMs = 2500): Promise<TrackInfo[]> => {
      const deadline = new Promise<unknown>((resolve) => setTimeout(() => resolve(undefined), timeoutMs));
      try {
        return this.normalize(await Promise.race([node.rest.resolve(identifier), deadline]));
      } catch {
        return [];
      }
    };
    const remember = (tracks: TrackInfo[]): TrackInfo[] => {
      if (tracks[0]) {
        if (this.resolveCache.size > 200) this.resolveCache.clear();
        this.resolveCache.set(key, tracks[0]);
      }
      log.info(`resolved "${query.slice(0, 40)}" in ${Date.now() - started}ms (${tracks.length})`);
      return tracks;
    };
    if (/^https?:\/\//.test(query)) return remember(await attempt(query, 6000));
    const [own, nodeSearch] = await Promise.all([youtubeFirstVideoUrl(query), attempt(`ytsearch:${query}`, 2500)]);
    if (own) {
      const found = await attempt(own, 4000);
      if (found.length) return remember(found);
    }
    if (nodeSearch.length) return remember(nodeSearch);
    for (const prefix of ['dzsearch', 'scsearch']) {
      const found = await attempt(`${prefix}:${query}`, 2000);
      if (found.length) return remember(found);
    }
    return remember([]);
  }

  async play(interaction: ChatInputCommandInteraction, ctx: SystemsContext, query: string): Promise<void> {
    const guild = interaction.guild!;
    const lang: Lang = ctx.store.getGuild(guild.id)?.locale ?? 'en';
    const cfg = ctx.systems.getGuild(guild.id);
    const member = interaction.member as GuildMember | null;
    const voiceChannel = member?.voice?.channelId ?? null;
    if (!voiceChannel) {
      log.warn('music: no voice channel on the member', {
        guild: guild.id,
        user: interaction.user.id,
        voiceChannel: member?.voice?.channelId ?? null,
        session: member?.voice?.sessionId ?? null,
        fromCache: Boolean(member),
      });
      await interaction.reply({ content: st(lang, 'music.no-voice'), flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply();
    const playStarted = Date.now();
    const queue = await this.join(guild.id, voiceChannel, interaction.channelId, lang);
    if (!queue) {
      await interaction.editReply({ content: st(lang, 'music.offline') });
      return;
    }
    const tracks = await this.resolveQuery(queue.player.node as unknown as { rest: { resolve: (id: string) => Promise<unknown> } }, query);
    if (!tracks.length) {
      await interaction.editReply({ content: st(lang, 'music.nothing') });
      return;
    }
    const room = cfg.music.maxQueue - queue.tracks.length;
    const accepted = tracks.slice(0, Math.max(1, room));
    queue.tracks.push(...accepted);
    if (accepted.length > 1) queue.volume = queue.volume || cfg.music.defaultVolume;
    if (!queue.current) await this.next(guild.id);
    log.info(`play ready in ${Date.now() - playStarted}ms`);
    const first = accepted[0];
    queue.requestedBy = interaction.user.tag;
    const playing = queue.current === first;
    const payload = await this.cardPayload(queue, playing ? {} : { track: first, label: st(lang, 'music.added'), position: 0 });
    const sent = await interaction.editReply(payload);
    queue.card = { channelId: sent.channelId, messageId: sent.id };
    queue.lastCardAt = Date.now();
  }

  /** the image card plus its control row, for whatever the queue is doing now */
  private async cardPayload(
    queue: Queue,
    options: { track?: TrackInfo; label?: string; position?: number } = {},
  ) {
    const track = options.track ?? queue.current;
    if (!track) return { content: st(queue.lang, 'music.nothing'), files: [], components: [] };
    const png = await renderNowPlayingCard({
      lang: queue.lang,
      label: options.label,
      title: track.info.title,
      author: track.info.author,
      artworkUrl: track.info.artworkUrl ?? null,
      position: options.position ?? queue.player.position ?? 0,
      length: track.info.length,
      paused: queue.paused,
      loop: queue.loop,
      volume: queue.volume,
      queueLength: queue.tracks.length,
      requester: queue.requestedBy,
    });
    return { files: [{ attachment: png, name: 'now-playing.png' }], components: nowPlayingRows({ paused: queue.paused, loop: queue.loop, lang: queue.lang }) };
  }

  /** keep the posted card in step with the player, without hammering the channel */
  private async refreshCard(guildId: string, force = false): Promise<void> {
    const queue = this.queues.get(guildId);
    if (!queue || !queue.card || !queue.current) return;
    const now = Date.now();
    if (!force && now - queue.lastCardAt < 15000) return;
    queue.lastCardAt = now;
    try {
      const channel = await this.client.channels.fetch(queue.card.channelId);
      if (!channel || !channel.isTextBased()) return;
      const message = await channel.messages.fetch(queue.card.messageId);
      await message.edit(await this.cardPayload(queue));
    } catch {
      /* the message was deleted or the channel is gone; the queue keeps playing */
    }
  }

  async handleButton(interaction: ButtonInteraction): Promise<void> {
    const guildId = interaction.guildId;
    if (!guildId) return;
    const action = interaction.customId.split(':')[2] ?? '';
    const queue = this.queues.get(guildId);
    const lang: Lang = queue?.lang ?? 'en';
    if (action === 'queue') {
      const snapshot = this.snapshot(guildId);
      const lines = snapshot.tracks.slice(0, 15).map((track, index) => `**${index + 1}.** ${track.info.title} · ${track.info.author}`);
      await interaction.reply({
        embeds: [
          panelEmbed({
            lang,
            title: st(lang, 'music.queue-title'),
            description: lines.length ? lines.join('\n') : st(lang, 'music.queue-empty'),
            fields: snapshot.current ? [{ name: st(lang, 'music.nowplaying'), value: snapshot.current.info.title }] : [],
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    if (!queue) {
      await interaction.reply({ content: st(lang, 'music.nothing'), flags: MessageFlags.Ephemeral });
      return;
    }
    if (action === 'pause') {
      queue.paused = !queue.paused;
      await queue.player.setPaused(queue.paused).catch(() => undefined);
    } else if (action === 'skip') {
      await queue.player.stopTrack().catch(() => undefined);
    } else if (action === 'stop') {
      this.queues.delete(guildId);
      await this.shoukaku?.leaveVoiceChannel(guildId).catch(() => undefined);
      await interaction
        .update({ content: st(lang, 'music.stopped'), embeds: [], files: [], attachments: [], components: [] })
        .catch(() => undefined);
      return;
    } else if (action === 'loop') {
      queue.loop = queue.loop === 'off' ? 'track' : queue.loop === 'track' ? 'queue' : 'off';
    } else if (action === 'shuffle') {
      for (let i = queue.tracks.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [queue.tracks[i], queue.tracks[j]] = [queue.tracks[j], queue.tracks[i]];
      }
    } else if (action === 'vol-') {
      await this.volume(guildId, queue.volume - 10);
    } else if (action === 'vol+') {
      await this.volume(guildId, queue.volume + 10);
    }
    queue.card = { channelId: interaction.channelId, messageId: interaction.message.id };
    await interaction.deferUpdate().catch(() => undefined);
    const live = this.queues.get(guildId);
    if (!live) return;
    await interaction.editReply(await this.cardPayload(live)).catch(() => undefined);
    live.lastCardAt = Date.now();
  }

  queueFor(guildId: string): Queue | null {
    return this.queues.get(guildId) ?? null;
  }

  async skip(guildId: string): Promise<void> {
    const queue = this.queues.get(guildId);
    if (!queue) return;
    await queue.player.stopTrack().catch(() => undefined);
  }

  async stop(guildId: string): Promise<void> {
    const queue = this.queues.get(guildId);
    if (!queue) return;
    this.queues.delete(guildId);
    await this.shoukaku?.leaveVoiceChannel(guildId).catch(() => undefined);
  }

  async pause(guildId: string, paused: boolean): Promise<void> {
    const queue = this.queues.get(guildId);
    if (!queue) return;
    queue.paused = paused;
    await queue.player.setPaused(paused).catch(() => undefined);
  }

  async volume(guildId: string, volume: number): Promise<void> {
    const queue = this.queues.get(guildId);
    if (!queue) return;
    queue.volume = Math.max(0, Math.min(150, volume));
    await queue.player.setGlobalVolume(queue.volume).catch(() => undefined);
  }

  setLoop(guildId: string, loop: 'off' | 'track' | 'queue'): void {
    const queue = this.queues.get(guildId);
    if (queue) queue.loop = loop;
  }

  snapshot(guildId: string): { current: TrackInfo | null; tracks: TrackInfo[]; loop: string; volume: number; paused: boolean } {
    const queue = this.queues.get(guildId);
    return {
      current: queue?.current ?? null,
      tracks: queue?.tracks ?? [],
      loop: queue?.loop ?? 'off',
      volume: queue?.volume ?? 0,
      paused: queue?.paused ?? false,
    };
  }
}

export async function handleMusic(interaction: ChatInputCommandInteraction, ctx: SystemsContext, music: MusicService): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang: Lang = ctx.store.getGuild(guild.id)?.locale ?? 'en';
  const cfg = ctx.systems.getGuild(guild.id);
  const sub = interaction.options.getSubcommand(true);
  if (!cfg.music.enabled) {
    await interaction.reply({ content: st(lang, 'music.disabled'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (sub !== 'nowplaying' && sub !== 'queue' && !music.online) {
    await interaction.reply({ content: st(lang, 'music.offline'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (cfg.music.djRoleId && sub !== 'queue' && sub !== 'nowplaying') {
    const member = interaction.member as GuildMember | null;
    if (!member?.roles.cache.has(cfg.music.djRoleId) && !interaction.memberPermissions?.has(8n)) {
      await interaction.reply({ content: st(lang, 'music.dj'), flags: MessageFlags.Ephemeral });
      return;
    }
  }

  switch (sub) {
    case 'play':
      await music.play(interaction, ctx, interaction.options.getString('query', true));
      return;
    case 'skip':
      await music.skip(guild.id);
      await interaction.reply({ content: st(lang, 'music.skipped') });
      return;
    case 'stop':
      await music.stop(guild.id);
      await interaction.reply({ content: st(lang, 'music.stopped') });
      return;
    case 'pause':
      await music.pause(guild.id, true);
      await interaction.reply({ content: st(lang, 'music.paused') });
      return;
    case 'resume':
      await music.pause(guild.id, false);
      await interaction.reply({ content: st(lang, 'music.resumed') });
      return;
    case 'volume': {
      const volume = interaction.options.getInteger('percent', true);
      await music.volume(guild.id, volume);
      await interaction.reply({ content: st(lang, 'music.volume', [Math.max(0, Math.min(150, volume))]) });
      return;
    }
    case 'loop': {
      const mode = (interaction.options.getString('mode') ?? 'off') as 'off' | 'track' | 'queue';
      music.setLoop(guild.id, mode);
      await interaction.reply({ content: st(lang, 'music.loop', [mode]) });
      return;
    }
    case 'queue': {
      const snapshot = music.snapshot(guild.id);
      const lines = snapshot.tracks
        .slice(0, 15)
        .map((track, index) => `**${index + 1}.** ${track.info.title} · ${track.info.author}`);
      await interaction.reply({
        embeds: [
          panelEmbed({
            lang,
            title: st(lang, 'music.queue-title'),
            description: lines.length ? lines.join('\n') : st(lang, 'music.queue-empty'),
            fields: snapshot.current
              ? [{ name: st(lang, 'music.nowplaying'), value: `${snapshot.current.info.title}` }]
              : [],
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    case 'nowplaying': {
      const snapshot = music.snapshot(guild.id);
      if (!snapshot.current) {
        await interaction.reply({ content: st(lang, 'music.nothing'), flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.reply({
        embeds: [
          panelEmbed({
            lang,
            title: st(lang, 'music.nowplaying'),
            description: `**${snapshot.current.info.title}**\n${snapshot.current.info.author}`,
            thumbnail: snapshot.current.info.artworkUrl ?? null,
            footer: `${em('loop')} ${snapshot.loop} · ${em('volume_down')} ${snapshot.volume}%`,
          }),
        ],
      });
      return;
    }
    default:
      await interaction.reply({ content: st(lang, 'error', [sub]), flags: MessageFlags.Ephemeral });
  }
}

export const MUSIC_BRAND = config.brand.name;
