import fs from 'node:fs';
import path from 'node:path';
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type ModalSubmitInteraction,
  type TextChannel,
} from 'discord.js';
import config from '../config';
import type { Lang } from '../i18n';
import type { SystemsContext } from './context';
import { collectLines, renderTranscript, writeTranscript } from './transcript';
import { panelEmbed, label } from './cards';
import { st } from './lang';
import { scoped } from '../logger';

const log = scoped('tickets');

/* A room is safe for transcripts only when the plain member role cannot read it. */
export function isStaffOnly(channel: TextChannel, guild: Guild): boolean {
  const everyone = guild.roles.everyone;
  const view = channel.permissionsFor(everyone);
  return view ? !view.has(PermissionFlagsBits.ViewChannel) : true;
}

export const TICKET_OPEN = 'onyx:ticket:open';
export const TICKET_MODAL = 'onyx:ticket:new';
export const TICKET_CLOSE = 'onyx:ticket:close';
export const TICKET_CLAIM = 'onyx:ticket:claim';

const langOf = (ctx: SystemsContext, guildId: string): Lang => ctx.store.getGuild(guildId)?.locale ?? 'en';

function panelRow(lang: Lang, labelText?: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(TICKET_OPEN)
      .setLabel((labelText ?? '').trim().slice(0, 80) || st(lang, 'tick.panel-button'))
      .setStyle(ButtonStyle.Primary),
  );
}

function ticketRow(lang: Lang, claimed: boolean): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(TICKET_CLAIM)
      .setLabel(label(lang, claimed ? 'Claimed' : 'Claim', claimed ? 'مستلم' : 'استلام'))
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(claimed),
    new ButtonBuilder().setCustomId(TICKET_CLOSE).setLabel(label(lang, 'Close', 'إغلاق')).setStyle(ButtonStyle.Danger),
  );
}

function slug(value: string, fallback: string): string {
  const clean = (value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return clean || fallback;
}

/** Channel name from the owner's pattern: {number}, {user}, {subject}. */
export function ticketChannelName(pattern: string, number: number, username: string, subject: string): string {
  const source = (pattern ?? '').trim() || 'ticket-{number}';
  const name = source
    .replace(/\{number\}/g, String(number).padStart(4, '0'))
    .replace(/\{user\}/g, slug(username, 'member'))
    .replace(/\{subject\}/g, slug(subject, 'ticket'))
    .replace(/[^\w\u0600-\u06ff-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  return name || `ticket-${String(number).padStart(4, '0')}`;
}

export async function postTicketPanel(channel: TextChannel, ctx: SystemsContext, lang: Lang): Promise<void> {
  const guild = channel.guild;
  const cfg = ctx.systems.getGuild(guild.id);
  const panelTitle = (cfg.tickets.panelTitle ?? '').trim() || st(lang, 'tick.panel-title');
  const panelBody = (cfg.tickets.panelBody ?? '').trim() || st(lang, 'tick.panel-body');
  await channel.send({
    embeds: [
      panelEmbed({
        lang,
        title: panelTitle,
        description: panelBody,
        thumbnail: guild.iconURL({ size: 128 }) ?? null,
        footer: `${guild.name} · ${panelTitle}`,
      }),
    ],
    components: [panelRow(lang, cfg.tickets.buttonLabel)],
  });
  cfg.tickets.panelChannelId = channel.id;
  cfg.tickets.enabled = true;
  ctx.systems.patchGuild(guild.id, { tickets: cfg.tickets });
}

export async function handleTicket(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const cfg = ctx.systems.getGuild(guild.id);
  const sub = interaction.options.getSubcommand(true);

  if (sub === 'setup' || sub === 'panel') {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: st(lang, 'no-permission', [label(lang, 'Manage Server', 'إدارة السيرفر')]), flags: MessageFlags.Ephemeral });
      return;
    }
    const category = interaction.options.getChannel('category');
    const support = interaction.options.getRole('support_role');
    const log = interaction.options.getChannel('log');
    const panelChannel = interaction.options.getChannel('panel_channel');
    const max = interaction.options.getInteger('max_per_member');
    if (category) cfg.tickets.categoryId = category.id;
    if (support) cfg.tickets.supportRoleId = support.id;
    if (log) cfg.tickets.logChannelId = log.id;
    if (typeof max === 'number') cfg.tickets.maxPerMember = Math.max(0, max);
    cfg.tickets.enabled = true;
    ctx.systems.patchGuild(guild.id, { tickets: cfg.tickets });
    const target = (panelChannel ?? (cfg.tickets.panelChannelId ? guild.channels.cache.get(cfg.tickets.panelChannelId) : null) ?? interaction.channel) as TextChannel | null;
    if (sub === 'setup' && !cfg.tickets.categoryId) {
      await interaction.reply({ content: st(lang, 'tick.setup-needed'), flags: MessageFlags.Ephemeral });
      return;
    }
    if (!target) {
      await interaction.reply({ content: st(lang, 'error', ['channel']), flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await postTicketPanel(target, ctx, lang);
    await interaction.editReply({ content: st(lang, 'tick.panel-posted', [target.id]) });
    return;
  }

  if (sub === 'close') {
    const ticket = ctx.systems.ticketByChannel(interaction.channelId);
    if (!ticket) {
      await interaction.reply({ content: st(lang, 'tick.not-ticket'), flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply();
    await closeTicket(guild, ticket.id, ctx, lang, interaction.user.tag);
    return;
  }

  if (sub === 'claim') {
    const ticket = ctx.systems.ticketByChannel(interaction.channelId);
    if (!ticket) {
      await interaction.reply({ content: st(lang, 'tick.not-ticket'), flags: MessageFlags.Ephemeral });
      return;
    }
    if (ticket.claimedBy) {
      await interaction.reply({ content: st(lang, 'tick.claimed-already', [`<@${ticket.claimedBy}>`]), flags: MessageFlags.Ephemeral });
      return;
    }
    ctx.systems.updateTicket(guild.id, ticket.id, {
      status: 'claimed',
      claimedBy: interaction.user.id,
      claimedByTag: interaction.user.tag,
    });
    await interaction.reply({ content: st(lang, 'tick.claimed', [interaction.user.toString()]) });
    return;
  }

  if (sub === 'add' || sub === 'remove') {
    const ticket = ctx.systems.ticketByChannel(interaction.channelId);
    const channel = interaction.channel as TextChannel | null;
    if (!ticket || !channel) {
      await interaction.reply({ content: st(lang, 'tick.not-ticket'), flags: MessageFlags.Ephemeral });
      return;
    }
    const user = interaction.options.getUser('user', true);
    const allow = sub === 'add';
    await channel.permissionOverwrites.edit(user.id, {
      ViewChannel: allow,
      SendMessages: allow,
      ReadMessageHistory: allow,
    });
    await interaction.reply({
      content: st(lang, allow ? 'tick.added' : 'tick.removed', [user.toString()]),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'list') {
    const status = (interaction.options.getString('status') ?? 'open') as 'open' | 'closed';
    const rows = ctx.systems.listTickets(guild.id, status).slice(0, 15);
    await interaction.reply({
      embeds: [
        panelEmbed({
          lang,
          title: st(lang, 'tick.list'),
          description: rows.length
            ? rows
                .map(
                  (ticket) =>
                    `\`${ticket.id}\` <#${ticket.channelId}> · <@${ticket.userId}> · ${ticket.status}${ticket.claimedBy ? ` · <@${ticket.claimedBy}>` : ''}`,
                )
                .join('\n')
            : st(lang, 'tick.none'),
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'rename') {
    const ticket = ctx.systems.ticketByChannel(interaction.channelId);
    const channel = interaction.channel as TextChannel | null;
    if (!ticket || !channel) {
      await interaction.reply({ content: st(lang, 'tick.not-ticket'), flags: MessageFlags.Ephemeral });
      return;
    }
    const name = interaction.options.getString('name', true).toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 90);
    await channel.setName(name).catch(() => undefined);
    await interaction.reply({ content: st(lang, 'tick.rename'), flags: MessageFlags.Ephemeral });
    return;
  }

  await interaction.reply({ content: st(lang, 'error', [sub]), flags: MessageFlags.Ephemeral });
}

export async function handleTicketOpen(interaction: ButtonInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const cfg = ctx.systems.getGuild(guild.id);
  if (!cfg.tickets.enabled) {
    await interaction.reply({ content: st(lang, 'tick.disabled'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (cfg.tickets.maxPerMember > 0) {
    const open = ctx.systems.openTicketsFor(guild.id, interaction.user.id);
    if (open >= cfg.tickets.maxPerMember) {
      const existing = ctx.systems.listTickets(guild.id).find((ticket) => ticket.userId === interaction.user.id && ticket.status !== 'closed');
      await interaction.reply({
        content: st(lang, 'tick.limit', [existing ? `<#${existing.channelId}>` : '—']),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
  }
  const modal = new ModalBuilder()
    .setCustomId(TICKET_MODAL)
    .setTitle(st(lang, 'tick.panel-title'))
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId('subject')
          .setLabel(st(lang, 'tick.subject'))
          .setStyle(TextInputStyle.Short)
          .setMaxLength(120)
          .setRequired(true),
      ),
    );
  await interaction.showModal(modal);
}

export async function handleTicketModal(interaction: ModalSubmitInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const cfg = ctx.systems.getGuild(guild.id);
  const subject = interaction.fields.getTextInputValue('subject').slice(0, 120);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const ticket = await createTicket(guild, interaction.user.id, interaction.user.tag, subject, ctx, lang);
  if (!ticket) {
    await interaction.editReply({ content: st(lang, 'tick.setup-needed') });
    return;
  }
  await interaction.editReply({ content: st(lang, 'tick.opened', [`<#${ticket.channelId}>`]) });
  void cfg;
}

export async function createTicket(
  guild: Guild,
  userId: string,
  userTag: string,
  subject: string,
  ctx: SystemsContext,
  lang: Lang,
): Promise<{ id: string; channelId: string } | null> {
  const cfg = ctx.systems.getGuild(guild.id);
  if (!cfg.tickets.categoryId) return null;
  const number = ctx.systems.nextTicketNumber(guild.id);
  const id = `T-${String(number).padStart(4, '0')}`;
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: userId,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles],
    },
  ];
  if (cfg.tickets.supportRoleId) {
    overwrites.push({
      id: cfg.tickets.supportRoleId,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
    });
  }
  const channel = await guild.channels
    .create({
      name: ticketChannelName(cfg.tickets.nameFormat, number, userTag.split('#')[0] ?? 'member', subject),
      type: ChannelType.GuildText,
      parent: cfg.tickets.categoryId,
      topic: `${id} · ${userTag} · ${subject}`,
      permissionOverwrites: overwrites,
    })
    .catch(() => null);
  if (!channel) return null;
  ctx.systems.addTicket({
    id,
    guildId: guild.id,
    channelId: channel.id,
    userId,
    userTag,
    subject,
    status: 'open',
    claimedBy: null,
    claimedByTag: null,
    createdAt: new Date().toISOString(),
    closedAt: null,
    closedByTag: null,
    messages: 0,
    rating: null,
  });
  await channel.send({
    content: cfg.tickets.supportRoleId ? `<@&${cfg.tickets.supportRoleId}>` : undefined,
    embeds: [
      panelEmbed({
        lang,
        title: `${id} · ${subject}`,
        description: (cfg.tickets.openMessage ?? '').trim()
          ? cfg.tickets.openMessage.replace(/\{user\}/g, `<@${userId}>`).replace(/\{subject\}/g, subject).slice(0, 2000)
          : st(lang, 'tick.intro', [`<@${userId}>`, subject]),
        footer: `${guild.name} · ${id}`,
      }),
    ],
    components: [ticketRow(lang, false)],
    allowedMentions: cfg.tickets.supportRoleId ? { roles: [cfg.tickets.supportRoleId] } : { parse: [] },
  });
  return { id, channelId: channel.id };
}

export async function closeTicket(
  guild: Guild,
  ticketId: string,
  ctx: SystemsContext,
  lang: Lang,
  byTag: string,
): Promise<void> {
  const ticket = ctx.systems.getTicket(guild.id, ticketId);
  if (!ticket) return;
  const cfg = ctx.systems.getGuild(guild.id);
  const channel = guild.channels.cache.get(ticket.channelId) as TextChannel | null;
  let transcriptPath: string | null = null;
  let transcriptFile: string | null = null;
  if (channel) {
    const lines = await collectLines(channel);
    const meta = {
      id: ticket.id,
      subject: ticket.subject,
      userTag: ticket.userTag,
      guildName: guild.name,
      claimedByTag: ticket.claimedByTag,
      createdAt: ticket.createdAt,
      closedAt: new Date().toISOString(),
      closedByTag: byTag,
    };
    const written = writeTranscript(meta, renderTranscript(meta, lines));
    transcriptPath = written.path;
    transcriptFile = written.file;
    await channel
      .send({
        embeds: [panelEmbed({ lang, title: st(lang, 'tick.closed', [byTag]), description: st(lang, 'tick.closed-note') })],
      })
      .catch(() => undefined);
  }
  ctx.systems.updateTicket(guild.id, ticket.id, {
    status: 'closed',
    closedAt: new Date().toISOString(),
    closedByTag: byTag,
  });
  if (cfg.tickets.logChannelId && transcriptPath && transcriptFile) {
    const logChannel = guild.channels.cache.get(cfg.tickets.logChannelId) as TextChannel | null;
    if (logChannel) {
      /* The transcript is private member data: it only goes out when the log
         room is staff-only. A room every member can read would hand the whole
         conversation to them, so there we post the summary alone. */
      const staffOnly = isStaffOnly(logChannel, guild);
      const head = `**${ticket.id}** · ${ticket.userTag} · ${ticket.subject} · اتقفلت بواسطة ${byTag}`;
      if (staffOnly) {
        const file = new AttachmentBuilder(transcriptPath, { name: transcriptFile });
        const link = `${config.baseUrl}/app/${guild.id}/transcripts/${transcriptFile}`;
        await logChannel.send({ content: `${head}\nنسخة التذكرة: ${link}`, files: [file] }).catch(() => undefined);
      } else {
        log.warn('transcript withheld: log channel is visible to members', {
          guild: guild.id,
          channel: logChannel.id,
          ticket: ticket.id,
        });
        await logChannel
          .send({
            content: `${head}\nنسخة التذكرة محفوظة في الداشبورد لمديري السيرفر فقط (روم اللوج ظاهر للأعضاء).`,
          })
          .catch(() => undefined);
      }
    }
  }
  if (channel) setTimeout(() => void channel.delete('Ticket closed').catch(() => undefined), 5000);
}

export async function handleTicketCloseButton(interaction: ButtonInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const ticket = ctx.systems.ticketByChannel(interaction.channelId);
  if (!ticket) {
    await interaction.reply({ content: st(lang, 'tick.not-ticket'), flags: MessageFlags.Ephemeral });
    return;
  }
  const isStaff = interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels);
  if (!isStaff && ticket.userId !== interaction.user.id) {
    await interaction.reply({ content: st(lang, 'no-permission', [label(lang, 'Manage Channels', 'إدارة الرومات')]), flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferReply();
  await closeTicket(guild, ticket.id, ctx, lang, interaction.user.tag);
}

export async function handleTicketClaimButton(interaction: ButtonInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const ticket = ctx.systems.ticketByChannel(interaction.channelId);
  if (!ticket) {
    await interaction.reply({ content: st(lang, 'tick.not-ticket'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (ticket.claimedBy) {
    await interaction.reply({ content: st(lang, 'tick.claimed-already', [`<@${ticket.claimedBy}>`]), flags: MessageFlags.Ephemeral });
    return;
  }
  ctx.systems.updateTicket(guild.id, ticket.id, {
    status: 'claimed',
    claimedBy: interaction.user.id,
    claimedByTag: interaction.user.tag,
  });
  await interaction.reply({ content: st(lang, 'tick.claimed', [interaction.user.toString()]) });
  await interaction.message.edit({ components: [ticketRow(lang, true)] }).catch(() => undefined);
}
