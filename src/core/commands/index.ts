import {
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Client,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';
import config from '../../config';
import type { ModuleKey } from '../../types';
import type { Store } from '../../db/store';
import type { ProtectionEngine } from '../protection/engine';
import type { Executor } from '../executor';
import { caseEmbed, panelButtons, panelEmbed } from '../ui/embeds';
import { MODULE_META, moduleList, postureLabel, protectionScore } from '../insights';
import { deployNativeRules } from '../protection/native-automod';

export interface CommandContext {
  client: Client;
  store: Store;
  engine: ProtectionEngine;
  executor: Executor;
}

const MODULE_CHOICES = (Object.keys(MODULE_META) as ModuleKey[]).map((key) => ({
  name: MODULE_META[key].label,
  value: key,
}));

export function buildCommands(): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  return [
    new SlashCommandBuilder()
      .setName('onyx')
      .setDescription('Onyx Core protection controls')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand((sub) => sub.setName('panel').setDescription('Post the protection panel'))
      .addSubcommand((sub) =>
        sub
          .setName('setup')
          .setDescription('Finish setup: log channel and module defaults')
          .addChannelOption((opt) =>
            opt.setName('log_channel').setDescription('Where incidents are posted').addChannelTypes(ChannelType.GuildText),
          ),
      )
      .addSubcommand((sub) =>
        sub
          .setName('module')
          .setDescription('Arm or disarm a protection module')
          .addStringOption((opt) => opt.setName('name').setDescription('Module').setRequired(true).addChoices(...MODULE_CHOICES))
          .addBooleanOption((opt) => opt.setName('enabled').setDescription('Arm or disarm').setRequired(true)),
      )
      .addSubcommandGroup((group) =>
        group
          .setName('whitelist')
          .setDescription('Accounts exempt from punishment')
          .addSubcommand((sub) =>
            sub
              .setName('add')
              .setDescription('Whitelist a user')
              .addUserOption((opt) => opt.setName('user').setDescription('Member').setRequired(true))
              .addStringOption((opt) => opt.setName('note').setDescription('Why they are trusted')),
          )
          .addSubcommand((sub) =>
            sub
              .setName('remove')
              .setDescription('Remove a user from the whitelist')
              .addUserOption((opt) => opt.setName('user').setDescription('Member').setRequired(true)),
          )
          .addSubcommand((sub) => sub.setName('list').setDescription('Show the whitelist')),
      )
      .addSubcommand((sub) =>
        sub
          .setName('lockdown')
          .setDescription('Engage or lift raid lockdown')
          .addBooleanOption((opt) => opt.setName('on').setDescription('true to lock down, false to lift').setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('case')
          .setDescription('Open a case by id')
          .addStringOption((opt) => opt.setName('id').setDescription('Case id, e.g. C-1042').setRequired(true)),
      )
      .addSubcommand((sub) => sub.setName('cases').setDescription('The last 10 cases'))
      .addSubcommand((sub) =>
        sub.setName('automod').setDescription("Push this server's AutoMod settings to Discord as native rules"),
      )
      .addSubcommand((sub) => sub.setName('status').setDescription('Protection posture for this server')),
  ].map((command) => command.toJSON());
}

export async function registerCommands(client: Client): Promise<void> {
  if (!client.application) throw new Error('application unavailable');
  await client.application.commands.set(buildCommands());
}

export async function handleCommand(interaction: ChatInputCommandInteraction, ctx: CommandContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) {
    await interaction.reply({ content: 'Onyx Core only works inside a server.', flags: MessageFlags.Ephemeral });
    return;
  }
  const cfg = ctx.store.ensureGuild(guild.id, {
    name: guild.name,
    icon: guild.iconURL({ size: 128 }),
    ownerId: guild.ownerId,
    memberCount: guild.memberCount,
  });

  const sub = interaction.options.getSubcommand(true);
  const group = interaction.options.getSubcommandGroup(false);
  const key = group ? `${group}:${sub}` : sub;

  switch (key) {
    case 'panel': {
      const stats = ctx.store.stats(guild.id);
      stats.score = protectionScore(cfg, stats);
      const embed = panelEmbed({ guild, stats, modules: moduleList(cfg) });
      await interaction.reply({ embeds: [embed], components: [panelButtons()] });
      return;
    }
    case 'setup': {
      const channel = interaction.options.getChannel('log_channel');
      if (channel) ctx.store.upsertGuild(guild.id, { logChannelId: channel.id });
      const stats = ctx.store.stats(guild.id);
      stats.score = protectionScore(cfg, stats);
      const embed = new EmbedBuilder()
        .setColor(config.brand.color)
        .setAuthor({ name: 'Onyx Core  ·  setup' })
        .setTitle('Protection is armed')
        .setDescription(
          [
            `Log channel: ${channel ? `<#${channel.id}>` : cfg.logChannelId ? `<#${cfg.logChannelId}>` : '**not set** — run `/onyx setup log_channel:#mod-log`'}`,
            `Whitelist: **${cfg.whitelist.length}** account(s). The server owner is always exempt.`,
            `Protection score: **${stats.score}/100** (${postureLabel(stats.score)})`,
            '',
            'Next: `/onyx whitelist add` for your trusted staff, then check `/onyx panel`.',
          ].join('\n'),
        )
        .setFooter({ text: config.brand.copyright });
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }
    case 'module': {
      const name = interaction.options.getString('name', true) as ModuleKey;
      const enabled = interaction.options.getBoolean('enabled', true);
      ctx.store.upsertGuild(guild.id, { modules: { [name]: { enabled } } });
      await interaction.reply({
        content: `${MODULE_META[name].label} is now **${enabled ? 'armed' : 'off'}**.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    case 'whitelist:add': {
      const user = interaction.options.getUser('user', true);
      const note = interaction.options.getString('note') ?? '';
      const result = ctx.store.addWhitelist(guild.id, {
        userId: user.id,
        tag: user.tag,
        addedBy: interaction.user.tag,
        note,
      });
      await interaction.reply({
        content: result.ok
          ? `${user.tag} is whitelisted. Their destructive actions are logged, never punished.`
          : `${user.tag} is already on the whitelist.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    case 'whitelist:remove': {
      const user = interaction.options.getUser('user', true);
      const result = ctx.store.removeWhitelist(guild.id, user.id);
      await interaction.reply({
        content: result.ok ? `${user.tag} removed from the whitelist.` : `${user.tag} was not on the whitelist.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    case 'whitelist:list': {
      const fresh = ctx.store.getGuild(guild.id) ?? cfg;
      const lines = fresh.whitelist.length
        ? fresh.whitelist.map((entry) => `• \`${entry.userId}\` ${entry.tag ?? ''}${entry.note ? ` — ${entry.note}` : ''}`)
        : ['No whitelisted accounts yet. The server owner is always exempt.'];
      const embed = new EmbedBuilder()
        .setColor(config.brand.color)
        .setAuthor({ name: 'Onyx Core  ·  whitelist' })
        .setDescription(lines.join('\n').slice(0, 4000))
        .setFooter({ text: config.brand.copyright });
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }
    case 'lockdown': {
      const on = interaction.options.getBoolean('on', true);
      await ctx.executor.lockdown(guild, on);
      ctx.store.addCase({
        guildId: guild.id,
        module: 'antiraid',
        severity: on ? 'critical' : 'low',
        title: on ? 'Lockdown engaged manually' : 'Lockdown lifted',
        detail: `Requested by ${interaction.user.tag}.`,
        actorId: interaction.user.id,
        actorTag: interaction.user.tag,
        action: on ? 'lockdown' : 'alert',
        status: 'resolved',
        evidence: [{ label: 'Operator', value: interaction.user.tag }],
      });
      await interaction.reply({
        content: on
          ? 'Lockdown engaged: verification level raised and invites cleared. `/onyx lockdown on:false` lifts it.'
          : 'Lockdown lifted. Verification level restored.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    case 'case': {
      const id = interaction.options.getString('id', true).toUpperCase();
      const record = ctx.store.getCase(id);
      if (!record || record.guildId !== guild.id) {
        await interaction.reply({ content: `No case ${id} in this server.`, flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.reply({ embeds: [caseEmbed(record, { guildName: guild.name })] });
      return;
    }
    case 'cases': {
      const { rows } = ctx.store.listCases({ guildId: guild.id, limit: 10 });
      const embed = new EmbedBuilder()
        .setColor(config.brand.color)
        .setAuthor({ name: 'Onyx Core  ·  recent cases' })
        .setDescription(
          rows.length
            ? rows
                .map(
                  (record) =>
                    `\`${record.id}\` **${record.title}** · ${record.module} · ${record.action} · <t:${Math.floor(new Date(record.createdAt).getTime() / 1000)}:R>`,
                )
                .join('\n')
                .slice(0, 4000)
            : 'No cases recorded yet.',
        )
        .setFooter({ text: config.brand.copyright });
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }
    case 'automod': {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        const result = await deployNativeRules(guild, cfg);
        await interaction.editReply({
          content: [
            `Native AutoMod synced: **${result.total}** rule(s) desired.`,
            `Created: ${result.created.length ? result.created.join(', ') : 'none'}`,
            `Updated: ${result.updated.length ? result.updated.join(', ') : 'none'}`,
            `Removed: ${result.removed.length ? result.removed.join(', ') : 'none'}`,
            '',
            'Onyx Core keeps its own engine for audit-log destruction; Discord handles content filtering at scale.',
          ].join('\n'),
        });
      } catch (err) {
        await interaction.editReply({ content: `Could not sync AutoMod rules: ${(err as Error).message}` });
      }
      return;
    }
    case 'status': {
      const stats = ctx.store.stats(guild.id);
      const score = protectionScore(cfg, stats);
      const modules = moduleList(cfg);
      const embed = new EmbedBuilder()
        .setColor(config.brand.color)
        .setAuthor({ name: 'Onyx Core  ·  posture' })
        .setTitle(`${guild.name} — ${postureLabel(score)}`)
        .setDescription(
          [
            `Score **${score}/100** · **${modules.filter((module) => module.enabled).length}/${modules.length}** modules armed`,
            `24h: **${stats.total}** cases, **${stats.blocked}** blocked, **${stats.open}** open`,
            `Raid mode: **${cfg.raidMode.active ? 'ACTIVE' : 'inactive'}** · Whitelist **${cfg.whitelist.length}**`,
          ].join('\n'),
        )
        .addFields(modules.map((module) => ({ name: module.label, value: module.enabled ? '`ARMED`' : '`OFF`', inline: true })))
        .setFooter({ text: config.brand.copyright });
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }
    default:
      await interaction.reply({ content: 'Unknown subcommand.', flags: MessageFlags.Ephemeral });
  }
}

export async function handleComponent(interaction: ButtonInteraction, ctx: CommandContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const cfg = ctx.store.getGuild(guild.id);
  if (!cfg) {
    await interaction.reply({ content: 'Run `/onyx setup` first.', flags: MessageFlags.Ephemeral });
    return;
  }
  const stats = ctx.store.stats(guild.id);
  const score = protectionScore(cfg, stats);

  if (interaction.customId === 'onyx:dashboard') {
    await interaction.reply({ content: `Dashboard: ${config.baseUrl}/app/${guild.id}`, flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.customId === 'onyx:modules') {
    const embed = new EmbedBuilder()
      .setColor(config.brand.color)
      .setAuthor({ name: 'Onyx Core  ·  modules' })
      .setDescription(
        moduleList(cfg)
          .map((module) => `**${module.label}** · ${module.enabled ? '`ARMED`' : '`OFF`'} — ${module.blurb}`)
          .join('\n'),
      )
      .setFooter({ text: `Score ${score}/100 · ${config.brand.copyright}` });
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.customId === 'onyx:cases') {
    const { rows } = ctx.store.listCases({ guildId: guild.id, limit: 8 });
    const embed = new EmbedBuilder()
      .setColor(config.brand.color)
      .setAuthor({ name: 'Onyx Core  ·  cases' })
      .setDescription(
        rows.length ? rows.map((record) => `\`${record.id}\` ${record.title} · ${record.action}`).join('\n') : 'No cases yet.',
      )
      .setFooter({ text: config.brand.copyright });
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.customId === 'onyx:whitelist') {
    const embed = new EmbedBuilder()
      .setColor(config.brand.color)
      .setAuthor({ name: 'Onyx Core  ·  whitelist' })
      .setDescription(
        cfg.whitelist.length
          ? cfg.whitelist.map((entry) => `• \`${entry.userId}\` ${entry.tag ?? ''}`).join('\n')
          : 'No whitelisted accounts. The server owner is always exempt.',
      )
      .setFooter({ text: config.brand.copyright });
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.reply({ content: 'That control is not wired up.', flags: MessageFlags.Ephemeral });
}
