import {
  MessageFlags,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type TextChannel,
} from 'discord.js';
import type { Lang } from '../i18n';
import type { SystemsContext } from './context';
import { brandCard, panelEmbed, label } from './cards';
import { st } from './lang';

const langOf = (ctx: SystemsContext, guildId: string): Lang => ctx.store.getGuild(guildId)?.locale ?? 'en';

function resolveChannel(interaction: ChatInputCommandInteraction): TextChannel | null {
  const chosen = interaction.options.getChannel('channel');
  const channel = (chosen ?? interaction.channel) as TextChannel | null;
  if (!channel || typeof channel.send !== 'function') return null;
  return channel;
}

export async function handleSay(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const text = interaction.options.getString('message', true).trim();
  if (!text) {
    await interaction.reply({ content: st(lang, 'say.empty'), flags: MessageFlags.Ephemeral });
    return;
  }
  const channel = resolveChannel(interaction);
  if (!channel) {
    await interaction.reply({ content: st(lang, 'error', ['channel']), flags: MessageFlags.Ephemeral });
    return;
  }
  const style = interaction.options.getString('style') ?? 'plain';
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (style === 'card') {
    await channel.send({ components: [brandCard({ lang, body: text })], flags: MessageFlags.IsComponentsV2 });
  } else {
    await channel.send({ content: text, allowedMentions: { parse: ['users', 'roles'], repliedUser: false } });
  }
  await interaction.editReply({ content: st(lang, 'say.sent') });
  ctx.store.addEvent({
    guildId: guild.id,
    level: 'info',
    module: 'say',
    message: `${interaction.user.tag} posted in #${channel.name}`,
  });
}

export async function handleAnnounce(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const title = interaction.options.getString('title', true);
  const body = interaction.options.getString('message', true);
  const role = interaction.options.getRole('ping_role');
  const channel = resolveChannel(interaction);
  if (!channel) {
    await interaction.reply({ content: st(lang, 'error', ['channel']), flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const embed = panelEmbed({
    lang,
    title,
    description: body,
    thumbnail: guild.iconURL({ size: 128 }) ?? null,
    footer: `${guild.name} · ${interaction.user.tag}`,
  });
  await channel.send({
    content: role ? `<@&${role.id}>` : undefined,
    embeds: [embed],
    allowedMentions: role ? { roles: [role.id] } : { parse: [] },
  });
  await interaction.editReply({ content: st(lang, 'ann.sent', [channel.id]) });
  ctx.store.addEvent({
    guildId: guild.id,
    level: 'info',
    module: 'announce',
    message: `${interaction.user.tag} announced "${title}" in #${channel.name}`,
  });
}

export const SAY_PERMS = PermissionFlagsBits.ManageMessages;
export const ANNOUNCE_PERMS = PermissionFlagsBits.ManageGuild;
export const sayLabel = (lang: Lang): string => label(lang, 'Say', 'قول');
