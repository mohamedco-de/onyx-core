import {
  ActivityType,
  AuditLogEvent,
  Client,
  Events,
  GatewayIntentBits,
  Partials,
  type GuildAuditLogsEntry,
  type GuildMember,
  type Interaction,
  type Message,
} from 'discord.js';
import config from '../config';
import { scoped } from '../logger';
import type { Store } from '../db/store';
import type { EngineEventType } from '../types';
import { ProtectionEngine } from './protection/engine';
import { Executor } from './executor';
import { clearGlobalCommands, handleCommand, handleComponent, syncAllGuildCommands, syncGuildCommands } from './commands';
import type { SystemsStore } from '../db/systems';
import { handleDmMessage as onDmMessage } from '../systems/activation';
import { noteCounterEvent, startCounters } from '../systems/counters';
import { findChannel, findRole, restoreChannel, restoreRole, snapshots, startSnapshots } from '../systems/snapshot';
import type { SystemsContext } from '../systems/context';
import { handleSystemCommand, handleSystemComponent, handleSystemModal, SYSTEM_COMMANDS } from '../systems/commands';
import { MusicService } from '../systems/music';
import { onMemberJoin } from '../systems/activation';
import { onMessage as onEconomyMessage, onVoiceTick } from '../systems/economy';
import { onVoiceState } from '../systems/voice';
import { startGiveawayLoop, finishGiveaway } from '../systems/giveaways';
import { onAfkMessage } from '../systems/afk';
import { onAutoLine } from '../systems/autoline';
import { onProfileRoomMessage, trackVoiceTime } from '../systems/profile-room';
import { onShortcutMessage } from '../systems/shortcuts';
import { flushPresence, trackPresence } from '../systems/badge-stats';
import { handlePrefixCommand } from '../systems/prefix';
import { sendWelcome } from '../systems/welcome';

const log = scoped('bot');

const AUDIT_MAP: Partial<Record<AuditLogEvent, EngineEventType>> = {
  [AuditLogEvent.ChannelCreate]: 'channelCreate',
  [AuditLogEvent.ChannelDelete]: 'channelDelete',
  [AuditLogEvent.RoleCreate]: 'roleCreate',
  [AuditLogEvent.RoleDelete]: 'roleDelete',
  [AuditLogEvent.MemberBanAdd]: 'ban',
  [AuditLogEvent.MemberKick]: 'kick',
  [AuditLogEvent.WebhookCreate]: 'webhookCreate',
  [AuditLogEvent.EmojiDelete]: 'emojiDelete',
  [AuditLogEvent.MessageDelete]: 'messageDelete',
};

export interface BotHandle {
  client: Client;
  engine: ProtectionEngine;
  executor: Executor;
  systems: SystemsStore;
  music: MusicService;
  online: boolean;
}

export function createClient(): Client {
  return new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildModeration,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildExpressions,
      GatewayIntentBits.GuildPresences,
      // without this the gateway never sends voice states, so every member's
      // voice.channel is null and the music commands think nobody is connected
      GatewayIntentBits.GuildVoiceStates,
      // the verification code is read from a direct message, so the bot has to
      // receive DMs at all
      GatewayIntentBits.DirectMessages,
    ],
    partials: [Partials.GuildMember, Partials.Message, Partials.Channel, Partials.User],
    allowedMentions: { parse: [], repliedUser: false },
  });
}

function wire(input: {
  client: Client;
  store: Store;
  systems: SystemsStore;
  engine: ProtectionEngine;
  executor: Executor;
  music: MusicService;
}): void {
  const { client, store, systems, engine, executor, music } = input;
  const sctx: SystemsContext = { client, store, systems, executor };

  client.once(Events.ClientReady, async (ready) => {
    log.info(`online as ${ready.user.tag} in ${client.guilds.cache.size} guild(s)`);
    log.info(`intents in use: ${client.options.intents.toArray().map((i) => GatewayIntentBits[i]).join(', ')}`);
    // voice states only arrive when the intent is granted, and every music
    // command depends on them: log the transitions so a missing one is visible
    client.on(Events.VoiceStateUpdate, (before, after) => {
      const channel = after.channelId ?? before.channelId ?? 'none';
      log.info(`voice state: ${after.member?.user.tag ?? after.id} -> ${channel}`);
    });
    // application emojis are not cached until asked for, and the dashboard
    // pickers list them: fetch once at boot so the cache is warm
    startCounters(client, systems);
    startSnapshots(client, store);
    const { startBackups } = await import('../systems/backup.js');
    startBackups(client, systems);
    const { startWatchdog } = await import('../systems/watchdog.js');
    startWatchdog(client, store, systems);
    void client.application?.emojis
      .fetch()
      .then((emojis) => log.info(`app emojis: ${emojis.size}`))
      .catch((error: Error) => log.warn('app emoji fetch failed', { error: error.message }));
    ready.user.setPresence({
      activities: [{ name: 'over every system', type: ActivityType.Watching }],
      status: 'online',
    });
    for (const guild of client.guilds.cache.values()) {
      store.ensureGuild(guild.id, {
        name: guild.name,
        icon: guild.iconURL({ size: 128 }),
        ownerId: guild.ownerId,
        memberCount: guild.memberCount,
      });
    }
    await clearGlobalCommands(client).catch((err: Error) => log.error('global command clear failed', { error: err.message }));
    // each guild gets its own command surface in its own language
    const langs = new Map(store.listGuilds().map((g) => [g.id, g.locale] as [string, 'en' | 'ar']));
    await syncAllGuildCommands(client, langs).catch((err: Error) => log.error('guild command sync failed', { error: err.message }));
    void music.start().catch((err: Error) => log.error('music start failed', { error: err.message }));
    startGiveawayLoop(sctx, (row) => {
      const lang = store.getGuild(row.guildId)?.locale ?? 'en';
      void finishGiveaway(row.guildId, row.id, sctx, lang, client as never);
    });
    // voice activity pays per minute while a member is not alone in a channel
    const tick = setInterval(() => {
      for (const guild of client.guilds.cache.values()) {
        for (const state of guild.voiceStates.cache.values()) {
          if (!state.channelId || !state.member || state.member.user.bot) continue;
          if ((state.channel?.members.size ?? 0) < 2) continue;
          onVoiceTick(state.member.id, guild.id, state.member.user.tag, sctx);
        }
      }
    }, 60000);
    tick.unref?.();
  });

  client.on(Events.GuildCreate, (guild) => {
    const cfg = store.ensureGuild(guild.id, {
      name: guild.name,
      icon: guild.iconURL({ size: 128 }),
      ownerId: guild.ownerId,
      memberCount: guild.memberCount,
    });
    // a new guild gets its surface immediately, in the language it was set up with
    void syncGuildCommands(client, guild.id, cfg.locale).catch((err: Error) =>
      log.error('guild command sync failed', { guild: guild.id, error: err.message }),
    );
    store.addEvent({ guildId: guild.id, level: 'info', module: 'system', message: `Onyx Core deployed to ${guild.name}` });
    log.info(`joined ${guild.name} (${guild.id})`);
  });

  client.on(Events.GuildDelete, (guild) => {
    const cfg = store.getGuild(guild.id);
    if (cfg) store.upsertGuild(guild.id, { enabled: false });
  });

  client.on(Events.GuildMemberAdd, async (member: GuildMember) => {
    if (!client.user) return;
    noteCounterEvent(client, systems, member.guild.id);
    if (!member.user.bot) {
      await onMemberJoin(member, sctx).catch(() => undefined);
      await sendWelcome(member, sctx).catch(() => undefined);
    }
    if (member.user.bot) {
      const decisions = engine.evaluate({
        guildId: member.guild.id,
        type: 'memberJoin',
        actorId: member.id,
        actorTag: member.user.tag,
        selfId: client.user.id,
        meta: { isBot: true, botTag: member.user.tag, adderId: null, accountAgeDays: 0 },
      });
      for (const decision of decisions) {
        decision.meta = { ...decision.meta, actorId: member.id, targetId: member.id, targetTag: member.user.tag };
        await executor.handle(decision, { guild: member.guild, member, actorId: member.id, actorTag: member.user.tag });
      }
      return;
    }

    const accountAgeDays = Math.floor((Date.now() - member.user.createdTimestamp) / 86400000);
    const decisions = engine.evaluate({
      guildId: member.guild.id,
      type: 'memberJoin',
      actorId: member.id,
      actorTag: member.user.tag,
      selfId: client.user.id,
      meta: { accountAgeDays },
    });
    for (const decision of decisions) {
      await executor.handle(decision, { guild: member.guild, member, actorId: member.id, actorTag: member.user.tag });
    }
  });

  client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
    await onVoiceState(oldState, newState, sctx).catch((err: Error) => log.error('voice state failed', { error: err.message }));
    try {
      trackVoiceTime(oldState as never, newState as never, sctx);
    } catch {
      /* voice hours are best effort */
    }
  });

  client.on(Events.PresenceUpdate, (_old, next) => {
    try {
      if (!next.guild || !next.member) return;
      noteCounterEvent(client, systems, next.guild.id);
      trackPresence(sctx, next.guild.id, next.userId, next.activities ?? []);
    } catch (err) {
      log.warn('presence tracking failed', { error: (err as Error).message });
    }
  });

  // fold running sessions in, so a long stream still counts without an update
  const presenceTimer = setInterval(() => {
    try {
      flushPresence(sctx);
    } catch {
      /* best effort */
    }
  }, 60_000);
  presenceTimer.unref?.();

  client.on(Events.MessageCreate, async (message: Message) => {
    if (message.author.bot || !client.user) return;
    if (!message.inGuild()) {
      // direct messages carry the 4-digit verification code back to the bot
      await onDmMessage(message, sctx).catch(() => undefined);
      return;
    }
    await onEconomyMessage(message, sctx).catch(() => undefined);
    await onAfkMessage(message, sctx).catch(() => undefined);
    await onAutoLine(message, sctx).catch(() => undefined);
    if (await onProfileRoomMessage(message, sctx).catch(() => false)) return;
    if (await onShortcutMessage(message, sctx, music).catch(() => false)) return;
    if (await handlePrefixCommand(message, { systems: sctx, core: { client, store, engine, executor }, music }).catch(() => false)) return;
    const decisions = engine.evaluate({
      guildId: message.guild.id,
      type: 'message',
      actorId: message.author.id,
      actorTag: message.author.tag,
      selfId: client.user.id,
      meta: {
        content: message.content,
        mentions: message.mentions.users.size + message.mentions.roles.size,
        channelId: message.channelId,
      },
    });
    for (const decision of decisions) {
      decision.meta = {
        ...decision.meta,
        actorId: message.author.id,
        targetId: message.author.id,
        targetTag: message.author.tag,
      };
      await executor.handle(decision, {
        guild: message.guild,
        member: message.member,
        message,
        actorId: message.author.id,
        actorTag: message.author.tag,
      });
    }
  });

  client.on(Events.GuildAuditLogEntryCreate, async (entry: GuildAuditLogsEntry, guild) => {
    const type = AUDIT_MAP[entry.action];
    if (!type) return;
    if (!entry.executorId || !client.user) return;
    if (entry.executorId === client.user.id) return;
    if (entry.executorId === guild.ownerId) {
      store.addEvent({
        guildId: guild.id,
        level: 'info',
        module: 'audit',
        message: `Owner action: ${type}`,
        meta: { executor: entry.executorId },
      });
      return;
    }

    let executorTag: string;
    try {
      const user = await client.users.fetch(entry.executorId);
      executorTag = user.tag;
    } catch {
      executorTag = entry.executorId;
    }

    const extra = entry.extra as { channel?: { name?: string; id?: string }; channelId?: string; count?: number } | undefined;
    const target = entry.target as { name?: string } | null;

    const decisions = engine.evaluate({
      guildId: guild.id,
      type,
      actorId: entry.executorId,
      actorTag: executorTag,
      targetId: entry.targetId,
      selfId: client.user.id,
      meta: {
        webhookId: entry.targetId ?? undefined,
        name: target?.name,
        channelName: extra?.channel?.name,
        channelId: extra?.channelId ?? extra?.channel?.id,
        count: extra?.count,
      },
    });

    for (const decision of decisions) {
      decision.meta = { ...decision.meta, actorId: entry.executorId, targetId: entry.targetId };
      await executor.handle(decision, { guild, entry, actorId: entry.executorId, actorTag: executorTag });
    }

    // automatic restore: whatever the actor just deleted comes back from the
    // newest snapshot, before the channel or role is missed
    if (type === 'channelDelete' || type === 'roleDelete') {
      const cfg = store.getGuild(guild.id);
      const antiNuke = cfg?.modules?.antinuke;
      if (antiNuke?.enabled && !antiNuke.options?.dryRun && antiNuke.options?.restore !== false) {
        const snap = snapshots.latest(guild.id);
        if (type === 'channelDelete') {
          const gone = findChannel(snap, entry.targetId);
          if (gone && !guild.channels.cache.get(gone.id)) {
            const newId = await restoreChannel(guild, gone);
            store.addEvent({
              guildId: guild.id,
              level: 'warn',
              module: 'restore',
              message: newId
                ? `Restored deleted channel #${gone.name}`
                : `Could not restore deleted channel #${gone.name}`,
              meta: { actor: entry.executorId, channel: gone.id, restored: newId ?? undefined },
            });
            if (newId) {
              store.addCase({
                guildId: guild.id,
                module: 'antinuke',
                severity: 'high',
                title: `Restored channel #${gone.name}`,
                titleKey: 'bot.case.restore-channel',
                titleVars: [gone.name],
                detail: `Deleted by ${executorTag}; the channel was rebuilt from the ${new Date(snap?.at ?? Date.now()).toISOString()} snapshot.`,
                actorId: entry.executorId,
                actorTag: executorTag,
              });
            }
          }
        } else {
          const gone = findRole(snap, entry.targetId);
          if (gone && !guild.roles.cache.get(gone.id)) {
            const newId = await restoreRole(guild, gone);
            store.addEvent({
              guildId: guild.id,
              level: 'warn',
              module: 'restore',
              message: newId ? `Restored deleted role ${gone.name}` : `Could not restore deleted role ${gone.name}`,
              meta: { actor: entry.executorId, role: gone.id, restored: newId ?? undefined },
            });
            if (newId) {
              store.addCase({
                guildId: guild.id,
                module: 'antinuke',
                severity: 'high',
                title: `Restored role ${gone.name}`,
                titleKey: 'bot.case.restore-role',
                titleVars: [gone.name],
                detail: `Deleted by ${executorTag}; the role was rebuilt from the snapshot.`,
                actorId: entry.executorId,
                actorTag: executorTag,
              });
            }
          }
        }
      }
    }
  });

  client.on(Events.InteractionCreate, async (interaction: Interaction) => {
    if (
      !interaction.isChatInputCommand() &&
      !interaction.isButton() &&
      !interaction.isStringSelectMenu() &&
      !interaction.isUserSelectMenu() &&
      !interaction.isModalSubmit()
    )
      return;
    try {
      const ctx = { client, store, engine, executor };
      if (interaction.isModalSubmit()) {
        await handleSystemModal(interaction, sctx);
        return;
      }
      if (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isUserSelectMenu()) {
        if (await handleSystemComponent(interaction, sctx, music)) return;
        if (interaction.isButton()) await handleComponent(interaction, ctx);
        return;
      }
      if (interaction.isChatInputCommand()) {
        if (SYSTEM_COMMANDS.has(interaction.commandName)) {
          await handleSystemCommand(interaction, sctx, music);
          return;
        }
        await handleCommand(interaction, ctx);
      }
    } catch (err) {
      const message = (err as Error).message;
      const what = interaction.isChatInputCommand()
        ? interaction.commandName
        : interaction.customId;
      log.error('interaction failed', { command: what, error: message });
      const payload = { content: `Onyx Core could not run that: ${message}`, ephemeral: true } as const;
      if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => null);
      else await interaction.reply(payload).catch(() => null);
    }
  });

  client.on(Events.Error, (err) => log.error('gateway error', { error: err.message }));
  client.on(Events.Warn, (message) => log.warn(String(message)));

  process.on('unhandledRejection', (reason) => log.error('unhandled rejection', { error: (reason as Error)?.message }));
}

export function bootBot({ store, systems }: { store: Store; systems: SystemsStore }): BotHandle {
  const client = createClient();
  const engine = new ProtectionEngine({ store });
  const executor = new Executor({ client, store, engine });
  const music = new MusicService(client);
  wire({ client, store, systems, engine, executor, music });

  if (!config.token) {
    log.warn('DISCORD_TOKEN is not set — the bot stays offline and the dashboard runs read-only');
    return { client, engine, executor, systems, music, online: false };
  }
  client.login(config.token).catch((err: Error) => log.error('login failed', { error: err.message }));
  return { client, engine, executor, systems, music, online: true };
}
