import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type TextChannel,
} from 'discord.js';
import type { Lang } from '../i18n';
import type { SystemsContext } from './context';
import { panelEmbed, timeLeft, label } from './cards';
import { st } from './lang';
import type { GiveawayRecord } from './types';
import { em, emojiRef } from './emojis';

const langOf = (ctx: SystemsContext, guildId: string): Lang => ctx.store.getGuild(guildId)?.locale ?? 'en';

function enterRow(lang: Lang, id: string, entries: number): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`onyx:give:enter:${id}`)
      .setLabel(`${st(lang, 'give.button')} · ${entries}`)
      .setStyle(ButtonStyle.Primary)
      .setEmoji(emojiRef('gift')!),
  );
}

export function giveawayEmbed(row: GiveawayRecord, lang: Lang): ReturnType<typeof panelEmbed> {
  return panelEmbed({
    lang,
    title: row.prize,
    description: [
      row.status === 'running' ? `${em('clock')} **${timeLeft(row.endsAt, lang)}**` : `${em('flag')} ${st(lang, 'give.ended')}`,
      '',
      `${em('gift')} ${row.winners} ${label(lang, row.winners === 1 ? 'winner' : 'winners', row.winners === 1 ? 'فائز' : 'فائزين')}`,
      `${em('users')} ${st(lang, 'give.entry-line', [row.entries.length])}`,
      row.winnerIds.length ? st(lang, 'give.winners', [row.winnerIds.map((id) => `<@${id}>`).join(', ')]) : '',
      '',
      st(lang, 'give.host', [`<@${row.hostId}>`]),
    ]
      .filter((line) => line !== '')
      .join('\n'),
    color: row.status === 'running' ? 0x8b5cf6 : 0x64748b,
    footer: `${row.id} · ${label(lang, 'Ends', 'ينتهي')} <t:${Math.floor(new Date(row.endsAt).getTime() / 1000)}:R>`,
  });
}

export async function handleGiveaway(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const sub = interaction.options.getSubcommand(true);

  if (sub === 'create') {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: st(lang, 'no-permission', [label(lang, 'Manage Server', 'إدارة السيرفر')]), flags: MessageFlags.Ephemeral });
      return;
    }
    const prize = interaction.options.getString('prize', true);
    const minutes = interaction.options.getInteger('minutes') ?? ctx.systems.getGuild(guild.id).giveaways.defaultMinutes;
    const winners = interaction.options.getInteger('winners') ?? 1;
    const channel = (interaction.options.getChannel('channel') ?? interaction.channel) as TextChannel | null;
    if (!channel) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const number = ctx.systems.nextGiveawayNumber(guild.id);
    const id = `G-${String(number).padStart(3, '0')}`;
    const endsAt = new Date(Date.now() + minutes * 60000).toISOString();
    const record = ctx.systems.addGiveaway({
      id,
      guildId: guild.id,
      channelId: channel.id,
      messageId: null,
      prize,
      winners: Math.max(1, winners),
      hostId: interaction.user.id,
      hostTag: interaction.user.tag,
      endsAt,
      createdAt: new Date().toISOString(),
      status: 'running',
      entries: [],
      winnerIds: [],
      endedAt: null,
    });
    const message = await channel.send({
      embeds: [giveawayEmbed(record, lang)],
      components: [enterRow(lang, id, 0)],
    });
    ctx.systems.updateGiveaway(guild.id, id, { messageId: message.id });
    await interaction.editReply({ content: st(lang, 'give.created', [prize]) });
    return;
  }

  if (sub === 'end') {
    const id = interaction.options.getString('id', true).toUpperCase();
    const record = ctx.systems.getGiveaway(guild.id, id);
    if (!record) {
      await interaction.reply({ content: st(lang, 'give.none'), flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await finishGiveaway(guild.id, id, ctx, lang, ctx.client);
    await interaction.editReply({ content: st(lang, 'give.ended') });
    return;
  }

  if (sub === 'reroll') {
    const id = interaction.options.getString('id', true).toUpperCase();
    const record = ctx.systems.getGiveaway(guild.id, id);
    if (!record) {
      await interaction.reply({ content: st(lang, 'give.none'), flags: MessageFlags.Ephemeral });
      return;
    }
    const pool = record.entries.filter((entry) => !record.winnerIds.includes(entry));
    if (!pool.length) {
      await interaction.reply({ content: st(lang, 'give.nowinners'), flags: MessageFlags.Ephemeral });
      return;
    }
    const winner = pool[Math.floor(Math.random() * pool.length)];
    ctx.systems.updateGiveaway(guild.id, id, { winnerIds: [winner] });
    const channel = guild.channels.cache.get(record.channelId) as TextChannel | null;
    await channel?.send({ content: st(lang, 'give.rerolled', [`<@${winner}>`]) }).catch(() => undefined);
    await interaction.reply({ content: st(lang, 'give.rerolled', [`<@${winner}>`]), flags: MessageFlags.Ephemeral });
    return;
  }

  if (sub === 'list') {
    const rows = ctx.systems.listGiveaways(guild.id).slice(0, 15);
    await interaction.reply({
      embeds: [
        panelEmbed({
          lang,
          title: st(lang, 'give.list'),
          description: rows.length
            ? rows
                .map(
                  (row) =>
                    `\`${row.id}\` **${row.prize}** · ${row.status} · ${st(lang, 'give.entry-line', [row.entries.length])}`,
                )
                .join('\n')
            : st(lang, 'give.none'),
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
  }
}

export async function handleGiveawayEntry(interaction: ButtonInteraction, ctx: SystemsContext, id: string): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  if (interaction.user.bot) {
    // a bot account is not a participant: its click is ignored entirely
    await interaction.reply({ content: st(lang, 'give.bots-out'), flags: MessageFlags.Ephemeral }).catch(() => undefined);
    return;
  }
  const record = ctx.systems.getGiveaway(guild.id, id);
  if (!record || record.status !== 'running') {
    await interaction.reply({ content: st(lang, 'give.none'), flags: MessageFlags.Ephemeral });
    return;
  }
  const already = record.entries.includes(interaction.user.id);
  const entries = already ? record.entries.filter((entry) => entry !== interaction.user.id) : [...record.entries, interaction.user.id];
  ctx.systems.updateGiveaway(guild.id, id, { entries });
  await interaction.reply({ content: st(lang, already ? 'give.left' : 'give.enter'), flags: MessageFlags.Ephemeral });
  await interaction.message.edit({ components: [enterRow(lang, id, entries.length)] }).catch(() => undefined);
}

export async function finishGiveaway(
  guildId: string,
  id: string,
  ctx: SystemsContext,
  lang: Lang,
  client: { channels: { cache: Map<string, unknown> } },
): Promise<void> {
  const record = ctx.systems.getGiveaway(guildId, id);
  if (!record || record.status !== 'running') return;
  // drop any bot that slipped into the list before this rule existed
  const guildRef = (client as unknown as { guilds?: { cache: Map<string, { members: { cache: Map<string, { user: { bot: boolean } }> } }> } })
    .guilds?.cache.get(guildId);
  const human = record.entries.filter((entry) => {
    const member = guildRef?.members.cache.get(entry);
    return member ? !member.user.bot : true;
  });
  if (human.length !== record.entries.length) {
    ctx.systems.updateGiveaway(guildId, id, { entries: human });
  }
  const pool = [...human];
  const winnerIds: string[] = [];
  while (pool.length && winnerIds.length < record.winners) {
    const index = Math.floor(Math.random() * pool.length);
    winnerIds.push(pool.splice(index, 1)[0]);
  }
  ctx.systems.updateGiveaway(guildId, id, {
    status: 'ended',
    winnerIds,
    endedAt: new Date().toISOString(),
  });
  const channel = client.channels.cache.get(record.channelId) as TextChannel | undefined;
  if (!channel) return;
  const fresh = ctx.systems.getGiveaway(guildId, id)!;
  await channel
    .send({
      content: winnerIds.length
        ? st(lang, 'give.winners', [winnerIds.map((winner) => `<@${winner}>`).join(', ')])
        : st(lang, 'give.nowinners'),
    })
    .catch(() => undefined);
  if (record.messageId) {
    const message = await channel.messages.fetch(record.messageId).catch(() => null);
    await message?.edit({ embeds: [giveawayEmbed(fresh, lang)], components: [] }).catch(() => undefined);
  }
}

/** Re-arm giveaways that were still running when the process last stopped. */
export function startGiveawayLoop(ctx: SystemsContext, onEnd: (row: GiveawayRecord) => void): () => void {
  const tick = (): void => {
    for (const row of ctx.systems.runningGiveaways()) {
      if (new Date(row.endsAt).getTime() <= Date.now()) onEnd(row);
    }
  };
  const timer = setInterval(tick, 15000);
  timer.unref?.();
  tick();
  return () => clearInterval(timer);
}
