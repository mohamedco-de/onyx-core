import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  EmbedBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
  type Guild,
} from 'discord.js';
import config from '../../config';
import { inviteUrl } from '../invite';
import { translator, type Lang } from '../../i18n';
import type { CaseRecord, GuildStats, Severity } from '../../types';
import type { ModuleView } from '../insights';

const COLORS: Record<Severity | 'info' | 'ok', number> = {
  critical: 0xef4444,
  high: 0xf97316,
  medium: 0xfbbf24,
  low: 0x60a5fa,
  info: 0x3b82f6,
  ok: 0x34d399,
};

const ACTION_KEYS: Record<string, string> = {
  ban: 'bot.action.ban',
  kick: 'bot.action.kick',
  timeout: 'bot.action.timeout',
  'delete-webhook': 'bot.action.delete-webhook',
  'delete-message': 'bot.action.delete-message',
  lockdown: 'bot.action.lockdown',
  alert: 'bot.action.alert',
};

/**
 * Fence a number off from the surrounding text so bidi cannot reorder it.
 * Arabic lines mix LTR digits with RTL words, and without an isolate the
 * digits and their separators jump around ("0/7" reading as "7/0").
 */
export function isolateNum(value: string | number, lang: Lang): string {
  const text = String(value);
  return lang === 'ar' ? `\u2068${text}\u2069` : text;
}

export function actionLabel(action: string, lang: Lang = 'en'): string {
  const key = ACTION_KEYS[action];
  return key ? translator(lang)(key) : action;
}

const accentFor = (severity: Severity): number => COLORS[severity] ?? COLORS.info;

export function caseEmbed(
  record: CaseRecord,
  options: { guildName?: string; lang?: Lang } = {},
): EmbedBuilder {
  const lang = options.lang ?? 'en';
  const t = translator(lang);
  const title = record.titleKey ? t(record.titleKey, record.titleVars) : record.title;
  const detail = record.detailKey ? t(record.detailKey, record.detailVars) : record.detail;
  const embed = new EmbedBuilder()
    .setColor(accentFor(record.severity))
    .setAuthor({ name: t('bot.author.case', [record.module]), iconURL: `${config.baseUrl}/static/img/mark-96.png` })
    .setTitle(title)
    .setDescription(detail || '')
    .addFields(
      { name: t('bot.field.action'), value: actionLabel(record.action, lang), inline: true },
      { name: t('bot.field.severity'), value: t(`bot.severity.${record.severity}`), inline: true },
      { name: t('bot.field.case'), value: record.id, inline: true },
    )
    .setFooter({ text: `${options.guildName ?? t('extra.server')}  ·  ${config.brand.copyright}` })
    .setTimestamp(new Date(record.createdAt));

  if (record.actorTag || record.actorId) {
    embed.addFields({
      name: t('bot.field.actor'),
      value: `${record.actorTag ?? t('status.unknown')}\n\`${record.actorId ?? '—'}\``,
      inline: true,
    });
  }
  if (record.targetTag || record.targetId) {
    embed.addFields({
      name: t('bot.field.target'),
      value: `${record.targetTag ?? t('status.unknown')}\n\`${record.targetId ?? '—'}\``,
      inline: true,
    });
  }
  if (record.evidence.length) {
    embed.addFields({
      name: t('bot.field.evidence'),
      value: record.evidence
        .map((item) => `**${item.label}**  ${item.value}`)
        .join('\n')
        .slice(0, 1024),
    });
  }
  return embed;
}

export function incidentEmbed(input: {
  title: string;
  description: string;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  severity?: Severity;
  lang?: Lang;
}): EmbedBuilder {
  const t = translator(input.lang ?? 'en');
  return new EmbedBuilder()
    .setColor(accentFor(input.severity ?? 'critical'))
    .setAuthor({ name: t('bot.author.incident') })
    .setTitle(input.title)
    .setDescription(input.description)
    .addFields(input.fields ?? [])
    .setFooter({ text: config.brand.copyright })
    .setTimestamp();
}

export function panelEmbed(input: {
  guild: Guild;
  stats: GuildStats;
  modules: ModuleView[];
  lang?: Lang;
}): EmbedBuilder {
  const lang = input.lang ?? 'en';
  const t = translator(lang);
  const armed = input.modules.filter((module) => module.enabled).length;
  return new EmbedBuilder()
    .setColor(config.brand.color)
    .setAuthor({ name: t('bot.author.panel') })
    .setTitle(input.guild.name)
    .setThumbnail(input.guild.iconURL({ size: 128 }) ?? null)
    .setDescription(
      [
        t('bot.panel.summary', [
          isolateNum(`${armed}/${input.modules.length}`, lang),
          isolateNum(`${input.stats.score ?? 0}/100`, lang),
        ]),
        t('bot.panel.traffic', [isolateNum(input.stats.blocked, lang), isolateNum(input.stats.open, lang)]),
      ].join('\n'),
    )
    .addFields(
      input.modules.slice(0, 6).map((module) => ({
        name: module.label,
        value: module.enabled ? `\`${t('status.armed')}\`` : `\`${t('status.off')}\``,
        inline: true,
      })),
    )
    .setFooter({ text: config.brand.copyright })
    .setTimestamp();
}

export function panelButtons(lang: Lang = 'en'): ActionRowBuilder<ButtonBuilder> {
  const t = translator(lang);
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('onyx:modules').setLabel(t('nav.modules')).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('onyx:cases').setLabel(t('nav.cases')).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('onyx:whitelist').setLabel(t('nav.whitelist')).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('onyx:dashboard').setLabel(t('bot.button.dashboard')).setStyle(ButtonStyle.Primary),
  );
}

/** Components V2 card: banner, short body, dashboard links as link buttons. */
export function dashboardCard(input: { lang?: Lang; body: string; guildId?: string }): ContainerBuilder {
  const t = translator(input.lang ?? 'en');
  const banner = new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL(`${config.baseUrl}/static/img/card-banner.png`).setDescription('Onyx Core'),
  );
  const links = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel(t('bot.button.dashboard'))
      .setURL(`${config.baseUrl}/app${input.guildId ? `/${input.guildId}` : ''}`),
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(t('bot.button.invite')).setURL(inviteUrl()),
  );
  return new ContainerBuilder()
    .setAccentColor(config.brand.color)
    .addMediaGalleryComponents(banner)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(input.body))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
    .addActionRowComponents(links);
}
