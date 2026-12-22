import {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type GuildMember,
  type TextChannel,
} from 'discord.js';
import type { Lang } from '../i18n';
import type { SystemsContext } from './context';
import { panelEmbed, label } from './cards';
import { st } from './lang';

const langOf = (ctx: SystemsContext, guildId: string): Lang => ctx.store.getGuild(guildId)?.locale ?? 'en';

function missing(interaction: ChatInputCommandInteraction, perm: bigint, lang: Lang): boolean {
  if (interaction.memberPermissions?.has(perm)) return false;
  const names: Record<string, { en: string; ar: string }> = {
    [String(PermissionFlagsBits.BanMembers)]: { en: 'Ban Members', ar: 'حظر الأعضاء' },
    [String(PermissionFlagsBits.KickMembers)]: { en: 'Kick Members', ar: 'طرد الأعضاء' },
    [String(PermissionFlagsBits.ModerateMembers)]: { en: 'Timeout Members', ar: 'إعطاء تايم أوت' },
    [String(PermissionFlagsBits.ManageMessages)]: { en: 'Manage Messages', ar: 'إدارة الرسائل' },
    [String(PermissionFlagsBits.ManageChannels)]: { en: 'Manage Channels', ar: 'إدارة الرومات' },
    [String(PermissionFlagsBits.ManageRoles)]: { en: 'Manage Roles', ar: 'إدارة الرتب' },
    [String(PermissionFlagsBits.ManageNicknames)]: { en: 'Manage Nicknames', ar: 'إدارة الألقاب' },
  };
  const name = names[String(perm)] ?? { en: 'that permission', ar: 'هذه الصلاحية' };
  void interaction.reply({
    content: st(lang, 'no-permission', [label(lang, name.en, name.ar)]),
    flags: MessageFlags.Ephemeral,
  });
  return true;
}

async function targetMember(
  interaction: ChatInputCommandInteraction,
  lang: Lang,
): Promise<GuildMember | null> {
  const user = interaction.options.getUser('user', true);
  const member = await interaction.guild!.members.fetch(user.id).catch(() => null);
  if (!member) {
    await interaction.reply({ content: st(lang, 'user-not-found'), flags: MessageFlags.Ephemeral });
    return null;
  }
  return member;
}

function logCase(
  interaction: ChatInputCommandInteraction,
  ctx: SystemsContext,
  input: { action: string; title: string; detail: string; target?: { id: string; tag: string } | null },
): string {
  const guild = interaction.guild!;
  const record = ctx.store.addCase({
    guildId: guild.id,
    module: 'system',
    severity: 'low',
    title: input.title,
    detail: input.detail,
    actorId: interaction.user.id,
    actorTag: interaction.user.tag,
    targetId: input.target?.id ?? null,
    targetTag: input.target?.tag ?? null,
    action: input.action,
    status: 'resolved',
    evidence: [{ label: 'Moderator', value: interaction.user.tag }],
  });
  const logId = ctx.store.getGuild(guild.id)?.logChannelId;
  if (logId) {
    const channel = guild.channels.cache.get(logId);
    if (channel?.isTextBased()) {
      void channel
        .send({
          embeds: [
            panelEmbed({
              lang: langOf(ctx, guild.id),
              title: input.title,
              description: input.detail,
              fields: [
                { name: 'Moderator', value: `${interaction.user.tag}`, inline: true },
                { name: 'Case', value: `\`${record.id}\``, inline: true },
              ],
            }),
          ],
        })
        .catch(() => undefined);
    }
  }
  return record.id;
}

export async function handleMod(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const sub = interaction.options.getSubcommand(true);
  const reason = interaction.options.getString('reason') ?? st(lang, 'reason-none');

  switch (sub) {
    case 'ban': {
      if (missing(interaction, PermissionFlagsBits.BanMembers, lang)) return;
      const member = await targetMember(interaction, lang);
      if (!member) return;
      if (!member.bannable) {
        await interaction.reply({ content: st(lang, 'bot-higher'), flags: MessageFlags.Ephemeral });
        return;
      }
      const days = interaction.options.getInteger('delete_days') ?? 0;
      await interaction.deferReply();
      await member.ban({ reason: `${interaction.user.tag}: ${reason}`, deleteMessageSeconds: days * 86400 });
      const caseId = logCase(interaction, ctx, {
        action: 'ban',
        title: `Banned ${member.user.tag}`,
        detail: reason,
        target: { id: member.id, tag: member.user.tag },
      });
      await interaction.editReply({
        content: st(lang, 'mod.banned', [member.user.tag, st(lang, 'mod.case', [caseId])]),
      });
      return;
    }
    case 'kick': {
      if (missing(interaction, PermissionFlagsBits.KickMembers, lang)) return;
      const member = await targetMember(interaction, lang);
      if (!member) return;
      if (!member.kickable) {
        await interaction.reply({ content: st(lang, 'bot-higher'), flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.deferReply();
      await member.kick(`${interaction.user.tag}: ${reason}`);
      const caseId = logCase(interaction, ctx, {
        action: 'kick',
        title: `Kicked ${member.user.tag}`,
        detail: reason,
        target: { id: member.id, tag: member.user.tag },
      });
      await interaction.editReply({
        content: st(lang, 'mod.kicked', [member.user.tag, st(lang, 'mod.case', [caseId])]),
      });
      return;
    }
    case 'timeout': {
      if (missing(interaction, PermissionFlagsBits.ModerateMembers, lang)) return;
      const member = await targetMember(interaction, lang);
      if (!member) return;
      const minutes = interaction.options.getInteger('minutes', true);
      if (!member.moderatable) {
        await interaction.reply({ content: st(lang, 'bot-higher'), flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.deferReply();
      await member.timeout(minutes * 60000, `${interaction.user.tag}: ${reason}`);
      const caseId = logCase(interaction, ctx, {
        action: 'timeout',
        title: `Timed out ${member.user.tag}`,
        detail: `${minutes}m · ${reason}`,
        target: { id: member.id, tag: member.user.tag },
      });
      await interaction.editReply({
        content: st(lang, 'mod.timeout', [
          member.user.tag,
          lang === 'ar' ? `${minutes} دقيقة` : `${minutes}m`,
          st(lang, 'mod.case', [caseId]),
        ]),
      });
      return;
    }
    case 'untimeout': {
      if (missing(interaction, PermissionFlagsBits.ModerateMembers, lang)) return;
      const member = await targetMember(interaction, lang);
      if (!member) return;
      await member.timeout(null, `${interaction.user.tag}: ${reason}`);
      await interaction.reply({ content: st(lang, 'mod.untimeout', [member.user.tag]), flags: MessageFlags.Ephemeral });
      return;
    }
    case 'warn': {
      if (missing(interaction, PermissionFlagsBits.ModerateMembers, lang)) return;
      const member = await targetMember(interaction, lang);
      if (!member) return;
      const record = ctx.systems.addWarning(guild.id, member.id, {
        reason,
        byId: interaction.user.id,
        byTag: interaction.user.tag,
      });
      const total = ctx.systems.listWarnings(guild.id, member.id).length;
      const caseId = logCase(interaction, ctx, {
        action: 'alert',
        title: `Warned ${member.user.tag}`,
        detail: `${record.id} · ${reason}`,
        target: { id: member.id, tag: member.user.tag },
      });
      await member
        .send({
          content: label(
            lang,
            `You were warned in **${guild.name}**: ${reason}`,
            `انعطيت تحذير في **${guild.name}**: ${reason}`,
          ),
        })
        .catch(() => undefined);
      await interaction.reply({
        content: st(lang, 'mod.warned', [member.user.tag, total, st(lang, 'mod.case', [caseId])]),
      });
      return;
    }
    case 'warnings': {
      const member = await targetMember(interaction, lang);
      if (!member) return;
      const rows = ctx.systems.listWarnings(guild.id, member.id);
      await interaction.reply({
        embeds: [
          panelEmbed({
            lang,
            title: st(lang, 'mod.warnings-title', [member.user.tag]),
            description: rows.length
              ? rows
                  .map((row) => `\`${row.id}\` **${row.reason}** · ${row.byTag} · <t:${Math.floor(new Date(row.at).getTime() / 1000)}:R>`)
                  .join('\n')
              : st(lang, 'mod.warnings-empty'),
          }),
        ],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    case 'clearwarnings': {
      if (missing(interaction, PermissionFlagsBits.ModerateMembers, lang)) return;
      const member = await targetMember(interaction, lang);
      if (!member) return;
      const count = ctx.systems.clearWarnings(guild.id, member.id);
      await interaction.reply({
        content: st(lang, 'mod.warn-cleared', [count, member.user.tag]),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    case 'purge': {
      if (missing(interaction, PermissionFlagsBits.ManageMessages, lang)) return;
      const count = interaction.options.getInteger('count', true);
      if (count < 1 || count > 100) {
        await interaction.reply({ content: st(lang, 'mod.purge-range'), flags: MessageFlags.Ephemeral });
        return;
      }
      const channel = interaction.channel;
      if (!channel || !channel.isTextBased() || channel.type === ChannelType.DM) return;
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const deleted = await (channel as TextChannel).bulkDelete(count, true).catch(() => null);
      await interaction.editReply({ content: st(lang, 'mod.purged', [deleted?.size ?? 0]) });
      return;
    }
    case 'slowmode': {
      if (missing(interaction, PermissionFlagsBits.ManageChannels, lang)) return;
      const seconds = interaction.options.getInteger('seconds', true);
      const channel = interaction.channel;
      if (!channel || !channel.isTextBased() || channel.type === ChannelType.DM) return;
      await (channel as TextChannel).setRateLimitPerUser(Math.max(0, Math.min(21600, seconds)));
      await interaction.reply({
        content: st(lang, 'mod.slowmode', [seconds ? `${seconds}s` : 'off']),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    case 'lock':
    case 'unlock': {
      if (missing(interaction, PermissionFlagsBits.ManageChannels, lang)) return;
      const channel = (interaction.options.getChannel('channel') ?? interaction.channel) as TextChannel | null;
      if (!channel || !('permissionOverwrites' in channel)) return;
      const locked = sub === 'lock';
      await channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: locked ? false : null });
      await interaction.reply({
        content: st(lang, locked ? 'mod.locked' : 'mod.unlocked', [`<#${channel.id}>`]),
        flags: MessageFlags.Ephemeral,
      });
      logCase(interaction, ctx, {
        action: locked ? 'lockdown' : 'alert',
        title: `${locked ? 'Locked' : 'Unlocked'} #${channel.name}`,
        detail: reason,
      });
      return;
    }
    case 'role': {
      if (missing(interaction, PermissionFlagsBits.ManageRoles, lang)) return;
      const member = await targetMember(interaction, lang);
      if (!member) return;
      const role = interaction.options.getRole('role', true);
      const action = interaction.options.getString('action') ?? 'add';
      const guildRole = guild.roles.cache.get(role.id);
      if (!guildRole || guildRole.position >= guild.members.me!.roles.highest.position) {
        await interaction.reply({ content: st(lang, 'bot-higher'), flags: MessageFlags.Ephemeral });
        return;
      }
      if (action === 'remove') {
        await member.roles.remove(guildRole, `${interaction.user.tag}: ${reason}`).catch(() => undefined);
        await interaction.reply({
          content: st(lang, 'mod.role-removed', [guildRole.name, member.toString()]),
          flags: MessageFlags.Ephemeral,
        });
      } else {
        await member.roles.add(guildRole, `${interaction.user.tag}: ${reason}`).catch(() => undefined);
        await interaction.reply({
          content: st(lang, 'mod.role-added', [guildRole.name, member.toString()]),
          flags: MessageFlags.Ephemeral,
        });
      }
      return;
    }
    case 'nick': {
      if (missing(interaction, PermissionFlagsBits.ManageNicknames, lang)) return;
      const member = await targetMember(interaction, lang);
      if (!member) return;
      const nick = interaction.options.getString('name');
      await member.setNickname(nick ?? null, `${interaction.user.tag}: ${reason}`).catch(() => undefined);
      await interaction.reply({ content: st(lang, 'mod.nick', [member.user.tag]), flags: MessageFlags.Ephemeral });
      return;
    }
    case 'unban': {
      if (missing(interaction, PermissionFlagsBits.BanMembers, lang)) return;
      const id = interaction.options.getString('user_id', true).replace(/\D/g, '');
      await guild.bans.remove(id, `${interaction.user.tag}: ${reason}`).catch(() => undefined);
      await interaction.reply({ content: st(lang, 'mod.unbanned', [id]), flags: MessageFlags.Ephemeral });
      return;
    }
    default:
      await interaction.reply({ content: st(lang, 'error', [sub]), flags: MessageFlags.Ephemeral });
  }
}
