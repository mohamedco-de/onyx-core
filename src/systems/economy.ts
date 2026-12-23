import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type Message,
} from 'discord.js';
import type { Lang } from '../i18n';
import type { SystemsContext } from './context';
import { bar, panelEmbed, xpNeeded, label } from './cards';
import { money, st, duration } from './lang';
import { em, emojiRef } from './emojis';

const HOUR = 60 * 60 * 1000;
const MIN = 60 * 1000;

const JOBS: Array<{ en: string; ar: string }> = [
  { en: 'You fixed a broken dashboard for a client.', ar: 'صلّحت داشبورد معطّل لعميل.' },
  { en: 'You shipped a small feature and got paid.', ar: 'سلّمت ميزة صغيرة واتعوّضت عليها.' },
  { en: 'You reviewed pull requests all afternoon.', ar: 'راجعت بول ريكوستات طول العصر.' },
  { en: 'You set up a Discord server for someone.', ar: 'ظبّطت سيرفر ديسكورد لواحد.' },
  { en: 'You hunted a bug that only showed up in production.', ar: 'لقيت بَق يطلع بس على السيرفر.' },
  { en: 'You wrote documentation nobody asked for, and it paid.', ar: 'كتبت توثيق محد طلبه، ودفعوا عليه.' },
  { en: 'You drew a logo for a friend.', ar: 'صممت لوغو لصاحبك.' },
  { en: 'You streamed a coding session.', ar: 'بثثت جلسة برمجة.' },
];

const langOf = (ctx: SystemsContext, guildId: string): Lang => ctx.store.getGuild(guildId)?.locale ?? 'en';
const rand = (min: number, max: number): number => Math.floor(Math.random() * (max - min + 1)) + min;

function topRows(rows: Array<{ tag: string; value: string }>, lang: Lang): string {
  if (!rows.length) return st(lang, 'top.empty');
  return rows.map((row, index) => st(lang, 'top.line', [index + 1, row.tag, row.value])).join('\n');
}

export function economyRows(lang: Lang): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('onyx:eco:daily').setLabel(label(lang, 'Daily', 'اليومي')).setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('onyx:eco:work').setLabel(label(lang, 'Work', 'اشتغل')).setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('onyx:eco:top').setLabel(label(lang, 'Leaderboard', 'المتصدرين')).setStyle(ButtonStyle.Secondary),
  );
}

export async function handleEconomy(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const cfg = ctx.systems.getGuild(guild.id);
  const eco = cfg.economy;
  const sub = interaction.options.getSubcommand(true);
  const money_ = (amount: number): string => money(lang, eco.currency, amount);

  if (sub !== 'admin' && !eco.enabled) {
    await interaction.reply({ content: st(lang, 'eco.disabled'), flags: MessageFlags.Ephemeral });
    return;
  }

  switch (sub) {
    case 'balance': {
      const target = interaction.options.getUser('user') ?? interaction.user;
      const profile = ctx.systems.profile(guild.id, target.id, target.tag);
      await interaction.reply({
        content: st(lang, target.id === interaction.user.id ? 'eco.balance' : 'eco.balance-other', [target.toString(), money_(profile.balance + profile.bank)]),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    case 'daily': {
      const profile = ctx.systems.profile(guild.id, interaction.user.id, interaction.user.tag);
      const last = profile.lastDaily ? new Date(profile.lastDaily).getTime() : 0;
      const wait = eco.daily.hours * HOUR - (Date.now() - last);
      if (last && wait > 0) {
        await interaction.reply({ content: st(lang, 'eco.daily-wait', [duration(wait, lang)]), flags: MessageFlags.Ephemeral });
        return;
      }
      const keptStreak = last && Date.now() - last < 48 * HOUR;
      profile.streak = keptStreak ? profile.streak + 1 : 1;
      const bonus = Math.min(eco.daily.streakMax, (profile.streak - 1) * eco.daily.streakStep);
      const total = eco.daily.amount + bonus;
      profile.lastDaily = new Date().toISOString();
      ctx.systems.adjust(guild.id, interaction.user.id, interaction.user.tag, total);
      const updated = ctx.systems.profile(guild.id, interaction.user.id, interaction.user.tag);
      await interaction.reply({
        content: st(lang, 'eco.daily-ok', [
          money_(total),
          bonus ? st(lang, 'eco.daily-streak', [money_(bonus)]) : '',
          profile.streak,
          money_(updated.balance),
        ]),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    case 'work': {
      const profile = ctx.systems.profile(guild.id, interaction.user.id, interaction.user.tag);
      const last = profile.lastWork ? new Date(profile.lastWork).getTime() : 0;
      const wait = eco.work.minutes * MIN - (Date.now() - last);
      if (last && wait > 0) {
        await interaction.reply({ content: st(lang, 'eco.work-wait', [duration(wait, lang)]), flags: MessageFlags.Ephemeral });
        return;
      }
      const pay = rand(eco.work.min, eco.work.max);
      profile.lastWork = new Date().toISOString();
      ctx.systems.adjust(guild.id, interaction.user.id, interaction.user.tag, pay);
      ctx.systems.addXp(guild.id, interaction.user.id, interaction.user.tag, 8);
      const updated = ctx.systems.profile(guild.id, interaction.user.id, interaction.user.tag);
      const job = JOBS[rand(0, JOBS.length - 1)];
      await interaction.reply({
        content: st(lang, 'eco.work-ok', [job[lang], money_(pay), money_(updated.balance)]),
      });
      return;
    }
    case 'pay': {
      if (!eco.transfer.enabled) {
        await interaction.reply({ content: st(lang, 'eco.pay-off'), flags: MessageFlags.Ephemeral });
        return;
      }
      const target = interaction.options.getUser('user', true);
      const amount = interaction.options.getInteger('amount', true);
      if (target.id === interaction.user.id) {
        await interaction.reply({ content: st(lang, 'eco.pay-self'), flags: MessageFlags.Ephemeral });
        return;
      }
      if (amount < eco.transfer.min) {
        await interaction.reply({ content: st(lang, 'eco.pay-min', [money_(eco.transfer.min)]), flags: MessageFlags.Ephemeral });
        return;
      }
      const tax = Math.round((amount * eco.transfer.taxPercent) / 100);
      const debit = ctx.systems.adjust(guild.id, interaction.user.id, interaction.user.tag, -amount);
      if (!debit.ok) {
        await interaction.reply({ content: st(lang, 'eco.pay-broke'), flags: MessageFlags.Ephemeral });
        return;
      }
      ctx.systems.adjust(guild.id, target.id, target.tag, amount - tax);
      await interaction.reply({
        content: st(lang, 'eco.pay-ok', [money_(amount - tax), target.toString(), tax ? st(lang, 'eco.pay-tax', [money_(tax)]) : '']),
      });
      return;
    }
    case 'top': {
      const rows = ctx.systems.top(guild.id, 10).map((profile) => ({
        tag: `<@${profile.userId}>`,
        value: money_(profile.balance + profile.bank),
      }));
      await interaction.reply({
        embeds: [panelEmbed({ lang, title: st(lang, 'eco.top-title'), description: topRows(rows, lang) })],
      });
      return;
    }
    case 'shop': {
      const action = interaction.options.getString('action') ?? 'list';
      if (action === 'list') {
        const rows = eco.shop.length
          ? eco.shop
              .map(
                (item, index) =>
                  `**${index + 1}.** ${label(lang, item.name, item.nameAr)} — ${money_(item.price)}${item.stock === null ? '' : ` · ${item.stock - item.sold} left`}\n\`${item.id}\` ${item.description}`,
              )
              .join('\n')
          : st(lang, 'eco.shop-empty');
        await interaction.reply({ embeds: [panelEmbed({ lang, title: st(lang, 'eco.shop-title'), description: rows })] });
        return;
      }
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply({ content: st(lang, 'no-permission', [label(lang, 'Manage Server', 'إدارة السيرفر')]), flags: MessageFlags.Ephemeral });
        return;
      }
      if (action === 'add') {
        const name = interaction.options.getString('name', true);
        const price = interaction.options.getInteger('price', true);
        const role = interaction.options.getRole('role');
        const stock = interaction.options.getInteger('stock');
        const description = interaction.options.getString('description') ?? '';
        const item = {
          id: `item${eco.shop.length + 1}`,
          name,
          nameAr: name,
          description,
          price,
          roleId: role?.id ?? null,
          stock: stock ?? null,
          sold: 0,
        };
        eco.shop.push(item);
        ctx.systems.patchGuild(guild.id, { economy: { shop: eco.shop } });
        await interaction.reply({ content: st(lang, 'done'), flags: MessageFlags.Ephemeral });
        return;
      }
      if (action === 'remove') {
        const id = interaction.options.getString('id', true);
        eco.shop = eco.shop.filter((item) => item.id !== id);
        ctx.systems.patchGuild(guild.id, { economy: { shop: eco.shop } });
        await interaction.reply({ content: st(lang, 'done'), flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.reply({ content: st(lang, 'error', ['unknown action']), flags: MessageFlags.Ephemeral });
      return;
    }
    case 'buy': {
      const id = interaction.options.getString('id', true);
      const item = eco.shop.find((row) => row.id === id || row.name.toLowerCase() === id.toLowerCase());
      if (!item) {
        await interaction.reply({ content: st(lang, 'eco.buy-missing'), flags: MessageFlags.Ephemeral });
        return;
      }
      if (item.stock !== null && item.sold >= item.stock) {
        await interaction.reply({ content: st(lang, 'eco.buy-stock'), flags: MessageFlags.Ephemeral });
        return;
      }
      const profile = ctx.systems.profile(guild.id, interaction.user.id, interaction.user.tag);
      if (profile.balance < item.price) {
        await interaction.reply({ content: st(lang, 'eco.buy-broke', [money_(item.price - profile.balance)]), flags: MessageFlags.Ephemeral });
        return;
      }
      ctx.systems.adjust(guild.id, interaction.user.id, interaction.user.tag, -item.price);
      profile.inventory.push({ itemId: item.id, name: item.name, at: new Date().toISOString() });
      item.sold += 1;
      ctx.systems.patchGuild(guild.id, { economy: { shop: eco.shop } });
      let roleLine = '';
      if (item.roleId) {
        const member = await guild.members.fetch(interaction.user.id).catch(() => null);
        const role = guild.roles.cache.get(item.roleId);
        if (member && role) {
          await member.roles.add(role, `Onyx Core shop: ${item.name}`).catch(() => undefined);
          roleLine = st(lang, 'eco.buy-role');
        }
      }
      await interaction.reply({
        content: st(lang, 'eco.buy-ok', [label(lang, item.name, item.nameAr), money_(item.price), roleLine]),
      });
      return;
    }
    case 'inventory': {
      const profile = ctx.systems.profile(guild.id, interaction.user.id, interaction.user.tag);
      const rows = profile.inventory.length
        ? profile.inventory
            .slice(-15)
            .reverse()
            .map((entry) => `• **${entry.name}** · <t:${Math.floor(new Date(entry.at).getTime() / 1000)}:R>`)
            .join('\n')
        : st(lang, 'eco.inv-empty');
      await interaction.reply({ embeds: [panelEmbed({ lang, title: st(lang, 'eco.inv-title'), description: rows })], flags: MessageFlags.Ephemeral });
      return;
    }
    case 'admin': {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply({ content: st(lang, 'no-permission', [label(lang, 'Manage Server', 'إدارة السيرفر')]), flags: MessageFlags.Ephemeral });
        return;
      }
      const target = interaction.options.getUser('user', true);
      const action = interaction.options.getString('action', true);
      const amount = interaction.options.getInteger('amount', true);
      const profile = ctx.systems.profile(guild.id, target.id, target.tag);
      const before = profile.balance;
      if (action === 'add') ctx.systems.adjust(guild.id, target.id, target.tag, Math.abs(amount));
      else if (action === 'remove') ctx.systems.adjust(guild.id, target.id, target.tag, -Math.abs(amount));
      else profile.balance = Math.abs(amount);
      ctx.systems.save();
      const after = ctx.systems.profile(guild.id, target.id, target.tag).balance;
      await interaction.reply({
        content: st(lang, 'eco.added', [target.toString(), money_(before), money_(after)]),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    default:
      await interaction.reply({ content: st(lang, 'error', [sub]), flags: MessageFlags.Ephemeral });
  }
}

export async function handleProfile(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const eco = ctx.systems.getGuild(guild.id).economy;
  const target = interaction.options.getUser('user') ?? interaction.user;
  const profile = ctx.systems.profile(guild.id, target.id, target.tag);
  const member = await guild.members.fetch(target.id).catch(() => null);
  const needed = xpNeeded(profile.level);
  const embed = panelEmbed({
    lang,
    title: target.tag,
    description: `${bar(profile.xp, needed, 12)}  **${profile.xp}/${needed}**`,
    thumbnail: target.displayAvatarURL({ size: 256 }),
    fields: [
      { name: st(lang, 'prof.balance'), value: money(lang, eco.currency, profile.balance + profile.bank), inline: true },
      { name: st(lang, 'prof.level'), value: `**${profile.level}**`, inline: true },
      { name: st(lang, 'prof.streak'), value: `**${profile.streak}**`, inline: true },
      { name: st(lang, 'prof.earned'), value: money(lang, eco.currency, profile.totalEarned), inline: true },
      { name: label(lang, 'Messages', 'الرسائل'), value: `**${profile.messages}**`, inline: true },
      { name: st(lang, 'prof.verified'), value: profile.verified ? em('check') : '—', inline: true },
      {
        name: st(lang, 'prof.joined'),
        value: member?.joinedAt ? `<t:${Math.floor(member.joinedAt.getTime() / 1000)}:D>` : st(lang, 'unknown'),
        inline: true,
      },
    ],
  });
  await interaction.reply({ embeds: [embed] });
}

export async function handleTop(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const eco = ctx.systems.getGuild(guild.id).economy;
  const kind = interaction.options.getString('type') ?? 'balance';
  const profiles = ctx.systems.listProfiles(guild.id);
  let rows: Array<{ tag: string; value: string }> = [];
  let title = st(lang, 'top.balance');
  if (kind === 'level') {
    title = st(lang, 'top.level');
    rows = profiles
      .sort((a, b) => b.level - a.level || b.xp - a.xp)
      .slice(0, 10)
      .map((profile) => ({ tag: `<@${profile.userId}>`, value: `**${profile.level}** · ${profile.xp} XP` }));
  } else if (kind === 'activity') {
    title = st(lang, 'top.activity');
    rows = profiles
      .sort((a, b) => b.messages - a.messages)
      .slice(0, 10)
      .map((profile) => ({ tag: `<@${profile.userId}>`, value: `**${profile.messages}**` }));
  } else {
    rows = ctx.systems.top(guild.id, 10).map((profile) => ({
      tag: `<@${profile.userId}>`,
      value: money(lang, eco.currency, profile.balance + profile.bank),
    }));
  }
  await interaction.reply({ embeds: [panelEmbed({ lang, title, description: topRows(rows, lang) })] });
}

/** Chat activity: message counter, XP and the coin drop on a cooldown. */
export async function onMessage(message: Message, ctx: SystemsContext): Promise<void> {
  if (!message.inGuild() || message.author.bot) return;
  const guildId = message.guild.id;
  const eco = ctx.systems.getGuild(guildId).economy;
  const profile = ctx.systems.profile(guildId, message.author.id, message.author.tag);
  profile.messages += 1;
  ctx.systems.addXp(guildId, message.author.id, message.author.tag, 3);
  if (!eco.enabled || !eco.chat.enabled) {
    ctx.systems.save();
    return;
  }
  const last = profile.lastChat ? new Date(profile.lastChat).getTime() : 0;
  if (Date.now() - last < eco.chat.seconds * 1000) {
    ctx.systems.save();
    return;
  }
  profile.lastChat = new Date().toISOString();
  ctx.systems.adjust(guildId, message.author.id, message.author.tag, rand(eco.chat.min, eco.chat.max));
}

/** Voice activity: pays per minute in a non-afk voice channel. */
export function onVoiceTick(userId: string, guildId: string, tag: string, ctx: SystemsContext): void {
  const eco = ctx.systems.getGuild(guildId).economy;
  if (!eco.enabled || !eco.voice.enabled || eco.voice.perMinute <= 0) return;
  ctx.systems.adjust(guildId, userId, tag, eco.voice.perMinute);
  ctx.systems.addXp(guildId, userId, tag, 2);
}
