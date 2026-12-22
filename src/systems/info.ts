import { MessageFlags, type ChatInputCommandInteraction } from 'discord.js';
import type { Lang } from '../i18n';
import type { SystemsContext } from './context';
import { panelEmbed, label } from './cards';
import { st } from './lang';

const langOf = (ctx: SystemsContext, guildId: string): Lang => ctx.store.getGuild(guildId)?.locale ?? 'en';

const stamp = (date: Date | null | undefined): string =>
  date ? `<t:${Math.floor(date.getTime() / 1000)}:F> (<t:${Math.floor(date.getTime() / 1000)}:R>)` : '—';

export async function handleAvatar(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const user = interaction.options.getUser('user') ?? interaction.user;
  const member = await guild.members.fetch(user.id).catch(() => null);
  const global = user.displayAvatarURL({ size: 1024 });
  const server = member?.displayAvatarURL({ size: 1024 }) ?? global;
  const embed = panelEmbed({
    lang,
    title: user.tag,
    description: [
      `[${label(lang, 'Global avatar', 'الأفتار العام')}](${global})`,
      server !== global ? `[${label(lang, 'Server avatar', 'أفتار السيرفر')}](${server})` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    image: server,
  });
  await interaction.reply({ embeds: [embed] });
}

export async function handleUserInfo(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const user = interaction.options.getUser('user') ?? interaction.user;
  const member = await guild.members.fetch(user.id).catch(() => null);
  const profile = ctx.systems.getProfile(guild.id, user.id);
  const roles = member
    ? member.roles.cache
        .filter((role) => role.id !== guild.id)
        .sort((a, b) => b.position - a.position)
        .map((role) => `<@&${role.id}>`)
        .slice(0, 12)
        .join(' ')
    : '';
  await interaction.reply({
    embeds: [
      panelEmbed({
        lang,
        title: user.tag,
        description: `<@${user.id}> · \`${user.id}\``,
        thumbnail: user.displayAvatarURL({ size: 256 }),
        fields: [
          { name: st(lang, 'info.created'), value: stamp(user.createdAt), inline: true },
          { name: st(lang, 'info.joined'), value: stamp(member?.joinedAt ?? null), inline: true },
          { name: label(lang, 'Account', 'الحساب'), value: user.bot ? 'BOT' : label(lang, 'Human', 'بشري'), inline: true },
          { name: st(lang, 'info.roles'), value: roles || '—' },
          {
            name: label(lang, 'Balance', 'الرصيد'),
            value: profile ? `${profile.balance + profile.bank}` : '—',
            inline: true,
          },
          { name: label(lang, 'Level', 'المستوى'), value: profile ? `**${profile.level}**` : '—', inline: true },
        ],
      }),
    ],
  });
}

export async function handleServerInfo(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const owner = await guild.fetchOwner().catch(() => null);
  const channels = guild.channels.cache;
  await interaction.reply({
    embeds: [
      panelEmbed({
        lang,
        title: guild.name,
        description: guild.description ?? `<@${guild.ownerId}>`,
        thumbnail: guild.iconURL({ size: 256 }),
        fields: [
          { name: st(lang, 'info.owner'), value: owner ? owner.user.tag : `<@${guild.ownerId}>`, inline: true },
          { name: st(lang, 'info.members'), value: `${guild.memberCount}`, inline: true },
          { name: st(lang, 'info.boosts'), value: `${guild.premiumSubscriptionCount ?? 0}`, inline: true },
          {
            name: st(lang, 'info.channels'),
            value: `${channels.filter((c) => c.type === 0).size} text · ${channels.filter((c) => c.type === 2).size} voice`,
            inline: true,
          },
          { name: st(lang, 'info.created'), value: stamp(guild.createdAt), inline: true },
          { name: label(lang, 'Roles', 'الرتب'), value: `${guild.roles.cache.size}`, inline: true },
        ],
      }),
    ],
  });
}

export async function handlePing(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  const lang = guild ? langOf(ctx, guild.id) : 'en';
  const ping = Math.round(ctx.client.ws.ping);
  const uptime = ctx.client.uptime ?? 0;
  const hours = Math.floor(uptime / 3600000);
  const mins = Math.floor((uptime % 3600000) / 60000);
  await interaction.reply({
    content: st(lang, 'info.ping', [ping, `${hours}h ${mins}m`]),
    flags: MessageFlags.Ephemeral,
  });
}
