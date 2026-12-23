import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type TextChannel,
  type VoiceChannel,
  type VoiceState,
} from 'discord.js';
import type { Lang } from '../i18n';
import type { SystemsContext } from './context';
import { panelEmbed, label } from './cards';
import { st } from './lang';
import type { VoiceRoom } from './types';
import { em, emojiRef } from './emojis';

const langOf = (ctx: SystemsContext, guildId: string): Lang => ctx.store.getGuild(guildId)?.locale ?? 'en';

export function voiceRow(lang: Lang, channelId: string, locked: boolean): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`onyx:voice:lock:${channelId}`)
      .setLabel(label(lang, locked ? 'Unlock' : 'Lock', locked ? 'فتح' : 'قفل'))
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`onyx:voice:rename:${channelId}`).setLabel(label(lang, 'Rename', 'تسمية')).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`onyx:voice:limit:${channelId}`).setLabel(label(lang, 'Limit', 'الحد')).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`onyx:voice:claim:${channelId}`).setLabel(label(lang, 'Claim', 'استلام')).setStyle(ButtonStyle.Primary),
  );
}

export async function postVoicePanel(channel: TextChannel, ctx: SystemsContext, lang: Lang): Promise<void> {
  const guild = channel.guild;
  const cfg = ctx.systems.getGuild(guild.id);
  await channel.send({
    embeds: [
      panelEmbed({
        lang,
        title: st(lang, 'voice.hub-panel-title'),
        description: st(lang, 'voice.hub-panel-body', [cfg.voice.hubChannelId ? `<#${cfg.voice.hubChannelId}>` : em('volume_up')]),
        thumbnail: guild.iconURL({ size: 128 }) ?? null,
      }),
    ],
  });
  cfg.voice.panelChannelId = channel.id;
  cfg.voice.enabled = true;
  ctx.systems.patchGuild(guild.id, { voice: cfg.voice });
}

export async function handleVoice(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const cfg = ctx.systems.getGuild(guild.id);
  const sub = interaction.options.getSubcommand(true);

  if (sub === 'setup') {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: st(lang, 'no-permission', [label(lang, 'Manage Server', 'إدارة السيرفر')]), flags: MessageFlags.Ephemeral });
      return;
    }
    const hub = interaction.options.getChannel('hub');
    const category = interaction.options.getChannel('category');
    const panelChannel = interaction.options.getChannel('panel_channel');
    const template = interaction.options.getString('name');
    const limit = interaction.options.getInteger('limit');
    const maxRooms = interaction.options.getInteger('max_rooms');
    if (hub) cfg.voice.hubChannelId = hub.id;
    if (category) cfg.voice.categoryId = category.id;
    if (template) cfg.voice.nameTemplate = template;
    if (typeof limit === 'number') cfg.voice.defaultLimit = Math.max(0, limit);
    if (typeof maxRooms === 'number') cfg.voice.maxRoomsPerUser = Math.max(1, maxRooms);
    cfg.voice.enabled = true;
    ctx.systems.patchGuild(guild.id, { voice: cfg.voice });
    if (!cfg.voice.hubChannelId) {
      await interaction.reply({ content: st(lang, 'voice.setup-needed'), flags: MessageFlags.Ephemeral });
      return;
    }
    if (panelChannel && typeof (panelChannel as TextChannel).send === 'function') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await postVoicePanel(panelChannel as TextChannel, ctx, lang);
      await interaction.editReply({ content: st(lang, 'voice.panel-posted', [panelChannel.id]) });
      return;
    }
    await interaction.reply({ content: st(lang, 'done'), flags: MessageFlags.Ephemeral });
    return;
  }

  const room = roomOf(interaction, ctx);
  if (!room) {
    await interaction.reply({ content: st(lang, 'voice.not-in-room'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (room.ownerId !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
    await interaction.reply({ content: st(lang, 'voice.not-owner'), flags: MessageFlags.Ephemeral });
    return;
  }
  const channel = guild.channels.cache.get(room.channelId) as VoiceChannel | undefined;
  if (!channel) {
    await interaction.reply({ content: st(lang, 'voice.not-in-room'), flags: MessageFlags.Ephemeral });
    return;
  }

  if (sub === 'lock' || sub === 'unlock') {
    const locked = sub === 'lock';
    await channel.permissionOverwrites.edit(guild.roles.everyone, { Connect: locked ? false : null });
    ctx.systems.addRoom({ ...room, locked });
    await interaction.reply({ content: st(lang, locked ? 'voice.locked' : 'voice.unlocked'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (sub === 'rename') {
    const name = interaction.options.getString('name', true).slice(0, 90);
    await channel.setName(name).catch(() => undefined);
    ctx.systems.addRoom({ ...room, name });
    await interaction.reply({ content: st(lang, 'voice.renamed'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (sub === 'limit') {
    const limit = interaction.options.getInteger('limit', true);
    if (limit < 0 || limit > 99) {
      await interaction.reply({ content: st(lang, 'voice.limit-bad'), flags: MessageFlags.Ephemeral });
      return;
    }
    await channel.setUserLimit(limit).catch(() => undefined);
    ctx.systems.addRoom({ ...room, limit });
    await interaction.reply({ content: st(lang, 'voice.limit', [limit || '∞']), flags: MessageFlags.Ephemeral });
    return;
  }
  if (sub === 'claim') {
    ctx.systems.addRoom({ ...room, ownerId: interaction.user.id, ownerTag: interaction.user.tag });
    await interaction.reply({ content: st(lang, 'voice.claimed'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (sub === 'transfer') {
    const user = interaction.options.getUser('user', true);
    ctx.systems.addRoom({ ...room, ownerId: user.id, ownerTag: user.tag });
    await interaction.reply({ content: st(lang, 'voice.transferred', [user.toString()]), flags: MessageFlags.Ephemeral });
    return;
  }
  if (sub === 'kick') {
    const user = interaction.options.getUser('user', true);
    const member = await guild.members.fetch(user.id).catch(() => null);
    if (member?.voice.channelId === channel.id) await member.voice.disconnect().catch(() => undefined);
    await interaction.reply({ content: st(lang, 'voice.kicked', [user.toString()]), flags: MessageFlags.Ephemeral });
  }
}

function roomOf(interaction: ChatInputCommandInteraction, ctx: SystemsContext): VoiceRoom | null {
  const member = interaction.member;
  const voiceChannelId = member && 'voice' in member ? member.voice.channelId : null;
  if (voiceChannelId) {
    const room = ctx.systems.getRoom(voiceChannelId);
    if (room) return room;
  }
  const owned = interaction.guild ? ctx.systems.roomsOf(interaction.guild.id, interaction.user.id) : [];
  return owned[0] ?? null;
}

async function sendPanel(guild: Guild, room: VoiceRoom, ctx: SystemsContext, lang: Lang): Promise<void> {
  const cfg = ctx.systems.getGuild(guild.id);
  const embed = panelEmbed({
    lang,
    title: st(lang, 'voice.panel-title'),
    description: st(lang, 'voice.panel-body', [`<#${room.channelId}>`, `<@${room.ownerId}>`]),
    thumbnail: guild.iconURL({ size: 128 }) ?? null,
  });
  const row = voiceRow(lang, room.channelId, room.locked);
  if (cfg.voice.panelChannelId) {
    const channel = guild.channels.cache.get(cfg.voice.panelChannelId) as TextChannel | undefined;
    if (channel) {
      const message = await channel.send({ content: `<@${room.ownerId}>`, embeds: [embed], components: [row] }).catch(() => null);
      if (message) {
        ctx.systems.addRoom({ ...room, panelChannelId: channel.id });
        return;
      }
    }
  }
  const member = await guild.members.fetch(room.ownerId).catch(() => null);
  await member?.send({ embeds: [embed], components: [row] }).catch(() => undefined);
}

/** Join-to-create: the hub channel spawns a private room for whoever joins it. */
export async function onVoiceState(oldState: VoiceState, newState: VoiceState, ctx: SystemsContext): Promise<void> {
  const guild = newState.guild;
  const cfg = ctx.systems.getGuild(guild.id);
  const lang = langOf(ctx, guild.id);

  if (cfg.voice.enabled && cfg.voice.hubChannelId && newState.channelId === cfg.voice.hubChannelId && newState.member) {
    const member = newState.member;
    const owned = ctx.systems.roomsOf(guild.id, member.id);
    if (owned.length >= cfg.voice.maxRoomsPerUser) {
      await newState.disconnect().catch(() => undefined);
      return;
    }
    const name = cfg.voice.nameTemplate.replace('{user}', member.user.username).slice(0, 90);
    const channel = await guild.channels
      .create({
        name,
        type: ChannelType.GuildVoice,
        parent: cfg.voice.categoryId ?? newState.channel?.parentId ?? null,
        userLimit: cfg.voice.defaultLimit,
        permissionOverwrites: [
          {
            id: member.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.Connect,
              PermissionFlagsBits.ManageChannels,
              PermissionFlagsBits.MoveMembers,
            ],
          },
        ],
      })
      .catch(() => null);
    if (!channel) return;
    const room: VoiceRoom = {
      channelId: channel.id,
      guildId: guild.id,
      ownerId: member.id,
      ownerTag: member.user.tag,
      createdAt: new Date().toISOString(),
      locked: false,
      limit: cfg.voice.defaultLimit,
      name,
      panelChannelId: null,
    };
    ctx.systems.addRoom(room);
    await member.voice.setChannel(channel).catch(() => undefined);
    await sendPanel(guild, room, ctx, lang);
    return;
  }

  // clean up a room once its last member leaves
  const leftId = oldState.channelId;
  if (leftId && leftId !== newState.channelId) {
    const room = ctx.systems.getRoom(leftId);
    if (room) {
      const channel = guild.channels.cache.get(leftId) as VoiceChannel | undefined;
      if (channel && channel.members.size === 0) {
        ctx.systems.removeRoom(leftId);
        await channel.delete('Temporary voice room empty').catch(() => undefined);
      }
    }
  }
}

export async function handleVoiceButton(interaction: ButtonInteraction, ctx: SystemsContext, action: string, channelId: string): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const room = ctx.systems.getRoom(channelId);
  if (!room) {
    await interaction.reply({ content: st(lang, 'voice.not-in-room'), flags: MessageFlags.Ephemeral });
    return;
  }
  const isOwner = room.ownerId === interaction.user.id;
  if (!isOwner && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
    await interaction.reply({ content: st(lang, 'voice.not-owner'), flags: MessageFlags.Ephemeral });
    return;
  }
  const channel = guild.channels.cache.get(channelId) as VoiceChannel | undefined;
  if (!channel) {
    await interaction.reply({ content: st(lang, 'voice.not-in-room'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (action === 'lock') {
    const locked = !room.locked;
    await channel.permissionOverwrites.edit(guild.roles.everyone, { Connect: locked ? false : null });
    ctx.systems.addRoom({ ...room, locked });
    await interaction.reply({ content: st(lang, locked ? 'voice.locked' : 'voice.unlocked'), flags: MessageFlags.Ephemeral });
    await interaction.message.edit({ components: [voiceRow(lang, channelId, locked)] }).catch(() => undefined);
    return;
  }
  if (action === 'claim') {
    ctx.systems.addRoom({ ...room, ownerId: interaction.user.id, ownerTag: interaction.user.tag });
    await interaction.reply({ content: st(lang, 'voice.claimed'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (action === 'rename') {
    await interaction.showModal({
      title: st(lang, 'voice.panel-title'),
      custom_id: `onyx:voice:renamemodal:${channelId}`,
      components: [
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: 'name',
              label: label(lang, 'New name', 'الاسم الجديد'),
              style: 1,
              max_length: 90,
              required: true,
            },
          ],
        },
      ],
    });
    return;
  }
  if (action === 'limit') {
    await interaction.showModal({
      title: st(lang, 'voice.panel-title'),
      custom_id: `onyx:voice:limitmodal:${channelId}`,
      components: [
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: 'limit',
              label: label(lang, 'Member limit (0 = none)', 'حد الأعضاء (٠ = بلا حد)'),
              style: 1,
              max_length: 2,
              required: true,
            },
          ],
        },
      ],
    });
  }
}

export async function handleVoiceModal(interaction: import('discord.js').ModalSubmitInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const [, , kind, channelId] = interaction.customId.split(':');
  const room = ctx.systems.getRoom(channelId);
  if (!room) {
    await interaction.reply({ content: st(lang, 'voice.not-in-room'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (room.ownerId !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
    await interaction.reply({ content: st(lang, 'voice.not-owner'), flags: MessageFlags.Ephemeral });
    return;
  }
  const channel = guild.channels.cache.get(channelId) as VoiceChannel | undefined;
  if (!channel) {
    await interaction.reply({ content: st(lang, 'voice.not-in-room'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (kind === 'renamemodal') {
    const name = interaction.fields.getTextInputValue('name').slice(0, 90);
    await channel.setName(name).catch(() => undefined);
    ctx.systems.addRoom({ ...room, name });
    await interaction.reply({ content: st(lang, 'voice.renamed'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (kind === 'limitmodal') {
    const limit = Math.max(0, Math.min(99, Number(interaction.fields.getTextInputValue('limit').replace(/\D/g, '')) || 0));
    await channel.setUserLimit(limit).catch(() => undefined);
    ctx.systems.addRoom({ ...room, limit });
    await interaction.reply({ content: st(lang, 'voice.limit', [limit || 0]), flags: MessageFlags.Ephemeral });
  }
}
