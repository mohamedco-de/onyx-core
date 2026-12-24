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
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type EmbedBuilder,
  type Guild,
  type GuildMember,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
  type TextChannel,
  type UserSelectMenuInteraction,
} from 'discord.js';
import config from '../config';
import type { Lang } from '../i18n';
import type { SystemsContext } from './context';
import type { TicketRecord } from './types';
import { collectLines, renderTranscript, writeTranscript } from './transcript';
import { panelEmbed, label } from './cards';
import { st } from './lang';
import { scoped } from '../logger';

const log = scoped('tickets');

/* A room is safe for transcripts only when the plain member role cannot read it. */
export function isStaffOnly(channel: TextChannel, guild: Guild, supportRoleId?: string | null): boolean {
  return transcriptRoomWatchers(channel, guild, supportRoleId ?? null).length === 0;
}

/** Who can actually read this room, checked role by role and member by member
 *  rather than only through @everyone. Anyone who is not support staff comes
 *  back in the list, and the transcript is withheld while that list is not empty. */
export function transcriptRoomWatchers(channel: TextChannel, guild: Guild, supportRoleId: string | null): string[] {
  const watchers: string[] = [];
  const isStaffRole = (roleId: string): boolean => {
    if (supportRoleId && roleId === supportRoleId) return true;
    const role = guild.roles.cache.get(roleId);
    return Boolean(role?.permissions.has(PermissionFlagsBits.ManageChannels) || role?.permissions.has(PermissionFlagsBits.Administrator));
  };
  for (const [, role] of guild.roles.cache) {
    const view = channel.permissionsFor(role);
    if (!view?.has(PermissionFlagsBits.ViewChannel)) continue;
    if (role.id === guild.id) {
      watchers.push('@everyone');
      continue;
    }
    if (!isStaffRole(role.id)) watchers.push(`role:${role.name}`);
  }
  for (const [, overwrite] of channel.permissionOverwrites.cache) {
    if (!overwrite.allow.has(PermissionFlagsBits.ViewChannel)) continue;
    const member = guild.members.cache.get(overwrite.id);
    if (!member || member.user.bot) continue;
    const staff =
      member.permissions.has(PermissionFlagsBits.ManageChannels) ||
      member.permissions.has(PermissionFlagsBits.Administrator) ||
      (supportRoleId ? member.roles.cache.has(supportRoleId) : false);
    if (!staff) watchers.push(`member:${member.user.tag}`);
  }
  return watchers;
}

export const TICKET_OPEN = 'onyx:ticket:open';
export const TICKET_MODAL = 'onyx:ticket:new';
export const TICKET_CLOSE = 'onyx:ticket:close';
export const TICKET_CLAIM = 'onyx:ticket:claim';
export const TICKET_TOOLS = 'onyx:ticket:tools';
export const TICKET_PRIORITY = 'onyx:ticket:priority';
export const TICKET_MEMBER = 'onyx:ticket:member';
export const TICKET_CONFIRM = 'onyx:ticket:confirm';
export const TICKET_RENAME = 'onyx:ticket:rename';

const langOf = (ctx: SystemsContext, guildId: string): Lang => ctx.store.getGuild(guildId)?.locale ?? 'en';

function panelRow(lang: Lang, labelText?: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(TICKET_OPEN)
      .setLabel((labelText ?? '').trim().slice(0, 80) || st(lang, 'tick.panel-button'))
      .setStyle(ButtonStyle.Primary),
  );
}

export type TicketPriority = 'low' | 'normal' | 'high';

const PRIORITY_COLOR: Record<TicketPriority, number> = {
  high: 0xef4444,
  normal: 0x2563eb,
  low: 0x64748b,
};

const priorityOf = (ticket: TicketRecord): TicketPriority => ticket.priority ?? 'normal';
const shortName = (tag: string | null, fallback: string): string =>
  (tag ?? '').split('#')[0]?.trim() || fallback;

/** The card that sits at the top of every ticket: who opened it, its state,
 *  its priority and who holds it. */
export function ticketCard(lang: Lang, ticket: TicketRecord, guild: Guild, body?: string): EmbedBuilder {
  const priority = priorityOf(ticket);
  const opened = Math.floor(new Date(ticket.createdAt).getTime() / 1000);
  return panelEmbed({
    lang,
    title: `${ticket.id} · ${ticket.subject}`,
    description: body ?? st(lang, 'tick.card-body'),
    color: PRIORITY_COLOR[priority],
    thumbnail: guild.iconURL({ size: 128 }) ?? null,
    fields: [
      { name: st(lang, 'tick.f-owner'), value: `<@${ticket.userId}>`, inline: false },
      { name: st(lang, 'tick.f-status'), value: st(lang, ticket.claimedBy ? 'tick.status-claimed' : 'tick.status-open'), inline: true },
      { name: st(lang, 'tick.f-prio'), value: st(lang, `tick.prio-${priority}`), inline: true },
      { name: st(lang, 'tick.f-claimer'), value: ticket.claimedBy ? `<@${ticket.claimedBy}>` : st(lang, 'tick.no-claimer'), inline: false },
      { name: st(lang, 'tick.f-opened'), value: `<t:${opened}:R>`, inline: false },
    ],
    footer: `${guild.name} · ${ticket.id}`,
  });
}

/** One menu with every support tool, so the room keeps a single control line. */
function toolsRow(lang: Lang, ticket: TicketRecord): ActionRowBuilder<StringSelectMenuBuilder> {
  const claimed = Boolean(ticket.claimedBy);
  const tools: Array<[string, string, string]> = [
    ['priority', 'tick.t-priority', 'tick.t-priority-d'],
    ['add', 'tick.t-add', 'tick.t-add-d'],
    ['remove', 'tick.t-remove', 'tick.t-remove-d'],
    ['transfer', 'tick.t-transfer', 'tick.t-transfer-d'],
    ['rename', 'tick.t-rename', 'tick.t-rename-d'],
    ['ping', 'tick.t-ping', 'tick.t-ping-d'],
    ['transcript', 'tick.t-transcript', 'tick.t-transcript-d'],
    ['close', 'tick.t-close', 'tick.t-close-d'],
    ['delete', 'tick.t-delete', 'tick.t-delete-d'],
  ];
  if (!claimed) tools.unshift(['claim', 'tick.t-claim', 'tick.t-claim-d']);
  const menu = new StringSelectMenuBuilder()
    .setCustomId(TICKET_TOOLS)
    .setPlaceholder(st(lang, 'tick.tools'))
    .addOptions(
      tools.map(([value, name, hint]) =>
        new StringSelectMenuOptionBuilder().setValue(value).setLabel(st(lang, name).slice(0, 100)).setDescription(st(lang, hint).slice(0, 100)),
      ),
    );
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
}

function ticketRow(lang: Lang, ticket: TicketRecord): ActionRowBuilder<ButtonBuilder> {
  const claimed = Boolean(ticket.claimedBy);
  const claim = new ButtonBuilder()
    .setCustomId(TICKET_CLAIM)
    .setStyle(claimed ? ButtonStyle.Success : ButtonStyle.Primary)
    .setLabel(
      claimed
        ? st(lang, 'tick.claim-btn-done', [shortName(ticket.claimedByTag, ticket.claimedByTag ?? 'staff')]).slice(0, 80)
        : st(lang, 'tick.claim-btn'),
    )
    .setDisabled(claimed);
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    claim,
    new ButtonBuilder().setCustomId(TICKET_CLOSE).setLabel(label(lang, 'Close', 'إغلاق')).setStyle(ButtonStyle.Danger),
  );
}

function isStaffMember(interaction: ButtonInteraction | StringSelectMenuInteraction | UserSelectMenuInteraction, ctx: SystemsContext, guildId: string): boolean {
  if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) return true;
  const roleId = ctx.systems.getGuild(guildId).tickets.supportRoleId;
  if (!roleId) return false;
  const roles = (interaction.member as GuildMember | null)?.roles;
  if (!roles) return false;
  return Array.isArray(roles) ? roles.includes(roleId) : roles.cache.has(roleId);
}

/** The opening words of the ticket: the owner's own message when set. */
function ticketIntro(ctx: SystemsContext, guild: Guild, ticket: TicketRecord, lang: Lang): string {
  const custom = (ctx.systems.getGuild(guild.id).tickets.openMessage ?? '').trim();
  if (custom) {
    return custom.replace(/\{user\}/g, `<@${ticket.userId}>`).replace(/\{subject\}/g, ticket.subject).slice(0, 2000);
  }
  return st(lang, 'tick.intro', [`<@${ticket.userId}>`, ticket.subject]);
}

/** Redraw the card and the control line after any change to the ticket. */
async function refreshCard(guild: Guild, ticket: TicketRecord, lang: Lang, ctx: SystemsContext): Promise<void> {
  const channel = guild.channels.cache.get(ticket.channelId) as TextChannel | null;
  if (!channel) return;
  let messageId = ticket.cardMessageId ?? null;
  if (!messageId) {
    /* the card id lives on the record, but a ticket made outside the running
       process may not carry it: find the bot's own card in the room instead */
    const recent = await channel.messages.fetch({ limit: 20 }).catch(() => null);
    const found = recent?.find(
      (m) => m.author.id === channel.client.user?.id && m.components.length > 0 && m.embeds.some((e) => e.footer?.text?.includes(ticket.id)),
    );
    if (!found) return;
    messageId = found.id;
    ctx.systems.updateTicket(guild.id, ticket.id, { cardMessageId: messageId });
  }
  const message = await channel.messages.fetch(messageId).catch(() => null);
  if (!message) return;
  await message
    .edit({
      embeds: [ticketCard(lang, ticket, guild, ticketIntro(ctx, guild, ticket, lang))],
      components: [toolsRow(lang, ticket), ticketRow(lang, ticket)],
    })
    .catch(() => undefined);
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
  const record: TicketRecord = {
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
    priority: 'normal',
    cardMessageId: null,
  };
  ctx.systems.addTicket(record);
  const card = await channel
    .send({
      content: cfg.tickets.supportRoleId ? `<@&${cfg.tickets.supportRoleId}>` : undefined,
      embeds: [ticketCard(lang, record, guild, ticketIntro(ctx, guild, record, lang))],
      components: [toolsRow(lang, record), ticketRow(lang, record)],
      allowedMentions: cfg.tickets.supportRoleId ? { roles: [cfg.tickets.supportRoleId], users: [userId] } : { users: [userId] },
    })
    .catch(() => null);
  if (card) ctx.systems.updateTicket(guild.id, id, { cardMessageId: card.id });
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
      const watchers = transcriptRoomWatchers(logChannel, guild, cfg.tickets.supportRoleId);
      const staffOnly = watchers.length === 0;
      const head = `**${ticket.id}** · ${ticket.userTag} · ${ticket.subject} · اتقفلت بواسطة ${byTag}`;
      if (staffOnly) {
        const file = new AttachmentBuilder(transcriptPath, { name: transcriptFile });
        const link = `${config.baseUrl}/app/${guild.id}/transcripts/${transcriptFile}`;
        await logChannel.send({ content: `${head}\nنسخة التذكرة: ${link}`, files: [file] }).catch(() => undefined);
      } else {
        log.warn('transcript withheld: log channel is readable beyond the support team', {
          guild: guild.id,
          channel: logChannel.id,
          ticket: ticket.id,
          watchers,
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

/** Claiming puts a name on the ticket, locks the button and leaves a line in
 *  the room so the team can see who took the case and when. */
async function claimTicket(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  ctx: SystemsContext,
  guild: Guild,
  lang: Lang,
  ticket: TicketRecord,
): Promise<void> {
  if (ticket.claimedBy) {
    await interaction.reply({ content: st(lang, 'tick.claimed-already', [`<@${ticket.claimedBy}>`]), flags: MessageFlags.Ephemeral });
    return;
  }
  const display = (interaction.member as GuildMember | null)?.displayName ?? interaction.user.username;
  const updated = ctx.systems.updateTicket(guild.id, ticket.id, {
    status: 'claimed',
    claimedBy: interaction.user.id,
    claimedByTag: display,
  });
  await interaction.reply({ content: st(lang, 'tick.claimed', [interaction.user.toString()]), flags: MessageFlags.Ephemeral });
  if (updated) await refreshCard(guild, updated, lang, ctx);
  const channel = guild.channels.cache.get(ticket.channelId) as TextChannel | null;
  if (channel) {
    await channel
      .send({
        embeds: [
          panelEmbed({
            lang,
            title: st(lang, 'tick.claim-log', [interaction.user.tag]),
            description: `<@${interaction.user.id}> · <t:${Math.floor(Date.now() / 1000)}:t>`,
            color: 0x22c55e,
          }),
        ],
        allowedMentions: { parse: [] },
      })
      .catch(() => undefined);
  }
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
  if (!isStaffMember(interaction, ctx, guild.id)) {
    await interaction.reply({ content: st(lang, 'tick.staff-only'), flags: MessageFlags.Ephemeral });
    return;
  }
  await claimTicket(interaction, ctx, guild, lang, ticket);
}

/* ------------------------------------------------------------ support tools */

const PRIORITIES: TicketPriority[] = ['high', 'normal', 'low'];

function priorityRow(lang: Lang, ticketId: string): ActionRowBuilder<StringSelectMenuBuilder> {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`${TICKET_PRIORITY}:${ticketId}`)
      .setPlaceholder(st(lang, 'tick.t-priority'))
      .addOptions(
        PRIORITIES.map((value) =>
          new StringSelectMenuOptionBuilder().setValue(value).setLabel(st(lang, `tick.prio-${value}`)),
        ),
      ),
  );
}

function memberRow(lang: Lang, action: string, ticketId: string): ActionRowBuilder<UserSelectMenuBuilder> {
  return new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
    new UserSelectMenuBuilder()
      .setCustomId(`${TICKET_MEMBER}:${action}:${ticketId}`)
      .setPlaceholder(st(lang, 'tick.member-title'))
      .setMinValues(1)
      .setMaxValues(1),
  );
}

function confirmRow(lang: Lang, action: string, ticketId: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`${TICKET_CONFIRM}:${action}:${ticketId}`).setLabel(st(lang, 'tick.confirm-yes')).setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`${TICKET_CONFIRM}:cancel:${ticketId}`).setLabel(st(lang, 'tick.confirm-no')).setStyle(ButtonStyle.Secondary),
  );
}

export async function handleTicketTools(
  interaction: StringSelectMenuInteraction,
  ctx: SystemsContext,
): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const ticket = ctx.systems.ticketByChannel(interaction.channelId);
  if (!ticket) {
    await interaction.reply({ content: st(lang, 'tick.not-ticket'), flags: MessageFlags.Ephemeral });
    return;
  }
  const action = interaction.values[0] ?? '';
  const staff = isStaffMember(interaction, ctx, guild.id);
  if (!staff && !(action === 'ping' && ticket.userId === interaction.user.id)) {
    await interaction.reply({ content: st(lang, 'tick.staff-only'), flags: MessageFlags.Ephemeral });
    return;
  }
  const channel = interaction.channel as TextChannel | null;

  switch (action) {
    case 'claim':
      await claimTicket(interaction, ctx, guild, lang, ticket);
      return;
    case 'priority':
      await interaction.reply({ content: st(lang, 'tick.prio-title', [ticket.id]), components: [priorityRow(lang, ticket.id)], flags: MessageFlags.Ephemeral });
      return;
    case 'add':
    case 'remove':
    case 'transfer':
      await interaction.reply({ content: st(lang, 'tick.member-title'), components: [memberRow(lang, action, ticket.id)], flags: MessageFlags.Ephemeral });
      return;
    case 'rename': {
      const modal = new ModalBuilder()
        .setCustomId(`${TICKET_RENAME}:${ticket.id}`)
        .setTitle(st(lang, 'tick.rename-title'))
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
              .setCustomId('name')
              .setLabel(st(lang, 'tick.rename-label'))
              .setStyle(TextInputStyle.Short)
              .setMaxLength(90)
              .setRequired(true),
          ),
        );
      await interaction.showModal(modal);
      return;
    }
    case 'ping':
      await interaction.reply({ content: st(lang, 'tick.ping-sent', [`<@${ticket.userId}>`]), flags: MessageFlags.Ephemeral });
      if (channel) {
        await channel
          .send({ content: st(lang, 'tick.ping-msg', [`<@${ticket.userId}>`]), allowedMentions: { users: [ticket.userId] } })
          .catch(() => undefined);
      }
      return;
    case 'transcript': {
      if (!channel) return;
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const lines = await collectLines(channel);
      const meta = {
        id: ticket.id,
        subject: ticket.subject,
        userTag: ticket.userTag,
        guildName: guild.name,
        claimedByTag: ticket.claimedByTag,
        createdAt: ticket.createdAt,
        closedAt: new Date().toISOString(),
        closedByTag: interaction.user.tag,
      };
      const written = writeTranscript(meta, renderTranscript(meta, lines));
      await interaction.editReply({ files: [new AttachmentBuilder(written.path, { name: written.file })] }).catch(() => undefined);
      return;
    }
    case 'close':
      await interaction.reply({ content: st(lang, 'tick.confirm-close', [ticket.id]), components: [confirmRow(lang, 'close', ticket.id)], flags: MessageFlags.Ephemeral });
      return;
    case 'delete':
      await interaction.reply({ content: st(lang, 'tick.confirm-delete', [ticket.id]), components: [confirmRow(lang, 'delete', ticket.id)], flags: MessageFlags.Ephemeral });
      return;
    default:
      return;
  }
}

export async function handleTicketPriorityMenu(interaction: StringSelectMenuInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const ticketId = interaction.customId.split(':')[3] ?? '';
  const ticket = ctx.systems.getTicket(guild.id, ticketId);
  const value = (interaction.values[0] ?? 'normal') as TicketPriority;
  if (!ticket || !PRIORITIES.includes(value)) {
    await interaction.reply({ content: st(lang, 'tick.not-ticket'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (!isStaffMember(interaction, ctx, guild.id)) {
    await interaction.reply({ content: st(lang, 'tick.staff-only'), flags: MessageFlags.Ephemeral });
    return;
  }
  const updated = ctx.systems.updateTicket(guild.id, ticket.id, { priority: value });
  await interaction.update({ content: st(lang, 'tick.prio-set', [st(lang, `tick.prio-${value}`)]), components: [] }).catch(() => undefined);
  if (updated) await refreshCard(guild, updated, lang, ctx);
}

export async function handleTicketMemberSelect(interaction: UserSelectMenuInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const [, , action, ticketId] = interaction.customId.split(':');
  const ticket = ticketId ? ctx.systems.getTicket(guild.id, ticketId) : null;
  const channel = guild.channels.cache.get(ticket?.channelId ?? interaction.channelId) as TextChannel | null;
  if (!ticket || !channel) {
    await interaction.reply({ content: st(lang, 'tick.not-ticket'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (!isStaffMember(interaction, ctx, guild.id)) {
    await interaction.reply({ content: st(lang, 'tick.staff-only'), flags: MessageFlags.Ephemeral });
    return;
  }
  const userId = interaction.values[0] ?? '';
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) {
    await interaction.reply({ content: st(lang, 'user-not-found'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (action === 'add') {
    await channel.permissionOverwrites
      .edit(member.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true })
      .catch(() => undefined);
    await interaction.update({ content: st(lang, 'tick.added', [member.toString()]), components: [] }).catch(() => undefined);
    return;
  }
  if (action === 'remove') {
    await channel.permissionOverwrites
      .edit(member.id, { ViewChannel: false, SendMessages: false, ReadMessageHistory: false, AttachFiles: false })
      .catch(() => undefined);
    await interaction.update({ content: st(lang, 'tick.removed', [member.toString()]), components: [] }).catch(() => undefined);
    return;
  }
  if (action === 'transfer') {
    const updated = ctx.systems.updateTicket(guild.id, ticket.id, {
      status: 'claimed',
      claimedBy: member.id,
      claimedByTag: member.displayName,
    });
    await channel.permissionOverwrites
      .edit(member.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true })
      .catch(() => undefined);
    await interaction.update({ content: st(lang, 'tick.transfer-done', [member.toString()]), components: [] }).catch(() => undefined);
    if (updated) await refreshCard(guild, updated, lang, ctx);
  }
}

export async function handleTicketConfirm(interaction: ButtonInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const [, , action, ticketId] = interaction.customId.split(':');
  const ticket = ticketId ? ctx.systems.getTicket(guild.id, ticketId) : null;
  if (!ticket) {
    await interaction.reply({ content: st(lang, 'tick.not-ticket'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (!isStaffMember(interaction, ctx, guild.id)) {
    await interaction.reply({ content: st(lang, 'tick.staff-only'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (action === 'cancel') {
    await interaction.update({ content: st(lang, 'done'), components: [] }).catch(() => undefined);
    return;
  }
  await interaction.deferUpdate();
  if (action === 'close') {
    await closeTicket(guild, ticket.id, ctx, lang, interaction.user.tag);
    return;
  }
  if (action === 'delete') {
    ctx.systems.updateTicket(guild.id, ticket.id, {
      status: 'closed',
      closedAt: new Date().toISOString(),
      closedByTag: `${interaction.user.tag} (deleted)`,
    });
    const channel = guild.channels.cache.get(ticket.channelId) as TextChannel | null;
    await channel?.delete('Ticket deleted').catch(() => undefined);
  }
}

export async function handleTicketRenameModal(interaction: ModalSubmitInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const ticketId = interaction.customId.split(':')[3] ?? '';
  const ticket = ctx.systems.getTicket(guild.id, ticketId);
  const fallbackId = interaction.channelId ?? '';
  const channel = guild.channels.cache.get(ticket?.channelId ?? fallbackId) as TextChannel | null;
  if (!ticket || !channel) {
    await interaction.reply({ content: st(lang, 'tick.not-ticket'), flags: MessageFlags.Ephemeral });
    return;
  }
  const raw = interaction.fields.getTextInputValue('name') ?? '';
  const name = slug(raw, `ticket-${ticket.id}`);
  await channel.setName(name).catch(() => undefined);
  await interaction.reply({ content: st(lang, 'tick.rename'), flags: MessageFlags.Ephemeral });
}
