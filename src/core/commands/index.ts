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
import { scoped } from '../../logger';
import { translator, type Lang } from '../../i18n';
import type { ModuleKey } from '../../types';
import type { Store } from '../../db/store';
import type { ProtectionEngine } from '../protection/engine';
import type { Executor } from '../executor';
import { caseEmbed, dashboardCard, isolateNum } from '../ui/embeds';
import { MODULE_KEYS, moduleList, moduleLabel, postureKey, protectionScore } from '../insights';
import { deployNativeRules } from '../protection/native-automod';
import { buildSystemCommands } from '../../systems/commands';

export interface CommandContext {
  client: Client;
  store: Store;
  engine: ProtectionEngine;
  executor: Executor;
}

const log = scoped('commands');
const tEn = translator('en');
const tAr = translator('ar');

/* Discord has no Arabic slot in its locale enum, so localisations cannot carry Arabic.
   What it does allow is a guild-scoped command surface with Arabic names: the name
   regex accepts Unicode letters (verified against the live API). A guild whose
   language is ar therefore gets its own Arabic /اونكس command, which overrides the
   global English /onyx inside that guild. */

const NAME = {
  command: { en: 'onyx', ar: 'اونكس' },
  panel: { en: 'panel', ar: 'لوحة' },
  setup: { en: 'setup', ar: 'اعداد' },
  module: { en: 'module', ar: 'وحدة' },
  whitelist: { en: 'whitelist', ar: 'قائمة' },
  wlAdd: { en: 'add', ar: 'اضافة' },
  wlRemove: { en: 'remove', ar: 'ازالة' },
  wlList: { en: 'list', ar: 'عرض' },
  lockdown: { en: 'lockdown', ar: 'قفل' },
  case: { en: 'case', ar: 'حالة' },
  cases: { en: 'cases', ar: 'حالات' },
  setlang: { en: 'setlang', ar: 'لغة' },
  automod: { en: 'automod', ar: 'اوتومود' },
  status: { en: 'status', ar: 'جاهزية' },
  optModule: { en: 'name', ar: 'الوحدة' },
  optEnabled: { en: 'enabled', ar: 'مفعّل' },
  optUser: { en: 'user', ar: 'المستخدم' },
  optNote: { en: 'note', ar: 'ملاحظة' },
  optId: { en: 'id', ar: 'المعرّف' },
  optLog: { en: 'log_channel', ar: 'قناة_السجل' },
  optLanguage: { en: 'language', ar: 'اللغة' },
  optOn: { en: 'on', ar: 'تشغيل' },
} as const;

const name = (key: keyof typeof NAME, lang: Lang): string => NAME[key][lang];

/** Arabic subcommand name -> canonical key, so one handler serves both surfaces. */
const SUB_KEYS: Record<string, string> = {};
for (const [key, value] of Object.entries(NAME)) {
  if (['command', 'optModule', 'optEnabled', 'optUser', 'optNote', 'optId', 'optLog', 'optLanguage', 'optOn', 'wlAdd', 'wlRemove', 'wlList'].includes(key)) continue;
  SUB_KEYS[value.en] = key;
  SUB_KEYS[value.ar] = key;
}
SUB_KEYS[name('wlAdd', 'ar')] = 'whitelist';
SUB_KEYS[name('wlAdd', 'en')] = 'whitelist';
let activeLang: Lang = 'en';

const describe = <T>(builder: T, key: string): T => {
  const text = activeLang === 'ar' ? tAr(key) : tEn(key);
  (builder as unknown as { setDescription(value: string): unknown }).setDescription(text);
  return builder;
};

/** discord.js validates names against an ASCII-only pattern, but the API itself accepts
 *  Arabic (verified against the live endpoint). So the surface is built with the English
 *  names it will validate, then the names are swapped for the guild's language. */
const AR_NAMES: Record<string, string> = {
  onyx: 'اونكس',
  panel: 'لوحة',
  setup: 'اعداد',
  module: 'وحدة',
  whitelist: 'قائمة',
  add: 'اضافة',
  remove: 'ازالة',
  list: 'عرض',
  lockdown: 'قفل',
  case: 'حالة',
  cases: 'حالات',
  setlang: 'لغة',
  automod: 'اوتومود',
  status: 'جاهزية',
  name: 'الوحدة',
  enabled: 'مفعّل',
  user: 'المستخدم',
  note: 'ملاحظة',
  id: 'المعرّف',
  log_channel: 'قناة_السجل',
  language: 'اللغة',
  on: 'تشغيل',
};

type OptionJson = { name: string; type?: number; options?: OptionJson[]; description?: string };

/** Discord accepts Arabic for the command and subcommand names but its option-name
 *  regex rejects non-ASCII, so only SUB_COMMAND nodes (type 1) are renamed. */
const renameOptions = (options: OptionJson[] | undefined): void => {
  if (!options) return;
  for (const option of options) {
    if (option.type === 1 || option.type === 2) option.name = AR_NAMES[option.name] ?? option.name;
    renameOptions(option.options);
  }
};

const MODULE_CHOICES = MODULE_KEYS.map((key) => ({
  name: tEn(`bot.module.${key}.label`),
  value: key,
})) as unknown as Array<{ name: string; value: string }>;

export function buildCommands(lang: Lang = 'en'): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  activeLang = lang;
  // builders keep the English names (their validator is ASCII-only); Arabic names are
  // applied to the JSON afterwards, which is what the API actually receives.
  const n = (key: keyof typeof NAME): string => name(key, 'en');
  const choices = MODULE_KEYS.map((key) => ({ name: moduleLabel(key, lang), value: key }));
  const surface = [
    describe(
      new SlashCommandBuilder()
        .setName(n('command'))
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) => describe(sub.setName(n('panel')), 'bot.cmd.panel'))
        .addSubcommand((sub) =>
          describe(
            sub
              .setName(n('setup'))
              .addChannelOption((opt) =>
                describe(opt.setName(n('optLog')).addChannelTypes(ChannelType.GuildText), 'bot.cmd.log-channel'),
              ),
            'bot.cmd.setup',
          ),
        )
        .addSubcommand((sub) =>
          describe(
            sub
              .setName(n('module'))
              .addStringOption((opt) =>
                describe(opt.setName(n('optModule')).setRequired(true).addChoices(...choices), 'bot.cmd.module-name'),
              )
              .addBooleanOption((opt) => describe(opt.setName(n('optEnabled')).setRequired(true), 'bot.cmd.module-enabled')),
            'bot.cmd.module',
          ),
        )
        .addSubcommandGroup((group) =>
          describe(
            group
              .setName(n('whitelist'))
              .addSubcommand((sub) =>
                describe(
                  sub
                    .setName(n('wlAdd'))
                    .addUserOption((opt) => describe(opt.setName(n('optUser')).setRequired(true), 'bot.cmd.member'))
                    .addStringOption((opt) => describe(opt.setName(n('optNote')), 'bot.cmd.note')),
                  'bot.cmd.whitelist-add',
                ),
              )
              .addSubcommand((sub) =>
                describe(
                  sub
                    .setName(n('wlRemove'))
                    .addUserOption((opt) => describe(opt.setName(n('optUser')).setRequired(true), 'bot.cmd.member')),
                  'bot.cmd.whitelist-remove',
                ),
              )
              .addSubcommand((sub) => describe(sub.setName(n('wlList')), 'bot.cmd.whitelist-list')),
            'bot.cmd.whitelist',
          ),
        )
        .addSubcommand((sub) =>
          describe(
            sub
              .setName(n('lockdown'))
              .addBooleanOption((opt) => describe(opt.setName(n('optOn')).setRequired(true), 'bot.cmd.lockdown-on')),
            'bot.cmd.lockdown',
          ),
        )
        .addSubcommand((sub) =>
          describe(
            sub.setName(n('case')).addStringOption((opt) => describe(opt.setName(n('optId')).setRequired(true), 'bot.cmd.case-id')),
            'bot.cmd.case',
          ),
        )
        .addSubcommand((sub) => describe(sub.setName(n('cases')), 'bot.cmd.cases'))
        .addSubcommand((sub) =>
          describe(
            sub
              .setName(n('setlang'))
              .addStringOption((opt) =>
                describe(
                  opt
                    .setName(n('optLanguage'))
                    .setRequired(true)
                    .addChoices({ name: 'العربية', value: 'ar' }, { name: 'English', value: 'en' }),
                  'bot.cmd.language',
                ),
              ),
            'bot.cmd.setlang',
          ),
        )
        .addSubcommand((sub) => describe(sub.setName(n('automod')), 'bot.cmd.automod'))
        .addSubcommand((sub) => describe(sub.setName(n('status')), 'bot.cmd.status')),
      'bot.cmd.onyx',
    ),
  ].map((command) => command.toJSON());

  // Names stay English on both surfaces (he wants to type /onyx and its subcommands as
  // they are); only the descriptions carry the guild's language.
  const json = [...surface, ...buildSystemCommands(lang)];
  activeLang = 'en';
  return json;
}

/**
 * A server-protection bot has no use for DM commands, and a global surface would
 * show up beside every guild's own copy (two /onyx entries in the picker). So the
 * global set is cleared, not registered: each guild carries its own surface in its
 * own language, written on join, on login and whenever setlang changes it.
 */
export async function clearGlobalCommands(client: Client): Promise<void> {
  if (!client.application) throw new Error('application unavailable');
  await client.application.commands.set([]);
}

export async function syncGuildCommands(client: Client, guildId: string, lang: Lang): Promise<void> {
  if (!client.application) return;
  const guild = client.guilds.cache.get(guildId) ?? (await client.guilds.fetch(guildId).catch(() => null));
  if (!guild) return;
  await guild.commands.set(buildCommands(lang));
}

/** Sync every guild the bot is actually in, from the cache, right after login. */
export async function syncAllGuildCommands(client: Client, langs: Map<string, Lang>): Promise<void> {
  for (const guild of client.guilds.cache.values()) {
    const lang = langs.get(guild.id) ?? 'en';
    await guild.commands
      .set(buildCommands(lang))
      .catch((err: Error) => log.error('guild command sync failed', { guild: guild.id, error: err.message }));
  }
}

export async function handleCommand(interaction: ChatInputCommandInteraction, ctx: CommandContext): Promise<void> {
  const guild = interaction.guild;
  const lang: Lang = guild ? (ctx.store.getGuild(guild.id)?.locale ?? 'en') : 'en';
  const t = translator(lang);
  if (!guild) {
    await interaction.reply({ content: t('bot.reply.guild-only'), flags: MessageFlags.Ephemeral });
    return;
  }
  const opt = {
    module: (): string | null => interaction.options.getString(name('optModule', lang)) ?? interaction.options.getString('name'),
    enabled: (): boolean | null => interaction.options.getBoolean(name('optEnabled', lang)) ?? interaction.options.getBoolean('enabled'),
    user: () => interaction.options.getUser(name('optUser', lang)) ?? interaction.options.getUser('user'),
    note: (): string | null => interaction.options.getString(name('optNote', lang)) ?? interaction.options.getString('note'),
    id: (): string | null => interaction.options.getString(name('optId', lang)) ?? interaction.options.getString('id'),
    channel: () => interaction.options.getChannel(name('optLog', lang)) ?? interaction.options.getChannel('log_channel'),
    language: (): string | null => interaction.options.getString(name('optLanguage', lang)) ?? interaction.options.getString('language'),
    on: (): boolean | null => interaction.options.getBoolean(name('optOn', lang)) ?? interaction.options.getBoolean('on'),
  };
  const cfg = ctx.store.ensureGuild(guild.id, {
    name: guild.name,
    icon: guild.iconURL({ size: 128 }),
    ownerId: guild.ownerId,
    memberCount: guild.memberCount,
  });

  const rawSub = interaction.options.getSubcommand(true);
  const rawGroup = interaction.options.getSubcommandGroup(false);
  const sub = SUB_KEYS[rawSub] ?? rawSub;
  const group = rawGroup ? SUB_KEYS[rawGroup] ?? rawGroup : null;
  const wlSub = [name('wlAdd', 'en'), name('wlAdd', 'ar')].includes(rawSub)
    ? 'add'
    : [name('wlRemove', 'en'), name('wlRemove', 'ar')].includes(rawSub)
      ? 'remove'
      : [name('wlList', 'en'), name('wlList', 'ar')].includes(rawSub)
        ? 'list'
        : rawSub;
  const key = group ? `${group}:${wlSub}` : sub;

  switch (key) {
    case 'panel': {
      const stats = ctx.store.stats(guild.id);
      stats.score = protectionScore(cfg, stats);
      const modules = moduleList(cfg, lang);
      const armed = modules.filter((module) => module.enabled).length;
      const body = [
        `## ${guild.name}`,
        t('bot.panel.summary', [isolateNum(`${armed}/${modules.length}`, lang), isolateNum(`${stats.score}/100`, lang)]),
        t('bot.panel.traffic', [isolateNum(stats.blocked, lang), isolateNum(stats.open, lang)]),
        '',
        modules.map((module) => `${module.enabled ? '`' + t('status.armed') + '`' : '`' + t('status.off') + '`'} · **${module.label}**`).join('\n'),
      ].join('\n');
      await interaction.reply({
        components: [dashboardCard({ lang, body, guildId: guild.id })],
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
      });
      return;
    }
    case 'setup': {
      const channel = opt.channel();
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
      const moduleKey = opt.module() as ModuleKey;
      const enabled = Boolean(opt.enabled());
      ctx.store.upsertGuild(guild.id, { modules: { [moduleKey]: { enabled } } });
      await interaction.reply({
        content: t(enabled ? 'bot.reply.module-armed' : 'bot.reply.module-off', [moduleLabel(moduleKey, lang)]),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    case 'whitelist:add': {
      const user = opt.user()!;
      const note = opt.note() ?? '';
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
      const user = opt.user()!;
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
      const on = Boolean(opt.on());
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
      const id = (opt.id() ?? '').toUpperCase();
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
      const language: Lang = opt.language() === 'en' ? 'en' : 'ar';
      ctx.store.upsertGuild(guild.id, { locale: language } as never);
      await syncGuildCommands(ctx.client, guild.id, language).catch(() => undefined);
      const reply = translator(language)('bot.reply.lang-set', [translator(language)(language === 'ar' ? 'lang.ar' : 'lang.en')]);
      await interaction.reply({ content: reply, flags: MessageFlags.Ephemeral });
      return;
    }
    case 'status': {
      const stats = ctx.store.stats(guild.id);
      const score = protectionScore(cfg, stats);
      const modules = moduleList(cfg, lang);
      const body = [
        `## ${guild.name} — ${t(`posture.${postureKey(score)}`)}`,
        t('bot.status.line1', [
          isolateNum(`${score}/100`, lang),
          isolateNum(`${modules.filter((module) => module.enabled).length}/${modules.length}`, lang),
        ]),
        t('bot.status.line2', [isolateNum(stats.total, lang), isolateNum(stats.blocked, lang), isolateNum(stats.open, lang)]),
        t('bot.status.line3', [
          isolateNum(t(cfg.raidMode.active ? 'status.active' : 'status.inactive'), lang),
          isolateNum(cfg.whitelist.length, lang),
        ]),
        '',
        modules.map((module) => `${module.enabled ? '`' + t('status.armed') + '`' : '`' + t('status.off') + '`'} · **${module.label}**`).join('\n'),
      ].join('\n');
      await interaction.reply({
        components: [dashboardCard({ lang, body, guildId: guild.id })],
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
      });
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
