import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type Guild } from 'discord.js';
import config from '../../config';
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

export const ACTION_LABEL: Record<string, string> = {
  ban: 'Member banned',
  kick: 'Member kicked',
  timeout: 'Member timed out',
  'delete-webhook': 'Webhook deleted',
  'delete-message': 'Message deleted',
  lockdown: 'Lockdown engaged',
  alert: 'Alert only',
};

const accentFor = (severity: Severity): number => COLORS[severity] ?? COLORS.info;

export function caseEmbed(record: CaseRecord, options: { guildName?: string } = {}): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(accentFor(record.severity))
    .setAuthor({ name: `Onyx Core  ·  ${record.module}` })
    .setTitle(record.title)
    .setDescription(record.detail || '')
    .addFields(
      { name: 'Action', value: ACTION_LABEL[record.action] ?? record.action, inline: true },
      { name: 'Severity', value: record.severity.toUpperCase(), inline: true },
      { name: 'Case', value: record.id, inline: true },
    )
    .setFooter({ text: `${options.guildName ?? 'Server'}  ·  ${config.brand.copyright}` })
    .setTimestamp(new Date(record.createdAt));

  if (record.actorTag || record.actorId) {
    embed.addFields({ name: 'Actor', value: `${record.actorTag ?? 'unknown'}\n\`${record.actorId ?? '—'}\``, inline: true });
  }
  if (record.targetTag || record.targetId) {
    embed.addFields({ name: 'Target', value: `${record.targetTag ?? 'unknown'}\n\`${record.targetId ?? '—'}\``, inline: true });
  }
  if (record.evidence.length) {
    embed.addFields({
      name: 'Evidence',
      value: record.evidence.map((item) => `**${item.label}**  ${item.value}`).join('\n').slice(0, 1024),
    });
  }
  return embed;
}

export function incidentEmbed(input: {
  title: string;
  description: string;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  severity?: Severity;
}): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(accentFor(input.severity ?? 'critical'))
    .setAuthor({ name: 'Onyx Core  ·  incident' })
    .setTitle(input.title)
    .setDescription(input.description)
    .addFields(input.fields ?? [])
    .setFooter({ text: config.brand.copyright })
    .setTimestamp();
}

export function panelEmbed(input: { guild: Guild; stats: GuildStats; modules: ModuleView[] }): EmbedBuilder {
  const armed = input.modules.filter((module) => module.enabled).length;
  return new EmbedBuilder()
    .setColor(config.brand.color)
    .setAuthor({ name: 'Onyx Core  ·  control panel' })
    .setTitle(input.guild.name)
    .setThumbnail(input.guild.iconURL({ size: 128 }) ?? null)
    .setDescription(
      [
        `**${armed}/${input.modules.length}** modules armed · protection score **${input.stats.score ?? 0}/100**`,
        `**${input.stats.blocked}** threats blocked in the last 24h · **${input.stats.open}** open cases`,
      ].join('\n'),
    )
    .addFields(
      input.modules.slice(0, 6).map((module) => ({
        name: module.label,
        value: module.enabled ? '`ARMED`' : '`OFF`',
        inline: true,
      })),
    )
    .setFooter({ text: config.brand.copyright })
    .setTimestamp();
}

export function panelButtons(): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('onyx:modules').setLabel('Modules').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('onyx:cases').setLabel('Cases').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('onyx:whitelist').setLabel('Whitelist').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('onyx:dashboard').setLabel('Dashboard').setStyle(ButtonStyle.Primary),
  );
}
