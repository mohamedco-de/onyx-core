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
import { translator, type Lang } from '../../i18n';
import type { ModuleKey } from '../../types';
import type { Store } from '../../db/store';
import type { ProtectionEngine } from '../protection/engine';
import type { Executor } from '../executor';
import { caseEmbed, panelButtons, panelEmbed } from '../ui/embeds';
import { MODULE_KEYS, moduleList, moduleLabel, postureKey, protectionScore } from '../insights';
import { deployNativeRules } from '../protection/native-automod';

export interface CommandContext {
  client: Client;
  store: Store;
  engine: ProtectionEngine;
  executor: Executor;
}

const tEn = translator('en');
const tAr = translator('ar');

/** Discord shows these in the reader's own client language. */
// Discord rejects locale keys outside its own enum, so the command surface stays
// English and every reply and embed is translated at runtime instead.
// Discord's Locale enum has no Arabic entry (v10 Locale: id, en-US, en-GB, bg, zh-CN,
// zh-TW, hr, cs, da, nl, fi, fr, de, el, hi, hu, it, ja, ko, lt, no, pl, pt-BR, ro, ru,
// es-ES, es-419, sv-SE, th, tr, uk, vi), so localisations cannot carry Arabic and the
// API rejects them. The command surface stays English; every reply, embed and case is
// translated at runtime from the guild's language instead.
const describe = <T>(builder: T, key: string): T => {
  (builder as unknown as { setDescription(value: string): unknown }).setDescription(tEn(key));
  return builder;
};

const MODULE_CHOICES = MODULE_KEYS.map((key) => ({
  name: tEn(`bot.module.${key}.label`),
  value: key,
})) as unknown as Array<{ name: string; value: string }>;

export function buildCommands(): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  return [
    describe(
      new SlashCommandBuilder()
        .setName('onyx')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) => describe(sub.setName('panel'), 'bot.cmd.panel'))
        .addSubcommand((sub) =>
          describe(
            sub
              .setName('setup')
              .addChannelOption((opt) =>
                describe(opt.setName('log_channel').addChannelTypes(ChannelType.GuildText), 'bot.cmd.log-channel'),
              ),
            'bot.cmd.setup',
          ),
        )
        .addSubcommand((sub) =>
          describe(
            sub
              .setName('module')
              .addStringOption((opt) =>
                describe(opt.setName('name').setRequired(true).addChoices(...MODULE_CHOICES), 'bot.cmd.module-name'),
              )
              .addBooleanOption((opt) => describe(opt.setName('enabled').setRequired(true), 'bot.cmd.module-enabled')),
            'bot.cmd.module',
          ),
        )
        .addSubcommandGroup((group) =>
          describe(
            group
              .setName('whitelist')
              .addSubcommand((sub) =>
                describe(
                  sub
                    .setName('add')
                    .addUserOption((opt) => describe(opt.setName('user').setRequired(true), 'bot.cmd.member'))
                    .addStringOption((opt) => describe(opt.setName('note'), 'bot.cmd.note')),
                  'bot.cmd.whitelist-add',
                ),
              )
              .addSubcommand((sub) =>
                describe(
                  sub
                    .setName('remove')
                    .addUserOption((opt) => describe(opt.setName('user').setRequired(true), 'bot.cmd.member')),
                  'bot.cmd.whitelist-remove',
                ),
              )
              .addSubcommand((sub) => describe(sub.setName('list'), 'bot.cmd.whitelist-list')),
            'bot.cmd.whitelist',
          ),
        )
        .addSubcommand((sub) =>
          describe(
            sub
              .setName('lockdown')
              .addBooleanOption((opt) => describe(opt.setName('on').setRequired(true), 'bot.cmd.lockdown-on')),
            'bot.cmd.lockdown',
          ),
        )
        .addSubcommand((sub) =>
          describe(
            sub
              .setName('case')
              .addStringOption((opt) => describe(opt.setName('id').setRequired(true), 'bot.cmd.case-id')),
            'bot.cmd.case',
          ),
        )
        .addSubcommand((sub) => describe(sub.setName('cases'), 'bot.cmd.cases'))
        .addSubcommand((sub) =>
          describe(
            sub
              .setName('setlang')
              .addStringOption((opt) =>
                describe(
                  opt
                    .setName('language')
                    .setRequired(true)
                    .addChoices({ name: 'العربية', value: 'ar' }, { name: 'English', value: 'en' }),
                  'bot.cmd.language',
                ),
              ),
            'bot.cmd.setlang',
          ),
        )
        .addSubcommand((sub) => describe(sub.setName('automod'), 'bot.cmd.automod'))
        .addSubcommand((sub) => describe(sub.setName('status'), 'bot.cmd.status')),
      'bot.cmd.onyx',
    ),
  ].map((command) => command.toJSON());
}

export async function registerCommands(client: Client): Promise<void> {
  if (!client.application) throw new Error('application unavailable');
  await client.application.commands.set(buildCommands());
}

export async function handleCommand(interaction: ChatInputCommandInteraction, ctx: CommandContext): Promise<void> {
  const guild = interaction.guild;
  const lang: Lang = guild ? (ctx.store.getGuild(guild.id)?.locale ?? 'en') : 'en';
  const t = translator(lang);
  if (!guild) {
    await interaction.reply({ content: t('bot.reply.guild-only'), flags: MessageFlags.Ephemeral });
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
      const embed = panelEmbed({ guild, stats, modules: moduleList(cfg, lang), lang });
      await interaction.reply({ embeds: [embed], components: [panelButtons(lang)] });
      return;
    }
    case 'setup': {
      const channel = interaction.options.getChannel('log_channel');
      if (channel) ctx.store.upsertGuild(guild.id, { logChannelId: channel.id });
      const stats = ctx.store.stats(guild.id);
      stats.score = protectionScore(cfg, stats);
      const logLine = channel
        ? `<#${channel.id}>`
        : cfg.logChannelId
          ? `<#${cfg.logChannelId}>`
          : t('bot.setup.no-channel');
      const embed = new EmbedBuilder()
        .setColor(config.brand.color)
        .setAuthor({ name: t('bot.author.setup') })
        .setTitle(t('bot.setup.title'))
        .setDescription(
          [
            t('bot.setup.log', [logLine]),
            t('bot.setup.whitelist', [cfg.whitelist.length]),
            t('bot.setup.score', [stats.score, t(`posture.${postureKey(stats.score)}`)]),
            '',
            t('bot.setup.next'),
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
        content: t(enabled ? 'bot.reply.module-armed' : 'bot.reply.module-off', [moduleLabel(name, lang)]),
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
          ? t('bot.reply.whitelist-added', [user.tag])
          : t('bot.reply.whitelist-exists', [user.tag]),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    case 'whitelist:remove': {
      const user = interaction.options.getUser('user', true);
      const result = ctx.store.removeWhitelist(guild.id, user.id);
      await interaction.reply({
        content: result.ok
          ? t('bot.reply.whitelist-removed', [user.tag])
          : t('bot.reply.whitelist-missing', [user.tag]),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    case 'whitelist:list': {
      const fresh = ctx.store.getGuild(guild.id) ?? cfg;
      const lines = fresh.whitelist.length
        ? fresh.whitelist.map((entry) => `• \`${entry.userId}\` ${entry.tag ?? ''}${entry.note ? ` — ${entry.note}` : ''}`)
        : [t('bot.whitelist.empty')];
      const embed = new EmbedBuilder()
        .setColor(config.brand.color)
        .setAuthor({ name: t('bot.author.whitelist') })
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
        title: on ? t('bot.case.lockdown-manual.title') : t('bot.case.lockdown-lifted.title'),
        detail: t('bot.case.lockdown-manual.detail', [interaction.user.tag]),
        titleKey: on ? 'bot.case.lockdown-manual.title' : 'bot.case.lockdown-lifted.title',
        detailKey: 'bot.case.lockdown-manual.detail',
        detailVars: [interaction.user.tag],
        actorId: interaction.user.id,
        actorTag: interaction.user.tag,
        action: on ? 'lockdown' : 'alert',
        status: 'resolved',
        evidence: [{ label: t('bot.field.operator'), value: interaction.user.tag }],
      });
      await interaction.reply({
        content: on ? t('bot.reply.lockdown-on') : t('bot.reply.lockdown-off'),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    case 'case': {
      const id = interaction.options.getString('id', true).toUpperCase();
      const record = ctx.store.getCase(id);
      if (!record || record.guildId !== guild.id) {
        await interaction.reply({ content: t('bot.reply.case-missing', [id]), flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.reply({ embeds: [caseEmbed(record, { guildName: guild.name, lang })] });
      return;
    }
    case 'cases': {
      const { rows } = ctx.store.listCases({ guildId: guild.id, limit: 10 });
      const embed = new EmbedBuilder()
        .setColor(config.brand.color)
        .setAuthor({ name: t('bot.author.cases') })
        .setDescription(
          rows.length
            ? rows
                .map(
                  (record) =>
                    `\`${record.id}\` **${record.titleKey ? t(record.titleKey, record.titleVars) : record.title}** · ${record.module} · ${record.action} · <t:${Math.floor(new Date(record.createdAt).getTime() / 1000)}:R>`,
                )
                .join('\n')
                .slice(0, 4000)
            : t('bot.cases.empty'),
        )
        .setFooter({ text: config.brand.copyright });
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }
    case 'automod': {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        const result = await deployNativeRules(guild, cfg);
        const none = t('bot.automod.none');
        await interaction.editReply({
          content: [
            t('bot.automod.desired', [result.total]),
            t('bot.automod.created', [result.created.length ? result.created.join(', ') : none]),
            t('bot.automod.updated', [result.updated.length ? result.updated.join(', ') : none]),
            t('bot.automod.removed', [result.removed.length ? result.removed.join(', ') : none]),
            '',
            t('bot.automod.note'),
          ].join('\n'),
        });
      } catch (err) {
        await interaction.editReply({ content: t('bot.automod.failed', [(err as Error).message]) });
      }
      return;
    }
    case 'setlang': {
      const language = interaction.options.getString('language', true) === 'en' ? 'en' : 'ar';
      ctx.store.upsertGuild(guild.id, { locale: language } as never);
      const reply = translator(language)('bot.reply.lang-set', [translator(language)(language === 'ar' ? 'lang.ar' : 'lang.en')]);
      await interaction.reply({ content: reply, flags: MessageFlags.Ephemeral });
      return;
    }
    case 'status': {
      const stats = ctx.store.stats(guild.id);
      const score = protectionScore(cfg, stats);
      const modules = moduleList(cfg, lang);
      const embed = new EmbedBuilder()
        .setColor(config.brand.color)
        .setAuthor({ name: t('bot.author.posture') })
        .setTitle(`${guild.name} — ${t(`posture.${postureKey(score)}`)}`)
        .setDescription(
          [
            t('bot.status.line1', [score, modules.filter((module) => module.enabled).length, modules.length]),
            t('bot.status.line2', [stats.total, stats.blocked, stats.open]),
            t('bot.status.line3', [
              t(cfg.raidMode.active ? 'status.active' : 'status.inactive'),
              cfg.whitelist.length,
            ]),
          ].join('\n'),
        )
        .addFields(
          modules.map((module) => ({
            name: module.label,
            value: module.enabled ? `\`${t('status.armed')}\`` : `\`${t('status.off')}\``,
            inline: true,
          })),
        )
        .setFooter({ text: config.brand.copyright });
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }
    default:
      await interaction.reply({ content: t('bot.reply.unknown-subcommand'), flags: MessageFlags.Ephemeral });
  }
}

export async function handleComponent(interaction: ButtonInteraction, ctx: CommandContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const cfg = ctx.store.getGuild(guild.id);
  const t = translator(cfg?.locale ?? 'en');
  if (!cfg) {
    await interaction.reply({ content: t('bot.reply.run-setup'), flags: MessageFlags.Ephemeral });
    return;
  }
  const stats = ctx.store.stats(guild.id);
  const score = protectionScore(cfg, stats);

  if (interaction.customId === 'onyx:dashboard') {
    await interaction.reply({ content: t('bot.reply.dashboard-link', [`${config.baseUrl}/app/${guild.id}`]), flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.customId === 'onyx:modules') {
    const embed = new EmbedBuilder()
      .setColor(config.brand.color)
      .setAuthor({ name: t('bot.author.modules') })
      .setDescription(
        moduleList(cfg, cfg.locale)
          .map(
            (module) =>
              `**${module.label}** · ${module.enabled ? `\`${t('status.armed')}\`` : `\`${t('status.off')}\``} — ${module.blurb}`,
          )
          .join('\n'),
      )
      .setFooter({ text: t('bot.footer.score', [score, config.brand.copyright]) });
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.customId === 'onyx:cases') {
    const { rows } = ctx.store.listCases({ guildId: guild.id, limit: 8 });
    const embed = new EmbedBuilder()
      .setColor(config.brand.color)
      .setAuthor({ name: t('bot.author.cases') })
      .setDescription(
        rows.length
          ? rows
              .map(
                (record) =>
                  `\`${record.id}\` ${record.titleKey ? t(record.titleKey, record.titleVars) : record.title} · ${record.action}`,
              )
              .join('\n')
          : t('bot.cases.empty'),
      )
      .setFooter({ text: config.brand.copyright });
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.customId === 'onyx:whitelist') {
    const embed = new EmbedBuilder()
      .setColor(config.brand.color)
      .setAuthor({ name: t('bot.author.whitelist') })
      .setDescription(
        cfg.whitelist.length
          ? cfg.whitelist.map((entry) => `• \`${entry.userId}\` ${entry.tag ?? ''}`).join('\n')
          : t('bot.whitelist.empty'),
      )
      .setFooter({ text: config.brand.copyright });
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.reply({ content: t('bot.reply.not-wired'), flags: MessageFlags.Ephemeral });
}
