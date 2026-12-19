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
    ],
    partials: [Partials.GuildMember, Partials.Message, Partials.Channel, Partials.User],
    allowedMentions: { parse: [], repliedUser: false },
  });
}

function wire(input: { client: Client; store: Store; engine: ProtectionEngine; executor: Executor }): void {
  const { client, store, engine, executor } = input;

  client.once(Events.ClientReady, async (ready) => {
    log.info(`online as ${ready.user.tag} in ${client.guilds.cache.size} guild(s)`);
    ready.user.setPresence({
      activities: [{ name: 'your server perimeter', type: ActivityType.Watching }],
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

  client.on(Events.MessageCreate, async (message: Message) => {
    if (!message.inGuild() || message.author.bot || !client.user) return;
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
  });

  client.on(Events.InteractionCreate, async (interaction: Interaction) => {
    if (!interaction.isChatInputCommand() && !interaction.isButton()) return;
    try {
      const ctx = { client, store, engine, executor };
      if (interaction.isButton()) await handleComponent(interaction, ctx);
      else await handleCommand(interaction, ctx);
    } catch (err) {
      const message = (err as Error).message;
      log.error('interaction failed', {
        command: interaction.isButton() ? interaction.customId : interaction.commandName,
        error: message,
      });
      const payload = { content: `Onyx Core could not run that: ${message}`, ephemeral: true } as const;
      if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => null);
      else await interaction.reply(payload).catch(() => null);
    }
  });

  client.on(Events.Error, (err) => log.error('gateway error', { error: err.message }));
  client.on(Events.Warn, (message) => log.warn(String(message)));

  process.on('unhandledRejection', (reason) => log.error('unhandled rejection', { error: (reason as Error)?.message }));
}

export function bootBot({ store }: { store: Store }): BotHandle {
  const client = createClient();
  const engine = new ProtectionEngine({ store });
  const executor = new Executor({ client, store, engine });
  wire({ client, store, engine, executor });

  if (!config.token) {
    log.warn('DISCORD_TOKEN is not set — the bot stays offline and the dashboard runs read-only');
    return { client, engine, executor, online: false };
  }
  client.login(config.token).catch((err: Error) => log.error('login failed', { error: err.message }));
  return { client, engine, executor, online: true };
}
