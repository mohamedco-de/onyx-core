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
  /** how many times the current track was restarted after a node error */
  retries?: number;
  /** true while a retry is in flight, so duplicate events do not stack */
  retrying?: boolean;
}

function windowlessTimeout(fn: () => void, ms: number): void {
  const timer = setTimeout(fn, ms);
  timer.unref?.();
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

  /** higher means "this node failed to actually play", used by the resolver */
  private readonly nodeHealth = new Map<string, number>();

  /** After a start, prove the position moves; a frozen node gets marked bad. */
  private watchStart(guildId: string, player: Player): void {
    const name = player.node?.name ?? '?';
    windowlessTimeout(() => {
      const queue = this.queues.get(guildId);
      if (!queue || queue.player !== player || !queue.current || queue.paused) return;
      const position = player.position ?? 0;
      if (position > 1500) {
        this.nodeHealth.set(name, 0);
        return;
      }
      this.nodeHealth.set(name, (this.nodeHealth.get(name) ?? 0) + 1000);
      log.warn(`node ${name} did not advance the position, marked unhealthy`);
      void player.move().catch(() => undefined);
    }, 9000);
  }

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
        // a public node can accept a track and then never move the position.
        // the bot remembers which node did that and stops choosing it.
        nodeResolver: (nodes) => {
          const live = [...nodes.values()].filter((node) => node.state === 1);
          if (!live.length) return [...nodes.values()][0];
          return live.sort(
            (a, b) => (this.nodeHealth.get(a.name) ?? 0) - (this.nodeHealth.get(b.name) ?? 0) || a.penalties - b.penalties,
          )[0];
        },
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
      // every five minutes each node is asked to resolve a known track: a node
      // that cannot even resolve is taken out of the rotation before a member
      // ever hears a failed play
      const probe = setInterval(() => {
        for (const node of this.shoukaku?.nodes.values() ?? []) {
          if (node.state !== 1) continue;
          void node.rest
            .resolve('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
            .then((result) => {
              const load = (result as { loadType?: string })?.loadType;
              if (load === 'track' || load === 'playlist') {
                this.nodeHealth.set(node.name, Math.max(0, (this.nodeHealth.get(node.name) ?? 0) - 250));
              } else {
                this.nodeHealth.set(node.name, (this.nodeHealth.get(node.name) ?? 0) + 500);
                log.warn(`node ${node.name} cannot resolve a test track (${load ?? 'error'})`);
              }
            })
            .catch(() => {
              this.nodeHealth.set(node.name, (this.nodeHealth.get(node.name) ?? 0) + 500);
              log.warn(`node ${node.name} failed the resolve probe`);
            });
        }
      }, 5 * 60_000);
      probe.unref?.();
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
      player.on('end', (data: { reason?: string }) => {
        const reason = String(data?.reason ?? '');
        if (reason === 'loadFailed' || reason === 'cleanup') {
          log.warn(`track ended early (${reason}) on ${player.node?.name ?? '?'}`);
          void this.retryOrNext(guildId);
          return;
        }
        void this.next(guildId);
      });
      player.on('stuck', () => void this.retryOrNext(guildId));
      // a public node can drop a track right after it starts: put the same
      // track back on instead of emptying the queue over one bad node
      player.on('exception', () => void this.retryOrNext(guildId));
      player.on('start', (data: unknown) => {
        const live = this.queues.get(guildId);
        if (live) live.retries = 0;
        const payload = data as { track?: { info?: { title?: string; length?: number } }; info?: { title?: string; length?: number } };
        const info = payload?.track?.info ?? payload?.info ?? {};
        log.info(`track start: ${info.title ?? 'unknown'} (${Math.round((info.length ?? 0) / 1000)}s)`);
        this.watchStart(guildId, player);
        void this.refreshCard(guildId, true);
      });
      // a heartbeat driven by the node's own player updates, so "playing" is
      // checked against a moving position and not against a node status tick
      let lastBeat = 0;
      player.on('update', () => {
        const now = Date.now();
        if (now - lastBeat < 10000) return;
        lastBeat = now;
        // the heartbeat proves playback in the log; the card itself is only
        // redrawn on a real state change, because a redraw flashes the message
        log.info(`position ${Math.round((player.position ?? 0) / 1000)}s on ${player.node?.name ?? '?'}`);
      });
      this.queues.set(guildId, queue);
      return queue;
    } catch (error) {
      log.error('join failed', { error: String(error) });
      return null;
    }
  }

  /** Restarts the current track after a node error, twice at most. */
  private async retryOrNext(guildId: string): Promise<void> {
    const queue = this.queues.get(guildId);
    if (!queue) return;
    // two gateway events can land for one failure; only one retry may run
    if (queue.retrying) return;
    const track = queue.current;
    const tries = queue.retries ?? 0;
    if (track && tries < 2) {
      queue.retrying = true;
      queue.retries = tries + 1;
      const nodeName = queue.player.node?.name ?? '?';
      this.nodeHealth.set(nodeName, (this.nodeHealth.get(nodeName) ?? 0) + 1000);
      log.warn(`track dropped by ${nodeName}, retry ${queue.retries}/2 on another node`);
      try {
        // move() hands the player to the next node in the resolver's order
        await queue.player.move().catch(() => undefined);
        await queue.player.playTrack({ track: { encoded: track.encoded } });
      } catch (error) {
        log.warn(`retry failed: ${String((error as Error)?.message ?? error)}`);
      } finally {
        queue.retrying = false;
      }
      return;
    }
    if (track) {
      // every retry is spent: say it in the channel instead of dying quietly
      const channel = await this.client.channels.fetch(queue.textChannelId).catch(() => null);
      if (channel && 'send' in channel) {
        await channel.send({ content: st(queue.lang, 'music.node-down') }).catch(() => undefined);
      }
    }
    await this.next(guildId);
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
      // the queue ran dry: mark the card so it stops looking playable
      queue.player.stopTrack().catch(() => undefined);
      await this.closeCard(guildId, queue.lang);
      this.queues.delete(guildId);
      await this.shoukaku?.leaveVoiceChannel(guildId).catch(() => undefined);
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
    const previous = queue.card;
    const sent = await interaction.editReply(payload);
    queue.card = { channelId: sent.channelId, messageId: sent.id };
    queue.lastCardAt = Date.now();
    if (previous && previous.messageId !== sent.id) {
      // one live card at a time: the older message keeps its picture but loses
      // its buttons so nobody presses a control that belongs to a past track
      await this.retireCard(previous).catch(() => undefined);
    }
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

  /** Takes the buttons off an old card without touching the picture. */
  private async retireCard(card: { channelId: string; messageId: string }): Promise<void> {
    const channel = await this.client.channels.fetch(card.channelId);
    if (!channel || !channel.isTextBased()) return;
    const message = await channel.messages.fetch(card.messageId);
    await message.edit({ components: [] });
  }

  /** Edits the live card into its finished state and drops the buttons. */
  private async closeCard(guildId: string, lang: Lang): Promise<void> {
    const queue = this.queues.get(guildId);
    if (!queue?.card) return;
    const card = queue.card;
    queue.card = null;
    try {
      const channel = await this.client.channels.fetch(card.channelId);
      if (!channel || !channel.isTextBased()) return;
      const message = await channel.messages.fetch(card.messageId);
      await message.edit({ content: st(lang, 'music.card-ended'), components: [], attachments: [] });
    } catch {
      /* the card is gone; nothing to close */
    }
  }

  async handleButton(interaction: ButtonInteraction): Promise<void> {
    const guildId = interaction.guildId;
    if (!guildId) return;
    const action = interaction.customId.split(':')[2] ?? '';
    const queue = this.queues.get(guildId);
    // with no live queue the guild setting is out of reach, so answer in the
    // language the person's own client is set to
    const clientLang: Lang = (interaction.locale ?? '').toLowerCase().startsWith('ar') ? 'ar' : 'en';
    const lang: Lang = queue?.lang ?? clientLang;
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
      // the player lives in memory, so a restart leaves old cards behind: say so
      // plainly and take the dead buttons off the message
      await interaction.reply({ content: st(lang, 'music.nothing'), flags: MessageFlags.Ephemeral }).catch(() => undefined);
      await interaction.message
        .edit({ content: st(lang, 'music.card-stale'), components: [] })
        .catch(() => undefined);
      return;
    }
    if (queue.card && interaction.message.id !== queue.card.messageId) {
      await interaction
        .reply({ content: st(lang, 'music.card-old'), flags: MessageFlags.Ephemeral })
        .catch(() => undefined);
      await this.retireCard({ channelId: interaction.channelId, messageId: interaction.message.id }).catch(() => undefined);
      await this.refreshCard(guildId, true).catch(() => undefined);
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
      // a single edit, no attachments left behind, no buttons to press again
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
