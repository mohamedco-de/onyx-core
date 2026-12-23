import {
  ActionRowBuilder,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  GuildScheduledEventEntityType,
  GuildScheduledEventPrivacyLevel,
  GuildScheduledEventStatus,
  ActivityType,
  type ChatInputCommandInteraction,
  type GuildMember,
  type Message,
  type StringSelectMenuInteraction,
  type TextChannel,
} from 'discord.js';
import type { RESTPostAPIChatInputApplicationCommandsJSONBody } from 'discord.js';
import config from '../config';
import type { Lang } from '../i18n';
import type { SystemsContext } from './context';
import { panelEmbed } from './cards';
import { scoped } from '../logger';
import { groupedCommands, PREFIX_COMMANDS, totalCommands } from './registry';
import { renderHelpCard, type HelpGroup } from './help-card';
import { expandVars, renderWelcome } from './welcome';
import { em, emojiRef } from './emojis';

/* Commands added after the systems layer shipped: the moderation follow-ups
   (whois, history), the tools (banner, poll, embed, help), and the settings the
   dashboard already owns but Discord could not reach (prefix, logs, roles,
   protect). Everything here reads or writes the same stores the dashboard uses,
   so a change made in Discord shows up on the site and the other way round. */

const log = scoped('systems');

const t = (lang: Lang, en: string, ar: string): string => (lang === 'ar' ? ar : en);

const langOf = (ctx: SystemsContext, guildId: string): Lang => ctx.store.getGuild(guildId)?.locale ?? 'en';

const stamp = (date: Date | null | undefined): string =>
  date ? `<t:${Math.floor(date.getTime() / 1000)}:F> · <t:${Math.floor(date.getTime() / 1000)}:R>` : '—';

const hex = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const clean = value.replace('#', '').trim();
  return /^[0-9a-fA-F]{6}$/.test(clean) ? `#${clean.toLowerCase()}` : null;
};

const colorOf = (value: string | null): number => {
  const clean = hex(value);
  return clean ? Number.parseInt(clean.slice(1), 16) : 0x2563eb;
};

async function ephemeral(interaction: ChatInputCommandInteraction, body: string): Promise<void> {
  await interaction.reply({ content: body, flags: MessageFlags.Ephemeral });
}

/* ------------------------------------------------------------------ whois */

async function handleWhois(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild!;
  const lang = langOf(ctx, guild.id);
  const user = interaction.options.getUser('user') ?? interaction.user;
  const member = await guild.members.fetch(user.id).catch(() => null);
  if (!member) {
    await ephemeral(interaction, t(lang, 'That member is not in this server.', 'هذا العضو مو في السيرفر.'));
    return;
  }
  const profile = ctx.systems.getProfile(guild.id, user.id);
  const warnings = ctx.systems.listWarnings(guild.id, user.id);
  const cases = ctx.store.listCases({ guildId: guild.id, q: user.id, limit: 100 }).rows;
  const open = cases.filter((record) => record.status === 'open').length;
  const whitelisted = ctx.store.isWhitelisted(guild.id, user.id);
  const roles = member.roles.cache
    .filter((role) => role.id !== guild.id)
    .sort((a, b) => b.position - a.position);
  const top = roles.first();
  const embed = panelEmbed({
    lang,
    title: member.displayName,
    description: `<@${user.id}> · \`${user.id}\`${user.bot ? ' · BOT' : ''}`,
    thumbnail: member.displayAvatarURL({ size: 256 }),
    color: member.displayColor || undefined,
    fields: [
      { name: t(lang, 'Account', 'الحساب'), value: stamp(user.createdAt), inline: true },
      { name: t(lang, 'Joined', 'دخل'), value: stamp(member.joinedAt), inline: true },
      { name: t(lang, 'Top role', 'أعلى رتبة'), value: top ? `<@&${top.id}>` : '—', inline: true },
      {
        name: t(lang, 'Roles', 'الرتب'),
        value: roles.size
          ? `${roles.size} · ${roles.map((role) => `<@&${role.id}>`).slice(0, 10).join(' ')}`
          : t(lang, 'None', 'لا شي'),
      },
      {
        name: t(lang, 'Moderation', 'الإدارة'),
        value: [
          `${t(lang, 'Warnings', 'التحذيرات')}: **${warnings.length}**`,
          `${t(lang, 'Cases', 'الحالات')}: **${cases.length}** (${open} ${t(lang, 'open', 'مفتوحة')})`,
          `${t(lang, 'Whitelisted', 'في القائمة البيضاء')}: **${whitelisted ? t(lang, 'yes', 'نعم') : t(lang, 'no', 'لا')}**`,
        ].join(' · '),
      },
      {
        name: t(lang, 'Activity', 'النشاط'),
        value: profile
          ? `${t(lang, 'Level', 'المستوى')} **${profile.level}** · ${t(lang, 'XP', 'الخبرة')} **${profile.xp}** · ${t(lang, 'Balance', 'الرصيد')} **${profile.balance + profile.bank}**`
          : t(lang, 'No activity recorded yet.', 'ما في نشاط مسجل بعد.'),
      },
      {
        name: t(lang, 'Timed out until', 'التايم أوت لين'),
        value: member.communicationDisabledUntil ? stamp(member.communicationDisabledUntil) : t(lang, 'Not timed out', 'ما عليه تايم أوت'),
        inline: true,
      },
    ],
  });
  if (user.bannerURL()) embed.setImage(user.bannerURL({ size: 1024 })!);
  await interaction.reply({ embeds: [embed] });
}

/* ---------------------------------------------------------------- history */

async function handleHistory(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild!;
  const lang = langOf(ctx, guild.id);
  const user = interaction.options.getUser('user') ?? interaction.user;
  const warnings = ctx.systems.listWarnings(guild.id, user.id).slice(-10).reverse();
  const cases = ctx.store
    .listCases({ guildId: guild.id, q: user.id, limit: 100 })
    .rows.filter((record) => record.targetId === user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 10);
  const lines: string[] = [];
  if (warnings.length) {
    lines.push(`**${t(lang, 'Warnings', 'التحذيرات')}**`);
    for (const warning of warnings) {
      lines.push(`<t:${Math.floor(new Date(warning.at).getTime() / 1000)}:d> · ${warning.reason} · <@${warning.byId}>`);
    }
  }
  if (cases.length) {
    lines.push('', `**${t(lang, 'Cases', 'الحالات')}**`);
    for (const record of cases) {
      lines.push(
        `\`${record.id}\` · <t:${Math.floor(new Date(record.createdAt).getTime() / 1000)}:d> · ${record.action} · ${record.title}`,
      );
    }
  }
  await interaction.reply({
    embeds: [
      panelEmbed({
        lang,
        title: t(lang, `History · ${user.tag}`, `السجل · ${user.tag}`),
        description: lines.length ? lines.join('\n').slice(0, 4000) : t(lang, 'Nothing on record for this member.', 'ما في شي مسجل على هذا العضو.'),
        thumbnail: user.displayAvatarURL({ size: 256 }),
      }),
    ],
  });
}

/* ----------------------------------------------------------------- banner */

async function handleBanner(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild!;
  const lang = langOf(ctx, guild.id);
  const user = interaction.options.getUser('user') ?? interaction.user;
  const fresh = await user.fetch(true).catch(() => user);
  const url = fresh.bannerURL({ size: 1024 });
  if (!url) {
    await ephemeral(interaction, t(lang, `${user.tag} has no profile banner.`, `${user.tag} ما عنده بانر في الملف.`));
    return;
  }
  const accent = fresh.hexAccentColor ? Number.parseInt(fresh.hexAccentColor.slice(1), 16) : 0x2563eb;
  const embed = new EmbedBuilder().setColor(accent).setTitle(fresh.tag).setImage(url);
  if (fresh.hexAccentColor) embed.setFooter({ text: fresh.hexAccentColor });
  await interaction.reply({ embeds: [embed] });
}

/* ------------------------------------------------------------------- poll */

async function handlePoll(interaction: ChatInputCommandInteraction): Promise<void> {
  const channel = (interaction.options.getChannel('channel') ?? interaction.channel) as TextChannel | null;
  if (!channel || !('send' in channel)) {
    await ephemeral(interaction, 'I cannot post a poll in that channel.');
    return;
  }
  const question = interaction.options.getString('question', true);
  const answers = [1, 2, 3, 4, 5]
    .map((index) => interaction.options.getString(`answer${index}`))
    .filter((value): value is string => Boolean(value && value.trim()))
    .map((text) => ({ text: text.slice(0, 55) }));
  const duration = interaction.options.getInteger('hours') ?? 24;
  const multiple = interaction.options.getBoolean('multiple') ?? false;
  await channel.send({
    poll: {
      question: { text: question.slice(0, 300) },
      answers,
      duration,
      allowMultiselect: multiple,
    },
  });
  await ephemeral(interaction, `Poll posted in <#${channel.id}>.`);
}

/* ------------------------------------------------------------------ embed */

async function handleEmbedCommand(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild!;
  const lang = langOf(ctx, guild.id);
  const channel = (interaction.options.getChannel('channel') ?? interaction.channel) as TextChannel | null;
  if (!channel || !('send' in channel)) {
    await ephemeral(interaction, t(lang, 'I cannot post in that channel.', 'ما أقدر أنشر في هذا الروم.'));
    return;
  }
  const embed = new EmbedBuilder()
    .setColor(colorOf(interaction.options.getString('color')))
    .setDescription(interaction.options.getString('body', true).slice(0, 4000));
  const title = interaction.options.getString('title');
  const footer = interaction.options.getString('footer');
  const image = interaction.options.getString('image');
  if (title) embed.setTitle(title.slice(0, 256));
  if (footer) embed.setFooter({ text: footer.slice(0, 2048) });
  if (image) embed.setImage(image);
  await channel.send({ embeds: [embed] });
  await ephemeral(interaction, t(lang, `Card posted in <#${channel.id}>.`, `الكارد اننشر في <#${channel.id}>.`));
}

/* ----------------------------------------------------------------- prefix */

async function handlePrefix(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild!;
  const lang = langOf(ctx, guild.id);
  const value = interaction.options.getString('value');
  const current = ctx.systems.getGuild(guild.id).prefix.value;
  if (value === null) {
    await interaction.reply({
      embeds: [
        panelEmbed({
          lang,
          title: t(lang, 'Text prefix', 'بادئة الأوامر النصية'),
          description: current
            ? [
                `${t(lang, 'Current prefix', 'البادئة الحالية')}: \`${current}\``,
                '',
                `${t(lang, 'These also answer as text', 'هذي تشتغل كنص بعد')}: ${PREFIX_COMMANDS.map((name) => `\`${current}${name}\``).join(' ')}`,
                '',
                t(lang, 'Slash commands work regardless of the prefix.', 'أوامر السلاش تشتغل بغض النظر عن البادئة.'),
              ].join('\n')
            : t(lang, 'The prefix is off; slash commands only.', 'البادئة مطفية؛ أوامر السلاش فقط.'),
        }),
      ],
    });
    return;
  }
  const next = value.trim();
  if (next && !/^[!?$%&*+.\-_/]{1,3}$/.test(next)) {
    await ephemeral(interaction, t(lang, 'Use one to three of these symbols: ! ? $ % & * + . - _ /', 'استخدم من ١ إلى ٣ من هذي الرموز: ! ? $ % & * + . - _ /'));
    return;
  }
  ctx.systems.patchGuild(guild.id, { prefix: { value: next } });
  await interaction.reply({
    embeds: [
      panelEmbed({
        lang,
        title: t(lang, 'Text prefix', 'بادئة الأوامر النصية'),
        description: next
          ? t(lang, `The prefix is now \`${next}\`. Try \`${next}ping\`.`, `البادئة صارت \`${next}\`. جرب \`${next}ping\`.`)
          : t(lang, 'The prefix is off; slash commands only.', 'البادئة مطفية؛ أوامر السلاش فقط.'),
      }),
    ],
  });
}

/* ------------------------------------------------------------------ roles */

async function handleRoles(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild!;
  const lang = langOf(ctx, guild.id);
  const sub = interaction.options.getSubcommand(true);
  const config = ctx.systems.getGuild(guild.id).selfRoles;
  const items = [...config.items];

  if (sub === 'add') {
    const role = interaction.options.getRole('role', true);
    const roleInGuild = guild.roles.cache.get(role.id);
    if (!roleInGuild) {
      await ephemeral(interaction, t(lang, 'That role is not in this server.', 'هذي الرتبة مو في السيرفر.'));
      return;
    }
    const me = guild.members.me;
    if (me && me.roles.highest.position <= roleInGuild.position) {
      await ephemeral(
        interaction,
        t(lang, 'That role sits above mine, so I could never hand it out. Move my role up first.', 'هذي الرتبة فوق رتبتي، فما أقدر أعطيها. ارفع رتبتي أول.'),
      );
      return;
    }
    if (items.some((item) => item.roleId === role.id)) {
      await ephemeral(interaction, t(lang, 'That role is already on the menu.', 'هذي الرتبة موجودة في القائمة.'));
      return;
    }
    if (items.length >= 25) {
      await ephemeral(interaction, t(lang, 'A Discord menu holds 25 roles at most.', 'قائمة ديسكورد تاخذ ٢٥ رتبة كحد أقصى.'));
      return;
    }
    items.push({ roleId: role.id, label: (interaction.options.getString('label') ?? roleInGuild.name).slice(0, 100) });
    ctx.systems.patchGuild(guild.id, { selfRoles: { items } });
    await ephemeral(interaction, t(lang, `Added <@&${role.id}> to the menu.`, `أضفت <@&${role.id}> للقائمة.`));
    return;
  }

  if (sub === 'remove') {
    const role = interaction.options.getRole('role', true);
    const next = items.filter((item) => item.roleId !== role.id);
    if (next.length === items.length) {
      await ephemeral(interaction, t(lang, 'That role is not on the menu.', 'هذي الرتبة مو في القائمة.'));
      return;
    }
    ctx.systems.patchGuild(guild.id, { selfRoles: { items: next } });
    await ephemeral(interaction, t(lang, `Removed <@&${role.id}>.`, `شلت <@&${role.id}>.`));
    return;
  }

  if (sub === 'list') {
    await interaction.reply({
      embeds: [
        panelEmbed({
          lang,
          title: t(lang, 'Self-assign roles', 'الرتب الذاتية'),
          description: items.length
            ? items.map((item) => `<@&${item.roleId}> · ${item.label}`).join('\n')
            : t(lang, 'The menu is empty. Add a role with `/roles add`.', 'القائمة فاضية. أضف رتبة بـ `/roles add`.'),
          footer: config.channelId ? t(lang, `Panel lives in #${config.channelId}`, `البانل في #${config.channelId}`) : undefined,
        }),
      ],
    });
    return;
  }

  // panel
  const channel = (interaction.options.getChannel('channel') ?? interaction.channel) as TextChannel | null;
  if (!channel || !('send' in channel)) {
    await ephemeral(interaction, t(lang, 'I cannot post in that channel.', 'ما أقدر أنشر في هذا الروم.'));
    return;
  }
  if (!items.length) {
    await ephemeral(interaction, t(lang, 'Add at least one role first.', 'أضف رتبة وحدة على الأقل أول.'));
    return;
  }
  const menu = new StringSelectMenuBuilder()
    .setCustomId('onyx:roles:pick')
    .setPlaceholder(t(lang, 'Pick your roles', 'اختر رتبك'))
    .setMinValues(0)
    .setMaxValues(Math.min(items.length, 10))
    .addOptions(items.slice(0, 25).map((item) => ({ label: item.label, value: item.roleId })));
  const message = await channel.send({
    embeds: [
      panelEmbed({
        lang,
        title: t(lang, 'Roles', 'الرتب'),
        description: t(lang, 'Pick a role to take it, pick it again to drop it.', 'اختر رتبة تاخذها، واخترها مرة ثانية تشيلها.'),
      }),
    ],
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
  });
  ctx.systems.patchGuild(guild.id, { selfRoles: { enabled: true, channelId: channel.id, messageId: message.id } });
  await ephemeral(interaction, t(lang, `Menu posted in <#${channel.id}>.`, `القائمة اننشرت في <#${channel.id}>.`));
}

export async function handleRolesSelect(interaction: StringSelectMenuInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const member = interaction.member as GuildMember | null;
  if (!member) return;
  const config = ctx.systems.getGuild(guild.id).selfRoles;
  const allowed = new Set(config.items.map((item) => item.roleId));
  const picked: string[] = [];
  for (const roleId of interaction.values) {
    if (!allowed.has(roleId)) continue;
    const role = guild.roles.cache.get(roleId);
    if (!role) continue;
    if (member.roles.cache.has(roleId)) {
      await member.roles.remove(role, 'self-assign menu').catch(() => null);
      picked.push(`− <@&${roleId}>`);
    } else {
      await member.roles.add(role, 'self-assign menu').catch(() => null);
      picked.push(`+ <@&${roleId}>`);
    }
  }
  await interaction.reply({
    content: picked.length ? picked.join('\n') : t(lang, 'Nothing changed.', 'ما تغير شي.'),
    flags: MessageFlags.Ephemeral,
  });
}

/* ------------------------------------------------------------------- logs */

const LOG_KINDS = ['moderation', 'members', 'messages', 'welcome'] as const;
type LogKind = (typeof LOG_KINDS)[number];

async function handleLogs(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild!;
  const lang = langOf(ctx, guild.id);
  const sub = interaction.options.getSubcommand(true);
  const config = ctx.store.getGuild(guild.id);
  const channels = config?.channels ?? { moderation: null, members: null, messages: null, welcome: null };

  if (sub === 'set') {
    const kind = interaction.options.getString('kind', true) as LogKind;
    const channel = interaction.options.getChannel('channel', true);
    const patch = { channels: { [kind]: channel.id } } as { channels: Record<string, string> };
    ctx.store.upsertGuild(guild.id, patch);
    await interaction.reply({
      embeds: [
        panelEmbed({
          lang,
          title: t(lang, 'Log routing', 'توجيه السجلات'),
          description: t(lang, `${kind} logs now go to <#${channel.id}>.`, `سجلات ${kind} صارت تروح إلى <#${channel.id}>.`),
        }),
      ],
    });
    return;
  }

  const rows = LOG_KINDS.map((kind) => {
    const id = channels[kind as keyof typeof channels];
    return `${t(lang, kind, kind)} · ${id ? `<#${id}>` : t(lang, 'off', 'مطفي')}`;
  });
  await interaction.reply({
    embeds: [
      panelEmbed({
        lang,
        title: t(lang, 'Log routing', 'توجيه السجلات'),
        description: [
          rows.join('\n'),
          '',
          `${t(lang, 'Master channel', 'الروم الرئيسي')}: ${config?.logChannelId ? `<#${config.logChannelId}>` : t(lang, 'not set', 'غير محدد')}`,
        ].join('\n'),
      }),
    ],
  });
}

/* ---------------------------------------------------------------- protect */

async function handleProtect(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild!;
  const lang = langOf(ctx, guild.id);
  const sub = interaction.options.getString('action') ?? 'status';
  const config = ctx.store.ensureGuild(guild.id, { name: guild.name });
  const modules = config.modules;

  if (sub === 'status') {
    const line = (key: keyof typeof modules, extra: string) => {
      const module = modules[key] as { enabled: boolean };
      return `${module.enabled ? em('check') : em('minus')} **${key}** · ${extra}`;
    };
    await interaction.reply({
      embeds: [
        panelEmbed({
          lang,
          title: t(lang, 'Protection', 'الحماية'),
          description: [
            line('antinuke', `${t(lang, 'punishment', 'العقوبة')}: ${modules.antinuke.punishment} · ${t(lang, 'burst', 'الانفجار')}: ${modules.antinuke.burst.count}/${Math.round(modules.antinuke.burst.windowMs / 1000)}s`),
            line('antiraid', `${t(lang, 'joins', 'الدخول')}: ${modules.antiraid.joinRate.count}/${Math.round(modules.antiraid.joinRate.windowMs / 1000)}s · ${t(lang, 'min age', 'أقل عمر')}: ${modules.antiraid.minAccountAgeDays}d · ${t(lang, 'lockdown', 'قفل')}: ${modules.antiraid.lockdown ? t(lang, 'on', 'مفعّل') : t(lang, 'off', 'مطفي')}`),
            line('antispam', `${t(lang, 'rate', 'المعدل')}: ${modules.antispam.rate.count}/${Math.round(modules.antispam.rate.windowMs / 1000)}s · ${t(lang, 'mentions', 'المنشن')}: ${modules.antispam.mentionLimit} · ${t(lang, 'punishment', 'العقوبة')}: ${modules.antispam.punishment}`),
            line('automod', `${t(lang, 'punishment', 'العقوبة')}: ${modules.automod.punishment}`),
          ].join('\n'),
        }),
      ],
    });
    return;
  }

  if (sub === 'antinuke') {
    const enabled = interaction.options.getBoolean('enabled');
    const punishment = interaction.options.getString('punishment') as 'ban' | 'kick' | 'timeout' | null;
    const burst = interaction.options.getInteger('burst');
    const patch: Record<string, unknown> = {};
    if (enabled !== null) patch.enabled = enabled;
    if (punishment) patch.punishment = punishment;
    if (burst) patch.burst = { count: burst, windowMs: modules.antinuke.burst.windowMs };
    if (!Object.keys(patch).length) {
      await ephemeral(interaction, t(lang, 'Give me something to change.', 'أعطني شي أغيّره.'));
      return;
    }
    ctx.store.upsertGuild(guild.id, { modules: { antinuke: patch } });
    await ephemeral(interaction, t(lang, 'Anti-nuke updated.', 'تم تحديث مكافحة التخريب.'));
    return;
  }

  if (sub === 'antiraid') {
    const enabled = interaction.options.getBoolean('enabled');
    const punishment = interaction.options.getString('punishment') as 'kick' | 'ban' | 'timeout' | null;
    const joins = interaction.options.getInteger('joins');
    const seconds = interaction.options.getInteger('seconds') ?? Math.round(modules.antiraid.joinRate.windowMs / 1000);
    const minAge = interaction.options.getInteger('min_age');
    const lockdown = interaction.options.getBoolean('lockdown');
    const patch: Record<string, unknown> = {};
    if (enabled !== null) patch.enabled = enabled;
    if (punishment) patch.punishment = punishment;
    if (joins) patch.joinRate = { count: joins, windowMs: seconds * 1000 };
    if (minAge !== null) patch.minAccountAgeDays = minAge;
    if (lockdown !== null) patch.lockdown = lockdown;
    if (!Object.keys(patch).length) {
      await ephemeral(interaction, t(lang, 'Give me something to change.', 'أعطني شي أغيّره.'));
      return;
    }
    ctx.store.upsertGuild(guild.id, { modules: { antiraid: patch } });
    await ephemeral(interaction, t(lang, 'Anti-raid updated.', 'تم تحديث مكافحة الهجوم.'));
    return;
  }

  // antispam
  const enabled = interaction.options.getBoolean('enabled');
  const punishment = interaction.options.getString('punishment') as 'timeout' | 'kick' | 'ban' | null;
  const messages = interaction.options.getInteger('messages');
  const seconds = interaction.options.getInteger('seconds') ?? Math.round(modules.antispam.rate.windowMs / 1000);
  const mentions = interaction.options.getInteger('mentions');
  const timeoutMinutes = interaction.options.getInteger('timeout_minutes');
  const patch: Record<string, unknown> = {};
  if (enabled !== null) patch.enabled = enabled;
  if (punishment) patch.punishment = punishment;
  if (messages) patch.rate = { count: messages, windowMs: seconds * 1000 };
  if (mentions !== null) patch.mentionLimit = mentions;
  if (timeoutMinutes) patch.timeoutMinutes = timeoutMinutes;
  if (!Object.keys(patch).length) {
    await ephemeral(interaction, t(lang, 'Give me something to change.', 'أعطني شي أغيّره.'));
    return;
  }
  ctx.store.upsertGuild(guild.id, { modules: { antispam: patch } });
  await ephemeral(interaction, t(lang, 'Anti-spam updated.', 'تم تحديث مكافحة السبام.'));
}

/* ---------------------------------------------------------------- welcome */

async function handleWelcome(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild!;
  const lang = langOf(ctx, guild.id);
  const settings = ctx.systems.getGuild(guild.id).welcome;
  const sub = interaction.options.getSubcommand(true);

  if (sub === 'status') {
    await interaction.reply({
      embeds: [
        panelEmbed({
          lang,
          title: t(lang, 'Welcome card', 'كارت الترحيب'),
          description: [
            `${t(lang, 'State', 'الحالة')}: **${settings.enabled ? t(lang, 'on', 'شغال') : t(lang, 'off', 'مطفي')}**`,
            `${t(lang, 'Channel', 'الروم')}: ${settings.channelId ? `<#${settings.channelId}>` : t(lang, 'not set', 'غير محدد')}`,
            `${t(lang, 'Size', 'المقاس')}: ${settings.width}×${settings.height}`,
            `${t(lang, 'Line', 'السطر')}: ${settings.message.text}`,
          ].join('\n'),
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const channel = (interaction.options.getChannel('channel') ?? interaction.channel) as TextChannel | null;
  if (!channel || !('send' in channel)) {
    await ephemeral(interaction, t(lang, 'I cannot post in that channel.', 'ما أقدر أنشر في هذا الروم.'));
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const member = interaction.member && 'displayAvatarURL' in interaction.member ? interaction.member : await guild.members.fetch(interaction.user.id);
  const png = await renderWelcome(member as never, { ...settings, enabled: true, channelId: channel.id });
  await channel.send({
    content: expandVars(settings.caption, member as never) || undefined,
    files: [{ attachment: png, name: 'welcome.png' }],
    allowedMentions: { users: [interaction.user.id] },
  });
  await interaction.editReply({ content: t(lang, `Posted in <#${channel.id}>.`, `اننشر في <#${channel.id}>.`) }).catch(() => undefined);
}

/* ------------------------------------------------------------------- help */

/** Custom app emojis copied from the owner's server (category -> application emoji). */
const CATEGORY_EMOJI: Record<string, { id: string; name: string }> = {
  protection: { id: '1585239257600098385', name: 'lock' },
  moderation: { id: '1585238886874095651', name: 'ban' },
  tools: { id: '1585239151794458764', name: 'gear' },
  community: { id: '1585239208312705086', name: 'join' },
  settings: { id: '1585239024451190938', name: 'edit' },
  cases: { id: '1585239134409072722', name: 'folder' },
};

export const helpGroups = (lang: Lang): HelpGroup[] =>
  groupedCommands(lang).map((group) => ({
    key: group.key,
    label: group.label,
    rows: group.rows.map((row) => ({ name: row.name, description: row.description, subcommands: row.subcommands.map((entry) => entry.name) })),
  }));

/** The app emoji the owner's server uses, uploaded as an application emoji. */
const HELP_MARK = '1585239321303195750';

export function helpMenu(groups: HelpGroup[], activeKey: string, lang: Lang): ActionRowBuilder<StringSelectMenuBuilder> {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('onyx:help')
      .setPlaceholder(t(lang, 'Pick a category', 'اختر قسم'))
      .addOptions(
        groups.slice(0, 25).map((group) => ({
          label: group.label.slice(0, 100),
          value: group.key,
          description: `${group.rows.length} ${t(lang, 'commands', 'أمر')}`,
          emoji: CATEGORY_EMOJI[group.key] ?? emojiRef('apps'),
          default: group.key === activeKey,
        })),
      ),
  );
}

export async function renderHelp(groups: HelpGroup[], activeKey: string, lang: Lang): Promise<Buffer> {
  return renderHelpCard(groups, activeKey, lang, HELP_MARK);
}

async function handleHelp(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  const lang = guild ? langOf(ctx, guild.id) : 'en';
  const groups = helpGroups(lang);
  if (!groups.length) return void (await interaction.reply({ content: t(lang, 'No commands yet.', 'ما فيه أوامر بعد.'), flags: MessageFlags.Ephemeral }));
  await interaction.deferReply();
  const png = await renderHelp(groups, groups[0].key, lang);
  await interaction.editReply({
    files: [{ attachment: png, name: 'help.png' }],
    components: [helpMenu(groups, groups[0].key, lang)],
  });
}

/* ------------------------------------------------------------- builders */

export function buildExtraCommands(lang: Lang): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  const commands = [
    new SlashCommandBuilder()
      .setName('whois')
      .setDescription(t(lang, 'One member, everything: dates, roles, warnings, cases.', 'عضو واحد وكل شي: التواريخ، الرتب، التحذيرات، الحالات.'))
      .addUserOption((opt) => opt.setName('user').setDescription(t(lang, 'Who.', 'من.'))),
    new SlashCommandBuilder()
      .setName('history')
      .setDescription(t(lang, 'Every moderation action on a member.', 'كل إجراء إداري على عضو.'))
      .addUserOption((opt) => opt.setName('user').setDescription(t(lang, 'Who.', 'من.'))),
    new SlashCommandBuilder()
      .setName('banner')
      .setDescription(t(lang, 'A member profile banner.', 'بانر ملف عضو.'))
      .addUserOption((opt) => opt.setName('user').setDescription(t(lang, 'Who.', 'من.'))),
    new SlashCommandBuilder()
      .setName('emoji')
      .setDescription(t(lang, 'Add an emoji or sticker from a link or attachment, and see what is left.', 'أضف إيموجي أو ستيكر من رابط أو مرفق، وشوف الباقي من الحد.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuildExpressions)
      .addSubcommand((sub) =>
        sub
          .setName('add')
          .setDescription(t(lang, 'Upload one emoji or sticker.', 'ارفع إيموجي أو ستيكر واحد.'))
          .addStringOption((opt) => opt.setName('name').setDescription(t(lang, 'Name, letters numbers and underscores.', 'الاسم، حروف وأرقام وشرطة سفلية.')).setRequired(true))
          .addStringOption((opt) => opt.setName('url').setDescription(t(lang, 'Image link.', 'رابط الصورة.')))
          .addAttachmentOption((opt) => opt.setName('file').setDescription(t(lang, 'Or attach the image here.', 'أو أرفق الصورة هنا.')))
          .addStringOption((opt) =>
            opt
              .setName('kind')
              .setDescription(t(lang, 'Emoji or sticker, defaults to emoji.', 'إيموجي أو ستيكر، الافتراضي إيموجي.'))
              .addChoices({ name: 'emoji', value: 'emoji' }, { name: 'sticker', value: 'sticker' }),
          ),
      )
      .addSubcommand((sub) => sub.setName('list').setDescription(t(lang, 'How many emojis and stickers are used, and what is left.', 'كم إيموجي وستيكر مستخدم، وكم باقي من الحد.'))),
    new SlashCommandBuilder()
      .setName('event')
      .setDescription(t(lang, 'Scheduled server events: create, list, delete.', 'أحداث السيرفر المجدولة: إنشاء، عرض، حذف.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageEvents)
      .addSubcommand((sub) =>
        sub
          .setName('create')
          .setDescription(t(lang, 'Schedule an event.', 'جدول حدث.'))
          .addStringOption((opt) => opt.setName('name').setDescription(t(lang, 'Event name.', 'اسم الحدث.')).setRequired(true))
          .addStringOption((opt) => opt.setName('start').setDescription(t(lang, 'When, like 2026-12-24 20:30.', 'متى، مثل 2026-12-24 20:30.')).setRequired(true))
          .addStringOption((opt) => opt.setName('where').setDescription(t(lang, 'Place or link, shown to members.', 'المكان أو الرابط، يظهر للأعضاء.')))
          .addStringOption((opt) => opt.setName('description').setDescription(t(lang, 'What it is about.', 'عن شنو الحدث.')))
          .addIntegerOption((opt) => opt.setName('hours').setDescription(t(lang, 'How long it runs, defaults to 2.', 'كم ساعة يستمر، الافتراضي ساعتين.')).setMinValue(1).setMaxValue(24)),
      )
      .addSubcommand((sub) => sub.setName('list').setDescription(t(lang, 'Upcoming events.', 'الأحداث القادمة.')))
      .addSubcommand((sub) =>
        sub
          .setName('delete')
          .setDescription(t(lang, 'Cancel an event.', 'ألغِ حدث.'))
          .addStringOption((opt) => opt.setName('name').setDescription(t(lang, 'Event name as listed.', 'اسم الحدث كما يظهر.')).setRequired(true)),
      ),
    new SlashCommandBuilder()
      .setName('reset')
      .setDescription(t(lang, 'Wipe a member or the whole server, with a typed confirmation.', 'صفّر عضو أو السيرفر كامل، بتأكيد مكتوب.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addSubcommand((sub) =>
        sub
          .setName('member')
          .setDescription(t(lang, 'Clear one member warnings, XP and balance.', 'امسح تحذيرات عضو و XP ورصيده.'))
          .addUserOption((opt) => opt.setName('user').setDescription(t(lang, 'Who.', 'من.')).setRequired(true))
          .addStringOption((opt) => opt.setName('confirm').setDescription(t(lang, 'Type RESET to confirm.', 'اكتب RESET للتأكيد.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('server')
          .setDescription(t(lang, 'Clear every profile and warning in this server.', 'امسح كل الملفات والتحذيرات في السيرفر.'))
          .addStringOption((opt) => opt.setName('confirm').setDescription(t(lang, 'Type RESET SERVER to confirm.', 'اكتب RESET SERVER للتأكيد.')).setRequired(true)),
      ),
    new SlashCommandBuilder()
      .setName('bot')
      .setDescription(t(lang, 'Owner only: change the bot avatar, banner, name and status.', 'للأونر فقط: غيّر أفاتار البوت والبنر والاسم والحالة.'))
      .addSubcommand((sub) =>
        sub
          .setName('avatar')
          .setDescription(t(lang, 'Set the bot avatar from a link or attachment.', 'حدد أفاتار البوت من رابط أو مرفق.'))
          .addStringOption((opt) => opt.setName('url').setDescription(t(lang, 'Image link.', 'رابط الصورة.')))
          .addAttachmentOption((opt) => opt.setName('file').setDescription(t(lang, 'Or attach the image.', 'أو أرفق الصورة.'))),
      )
      .addSubcommand((sub) =>
        sub
          .setName('banner')
          .setDescription(t(lang, 'Set the bot banner from a link or attachment.', 'حدد بنر البوت من رابط أو مرفق.'))
          .addStringOption((opt) => opt.setName('url').setDescription(t(lang, 'Image link.', 'رابط الصورة.')))
          .addAttachmentOption((opt) => opt.setName('file').setDescription(t(lang, 'Or attach the image.', 'أو أرفق الصورة.'))),
      )
      .addSubcommand((sub) =>
        sub
          .setName('name')
          .setDescription(t(lang, 'Change the bot username.', 'غيّر اسم البوت.'))
          .addStringOption((opt) => opt.setName('value').setDescription(t(lang, 'New name, 2 to 32 characters.', 'الاسم الجديد، من 2 إلى 32 حرف.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('status')
          .setDescription(t(lang, 'Set what the bot is doing and how it appears.', 'حدد شنو يعرض البوت وحضوره.'))
          .addStringOption((opt) => opt.setName('text').setDescription(t(lang, 'The line under the name.', 'السطر اللي تحت الاسم.')).setRequired(true))
          .addStringOption((opt) =>
            opt
              .setName('type')
              .setDescription(t(lang, 'Playing, watching, listening or competing.', 'يلعب، يشاهد، يسمع، أو ينافس.'))
              .addChoices(
                { name: 'playing', value: 'Playing' },
                { name: 'watching', value: 'Watching' },
                { name: 'listening', value: 'Listening' },
                { name: 'competing', value: 'Competing' },
              ),
          )
          .addStringOption((opt) =>
            opt
              .setName('presence')
              .setDescription(t(lang, 'Online, idle, dnd or invisible.', 'متصل، خامل، مشغول، أو مخفي.'))
              .addChoices(
                { name: 'online', value: 'online' },
                { name: 'idle', value: 'idle' },
                { name: 'dnd', value: 'dnd' },
                { name: 'invisible', value: 'invisible' },
              ),
          ),
      ),
    new SlashCommandBuilder()
      .setName('poll')
      .setDescription(t(lang, 'Post a poll with a timer.', 'انشر تصويت مع مؤقت.'))
      .addStringOption((opt) => opt.setName('question').setDescription(t(lang, 'The question.', 'السؤال.')).setRequired(true))
      .addStringOption((opt) => opt.setName('answer1').setDescription(t(lang, 'First answer.', 'الإجابة الأولى.')).setRequired(true))
      .addStringOption((opt) => opt.setName('answer2').setDescription(t(lang, 'Second answer.', 'الإجابة الثانية.')).setRequired(true))
      .addStringOption((opt) => opt.setName('answer3').setDescription(t(lang, 'Third answer.', 'الإجابة الثالثة.')))
      .addStringOption((opt) => opt.setName('answer4').setDescription(t(lang, 'Fourth answer.', 'الإجابة الرابعة.')))
      .addStringOption((opt) => opt.setName('answer5').setDescription(t(lang, 'Fifth answer.', 'الإجابة الخامسة.')))
      .addIntegerOption((opt) => opt.setName('hours').setDescription(t(lang, 'How long it runs, 1 to 768.', 'كم ساعة يستمر، ١ إلى ٧٦٨.')).setMinValue(1).setMaxValue(768))
      .addBooleanOption((opt) => opt.setName('multiple').setDescription(t(lang, 'Allow more than one pick.', 'اسمح بأكثر من اختيار.')))
      .addChannelOption((opt) => opt.setName('channel').setDescription(t(lang, 'Where, defaults to here.', 'وين، افتراضياً هنا.')).addChannelTypes(ChannelType.GuildText)),
    new SlashCommandBuilder()
      .setName('embed')
      .setDescription(t(lang, 'Post an Onyx card.', 'انشر كارد أونكس.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addStringOption((opt) => opt.setName('body').setDescription(t(lang, 'The text.', 'النص.')).setRequired(true))
      .addStringOption((opt) => opt.setName('title').setDescription(t(lang, 'Headline.', 'العنوان.')))
      .addStringOption((opt) => opt.setName('color').setDescription(t(lang, 'Hex colour, like #2563EB.', 'لون هيكس، مثل #2563EB.')))
      .addStringOption((opt) => opt.setName('footer').setDescription(t(lang, 'Footer line.', 'سطر التذييل.')))
      .addStringOption((opt) => opt.setName('image').setDescription(t(lang, 'Image URL.', 'رابط الصورة.')))
      .addChannelOption((opt) => opt.setName('channel').setDescription(t(lang, 'Where, defaults to here.', 'وين، افتراضياً هنا.')).addChannelTypes(ChannelType.GuildText)),
    new SlashCommandBuilder()
      .setName('prefix')
      .setDescription(t(lang, 'Read or change the text prefix.', 'اقرأ أو غيّر بادئة الأوامر النصية.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addStringOption((opt) => opt.setName('value').setDescription(t(lang, 'New prefix, empty turns it off.', 'البادئة الجديدة، فاضي يطفيها.'))),
    new SlashCommandBuilder()
      .setName('roles')
      .setDescription(t(lang, 'Self-assign role menu.', 'قائمة الرتب الذاتية.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
      .addSubcommand((sub) =>
        sub
          .setName('add')
          .setDescription(t(lang, 'Add a role to the menu.', 'أضف رتبة للقائمة.'))
          .addRoleOption((opt) => opt.setName('role').setDescription(t(lang, 'Which role.', 'أي رتبة.')).setRequired(true))
          .addStringOption((opt) => opt.setName('label').setDescription(t(lang, 'What the menu calls it.', 'شنو تسميه القائمة.'))),
      )
      .addSubcommand((sub) =>
        sub
          .setName('remove')
          .setDescription(t(lang, 'Take a role off the menu.', 'اشل رتبة من القائمة.'))
          .addRoleOption((opt) => opt.setName('role').setDescription(t(lang, 'Which role.', 'أي رتبة.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('panel')
          .setDescription(t(lang, 'Post or refresh the menu.', 'انشر أو حدّث القائمة.'))
          .addChannelOption((opt) => opt.setName('channel').setDescription(t(lang, 'Where, defaults to here.', 'وين، افتراضياً هنا.')).addChannelTypes(ChannelType.GuildText)),
      )
      .addSubcommand((sub) => sub.setName('list').setDescription(t(lang, 'See what is on the menu.', 'اعرض اللي في القائمة.'))),
    new SlashCommandBuilder()
      .setName('logs')
      .setDescription(t(lang, 'Point each log stream at a channel.', 'وجّه كل نوع سجل إلى روم.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand((sub) =>
        sub
          .setName('set')
          .setDescription(t(lang, 'Set one stream.', 'حدد نوع واحد.'))
          .addStringOption((opt) =>
            opt
              .setName('kind')
              .setDescription(t(lang, 'Which stream.', 'أي نوع.'))
              .setRequired(true)
              .addChoices(
                { name: 'moderation', value: 'moderation' },
                { name: 'members', value: 'members' },
                { name: 'messages', value: 'messages' },
                { name: 'welcome', value: 'welcome' },
              ),
          )
          .addChannelOption((opt) => opt.setName('channel').setDescription(t(lang, 'Where it goes.', 'وين يروح.')).addChannelTypes(ChannelType.GuildText).setRequired(true)),
      )
      .addSubcommand((sub) => sub.setName('show').setDescription(t(lang, 'Show the current routing.', 'اعرض التوجيه الحالي.'))),
    new SlashCommandBuilder()
      .setName('protect')
      .setDescription(t(lang, 'Tune anti-nuke, anti-raid and anti-spam.', 'اضبط مكافحة التخريب والهجوم والسبام.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addStringOption((opt) =>
        opt
          .setName('action')
          .setDescription(t(lang, 'What to change.', 'شنو تغيّر.'))
          .setRequired(true)
          .addChoices(
            { name: 'status', value: 'status' },
            { name: 'antinuke', value: 'antinuke' },
            { name: 'antiraid', value: 'antiraid' },
            { name: 'antispam', value: 'antispam' },
          ),
      )
      .addBooleanOption((opt) => opt.setName('enabled').setDescription(t(lang, 'On or off.', 'تشغيل أو إطفاء.')))
      .addStringOption((opt) =>
        opt
          .setName('punishment')
          .setDescription(t(lang, 'What happens to them.', 'شنو يصير فيهم.'))
          .addChoices({ name: 'ban', value: 'ban' }, { name: 'kick', value: 'kick' }, { name: 'timeout', value: 'timeout' }),
      )
      .addIntegerOption((opt) =>
        opt.setName('burst').setDescription(t(lang, 'Nuke: actions in the window before it fires.', 'التخريب: إجراءات في النافذة قبل ما يشتغل.')).setMinValue(2).setMaxValue(50),
      )
      .addIntegerOption((opt) =>
        opt.setName('joins').setDescription(t(lang, 'Raid: joins allowed in the window.', 'الهجوم: دخلات مسموحة في النافذة.')).setMinValue(2).setMaxValue(100),
      )
      .addIntegerOption((opt) =>
        opt.setName('seconds').setDescription(t(lang, 'Window length in seconds.', 'طول النافذة بالثواني.')).setMinValue(3).setMaxValue(3600),
      )
      .addIntegerOption((opt) =>
        opt.setName('min_age').setDescription(t(lang, 'Minimum account age in days.', 'أقل عمر حساب بالأيام.')).setMinValue(0).setMaxValue(90),
      )
      .addBooleanOption((opt) =>
        opt.setName('lockdown').setDescription(t(lang, 'Lock the server when a raid fires.', 'اقفل السيرفر لما يشتغل الهجوم.')),
      )
      .addIntegerOption((opt) =>
        opt.setName('messages').setDescription(t(lang, 'Spam: messages allowed in the window.', 'السبام: رسائل مسموحة في النافذة.')).setMinValue(2).setMaxValue(50),
      )
      .addIntegerOption((opt) =>
        opt.setName('mentions').setDescription(t(lang, 'Spam: mentions allowed in one message.', 'السبام: منشنات مسموحة في رسالة وحدة.')).setMinValue(1).setMaxValue(50),
      )
      .addIntegerOption((opt) =>
        opt.setName('timeout_minutes').setDescription(t(lang, 'Spam: timeout length.', 'السبام: مدة التايم أوت.')).setMinValue(1).setMaxValue(40320),
      ),
    new SlashCommandBuilder()
      .setName('welcome')
      .setDescription(t(lang, 'Welcome card: preview it or read its settings.', 'كارت الترحيب: اعرضه أو اقرأ إعداداته.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand((sub) =>
        sub
          .setName('test')
          .setDescription(t(lang, 'Post the welcome card here, exactly as a member would get it.', 'انشر كارت الترحيب هنا، نفس اللي ياخذه العضو.'))
          .addChannelOption((opt) => opt.setName('channel').setDescription(t(lang, 'Where, defaults to here.', 'وين، افتراضياً هنا.')).addChannelTypes(ChannelType.GuildText)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('status')
          .setDescription(t(lang, 'Show the card settings and the channel it posts in.', 'اعرض إعدادات الكارت والروم اللي ينشر فيه.')),
      ),
    new SlashCommandBuilder()
      .setName('help')
      .setDescription(t(lang, 'Every command, grouped.', 'كل الأوامر، مرتبة.')),
  ];
  return commands.map((command) => command.toJSON());
}

/* ------------------------------------------------------------ dispatch */

export const EXTRA_COMMANDS = new Set([
  'whois',
  'history',
  'emoji',
  'event',
  'reset',
  'bot',
  'banner',
  'poll',
  'embed',
  'prefix',
  'roles',
  'logs',
  'protect',
  'welcome',
  'help',
]);

/* /emoji — the one thing Fate has that Onyx did not: uploading expressions without
   leaving Discord. Emoji cap is 256 KB and stickers 512 KB, both Discord limits. */
async function handleEmoji(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild!;
  const lang = langOf(ctx, guild.id);
  const sub = interaction.options.getSubcommand();

  if (sub === 'list') {
    const [emojis, stickers] = await Promise.all([guild.emojis.fetch(), guild.stickers.fetch()]);
    const usedE = [...emojis.values()].filter((e) => e.available !== false).length;
    const usedS = [...stickers.values()].length;
    const maxE = guild.premiumTier >= 2 ? 250 : guild.premiumTier >= 1 ? 100 : 50;
    const maxS = guild.premiumTier >= 1 ? 30 : 5;
    await interaction.reply({
      embeds: [
        panelEmbed({
          lang,
          title: t(lang, 'Expressions', 'التعبيرات'),
          description: t(
            lang,
            `Emojis: **${usedE} / ${maxE}**\nStickers: **${usedS} / ${maxS}**`,
            `الإيموجي: **${usedE} / ${maxE}**\nالستيكرات: **${usedS} / ${maxS}**`,
          ),
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const kind = interaction.options.getString('kind') ?? 'emoji';
  const rawName = (interaction.options.getString('name') ?? '').trim();
  const url = interaction.options.getString('url') ?? interaction.options.getAttachment('file')?.url ?? '';
  const cleanName = rawName.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 32);

  if (!url) {
    await ephemeral(interaction, t(lang, 'Send an image link or attach the image.', 'أرسل رابط صورة أو أرفق الصورة.'));
    return;
  }
  if (cleanName.length < 2) {
    await ephemeral(interaction, t(lang, 'Name needs at least 2 letters, numbers or underscores.', 'الاسم يحتاج حرفين على الأقل، حروف أو أرقام أو شرطة سفلية.'));
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`image ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const cap = kind === 'emoji' ? 256 * 1024 : 512 * 1024;

    if (buf.byteLength > cap) {
      await interaction.editReply(
        t(lang, `The file is ${Math.round(buf.byteLength / 1024)} KB; Discord allows ${cap / 1024} KB for a ${kind}.`, `الملف ${Math.round(buf.byteLength / 1024)} كيلوبايت، وديسكورد يسمح ${cap / 1024} كيلوبايت للـ${kind === 'emoji' ? 'إيموجي' : 'ستيكر'}.`),
      );
      return;
    }

    if (kind === 'emoji') {
      const created = await guild.emojis.create({ attachment: buf, name: cleanName, reason: `Added by ${interaction.user.tag}` });
      await interaction.editReply(
        t(lang, `Added ${created} as \`:${created.name}:\``, `انضاف ${created} باسم \`:${created.name}:\``),
      );
    } else {
      const created = await guild.stickers.create({ file: buf, name: cleanName, tags: 'onyx', description: cleanName, reason: `Added by ${interaction.user.tag}` });
      await interaction.editReply(t(lang, `Sticker \`${created.name}\` is live.`, `الستيكر \`${created.name}\` صار شغال.`));
    }
    ctx.store.addEvent({
      guildId: guild.id,
      level: 'info',
      module: 'tools',
      message: `${kind} ${cleanName} added by ${interaction.user.tag}`,
    });
  } catch (error) {
    log.warn(`emoji add failed: ${(error as Error).message}`);
    await interaction.editReply(
      t(lang, 'Could not add it. Check the link is a direct image and the bot has Manage Expressions.', 'ما قدرت أضيفه. تأكد الرابط صورة مباشرة والبوت عنده صلاحية إدارة التعبيرات.'),
    );
  }
}

/* /event — Discord's own scheduled events, created from inside the server. */
async function handleEvent(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild!;
  const lang = langOf(ctx, guild.id);
  const sub = interaction.options.getSubcommand();

  if (sub === 'list') {
    const events = await guild.scheduledEvents.fetch();
    const rows = [...events.values()]
      .filter((event) => event.status !== GuildScheduledEventStatus.Completed && event.status !== GuildScheduledEventStatus.Canceled)
      .sort((a, b) => a.scheduledStartTimestamp! - b.scheduledStartTimestamp!)
      .slice(0, 10);
    await interaction.reply({
      embeds: [
        panelEmbed({
          lang,
          title: t(lang, 'Scheduled events', 'الأحداث المجدولة'),
          description: rows.length
            ? rows
                .map((event) => {
                  const when = `<t:${Math.floor(event.scheduledStartTimestamp! / 1000)}:f> · <t:${Math.floor(event.scheduledStartTimestamp! / 1000)}:R>`;
                  const where = event.entityMetadata?.location ? ` · ${event.entityMetadata.location}` : '';
                  return `**${event.name}**\n${when}${where}\n${event.url}`;
                })
                .join('\n\n')
            : t(lang, 'Nothing scheduled right now.', 'ما فيه شي مجدول حالياً.'),
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'delete') {
    const wanted = (interaction.options.getString('name') ?? '').trim().toLowerCase();
    const events = await guild.scheduledEvents.fetch();
    const match = [...events.values()].find((event) => event.name.toLowerCase() === wanted || event.id === wanted);
    if (!match) {
      await ephemeral(interaction, t(lang, 'No event with that name. Try /event list.', 'ما فيه حدث بهذا الاسم. جرّب /event list.'));
      return;
    }
    await match.delete();
    await interaction.reply({
      embeds: [panelEmbed({ lang, title: t(lang, 'Event canceled', 'انلغى الحدث'), description: `**${match.name}**` })],
      flags: MessageFlags.Ephemeral,
    });
    ctx.store.addEvent({ guildId: guild.id, level: 'info', module: 'tools', message: `event ${match.name} canceled by ${interaction.user.tag}` });
    return;
  }

  const name = (interaction.options.getString('name') ?? '').trim();
  const startRaw = (interaction.options.getString('start') ?? '').trim();
  const hours = interaction.options.getInteger('hours') ?? 2;
  const start = new Date(startRaw.includes('T') ? startRaw : startRaw.replace(' ', 'T'));
  if (Number.isNaN(start.getTime())) {
    await ephemeral(interaction, t(lang, 'I could not read that date. Use 2026-12-24 20:30.', 'ما قدرت أقرأ التاريخ. استخدم 2026-12-24 20:30.'));
    return;
  }
  if (start.getTime() < Date.now() + 60_000) {
    await ephemeral(interaction, t(lang, 'Pick a time in the future.', 'اختر وقت بالمستقبل.'));
    return;
  }

  const where = (interaction.options.getString('where') ?? '').trim();
  const created = await guild.scheduledEvents.create({
    name: name.slice(0, 100),
    scheduledStartTime: start,
    scheduledEndTime: new Date(start.getTime() + hours * 3_600_000),
    privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
    entityType: GuildScheduledEventEntityType.External,
    entityMetadata: { location: where || t(lang, 'Discord', 'ديسكورد') },
    description: (interaction.options.getString('description') ?? '').slice(0, 1000) || undefined,
  });

  await interaction.reply({
    embeds: [
      panelEmbed({
        lang,
        title: t(lang, 'Event scheduled', 'انجدول الحدث'),
        description: `**${created.name}**\n<t:${Math.floor(start.getTime() / 1000)}:F> · <t:${Math.floor(start.getTime() / 1000)}:R>\n${created.url}`,
      }),
    ],
    flags: MessageFlags.Ephemeral,
  });
  ctx.store.addEvent({ guildId: guild.id, level: 'info', module: 'tools', message: `event ${created.name} created by ${interaction.user.tag}` });
}

/* /reset — destructive, so it needs the word typed out, not just a click. Cases are
   kept on purpose: the audit trail is the one thing a reset must not erase. */
async function handleReset(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild!;
  const lang = langOf(ctx, guild.id);
  const sub = interaction.options.getSubcommand();
  const typed = (interaction.options.getString('confirm') ?? '').trim().toUpperCase();

  if (sub === 'member') {
    const user = interaction.options.getUser('user', true);
    if (typed !== 'RESET') {
      await ephemeral(interaction, t(lang, 'Nothing was cleared. Type RESET in the confirm field to do it.', 'ما انمسح شي. اكتب RESET في حقل التأكيد عشان ينفذ.'));
      return;
    }
    const cleared = ctx.systems.clearWarnings(guild.id, user.id);
    const profile = ctx.systems.getProfile(guild.id, user.id);
    if (profile) {
      ctx.systems.patchProfile(guild.id, user.id, { xp: 0, level: 0, balance: 0 } as never);
    }
    await interaction.reply({
      embeds: [
        panelEmbed({
          lang,
          title: t(lang, 'Member reset', 'انصفّر العضو'),
          description: t(
            lang,
            `<@${user.id}>: cleared **${cleared}** warnings, XP back to 0, balance back to 0.\nCases stay in the log.`,
            `<@${user.id}>: انمسح **${cleared}** تحذير، و XP ورصيد رجعوا صفر.\nالحالات باقية بالسجل.`,
          ),
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
    ctx.store.addEvent({ guildId: guild.id, level: 'warn', module: 'tools', message: `reset member ${user.tag} by ${interaction.user.tag}` });
    return;
  }

  if (typed !== 'RESET SERVER') {
    await ephemeral(interaction, t(lang, 'Nothing was cleared. Type RESET SERVER in the confirm field to do it.', 'ما انمسح شي. اكتب RESET SERVER في حقل التأكيد عشان ينفذ.'));
    return;
  }

  const profiles = ctx.systems.listProfiles(guild.id);
  for (const profile of profiles) {
    ctx.systems.patchProfile(guild.id, profile.userId, { xp: 0, level: 0, balance: 0 } as never);
    ctx.systems.clearWarnings(guild.id, profile.userId);
  }
  await interaction.reply({
    embeds: [
      panelEmbed({
        lang,
        title: t(lang, 'Server reset', 'انصفّر السيرفر'),
        description: t(
          lang,
          `Cleared **${profiles.length}** profiles and every warning.\nCases and the audit log stay untouched.`,
          `انمسح **${profiles.length}** ملف وكل التحذيرات.\nالحالات وسجل التدقيق ما انلمسوا.`,
        ),
      }),
    ],
    flags: MessageFlags.Ephemeral,
  });
  ctx.store.addEvent({ guildId: guild.id, level: 'warn', module: 'tools', message: `reset server by ${interaction.user.tag}` });
}

/* /bot — bot identity, owner only. Discord's own limits are checked before the call
   so a rejected upload comes back as a sentence, not a bare API error. */
const MAX_UPLOAD = 10 * 1024 * 1024;

async function handleBot(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const lang = langOf(ctx, interaction.guild?.id ?? '');
  if (!config.ownerIds.includes(interaction.user.id)) {
    await ephemeral(interaction, t(lang, 'This one is for the bot owner only.', 'هذا الأمر لمالك البوت فقط.'));
    return;
  }
  const client = ctx.client;
  const me = client.user;
  if (!me) {
    await ephemeral(interaction, t(lang, 'The bot is not ready yet.', 'البوت لسا ما جهز.'));
    return;
  }
  const sub = interaction.options.getSubcommand();

  if (sub === 'name') {
    const value = (interaction.options.getString('value') ?? '').trim();
    if (value.length < 2 || value.length > 32) {
      await ephemeral(interaction, t(lang, 'The name has to be 2 to 32 characters.', 'الاسم لازم يكون من 2 إلى 32 حرف.'));
      return;
    }
    const before = me.username;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const updated = await me.setUsername(value);
      await interaction.editReply(t(lang, `Name changed from ${before} to ${updated.username}.`, `الاسم تغيّر من ${before} إلى ${updated.username}.`));
      ctx.store.addEvent({ guildId: interaction.guild?.id ?? 'global', level: 'info', module: 'tools', message: `bot name -> ${value} by ${interaction.user.tag}` });
    } catch (error) {
      await interaction.editReply(t(lang, `Discord refused the name: ${(error as Error).message}`, `ديسكورد رفض الاسم: ${(error as Error).message}`));
    }
    return;
  }

  if (sub === 'status') {
    const text = (interaction.options.getString('text') ?? '').trim().slice(0, 128);
    const typeRaw = interaction.options.getString('type') ?? 'Watching';
    const presence = (interaction.options.getString('presence') ?? 'online') as 'online' | 'idle' | 'dnd' | 'invisible';
    const types: Record<string, ActivityType> = {
      Playing: ActivityType.Playing,
      Watching: ActivityType.Watching,
      Listening: ActivityType.Listening,
      Competing: ActivityType.Competing,
    };
    client.user?.setPresence({ activities: [{ name: text, type: types[typeRaw] ?? ActivityType.Watching }], status: presence });
    await interaction.reply({
      embeds: [
        panelEmbed({
          lang,
          title: t(lang, 'Status set', 'انضبطت الحالة'),
          description: t(lang, `Now showing **${typeRaw} ${text}** · presence **${presence}**`, `صار يعرض **${typeRaw} ${text}** · الحضور **${presence}**`),
        }),
      ],
      flags: MessageFlags.Ephemeral,
    });
    ctx.store.addEvent({ guildId: interaction.guild?.id ?? 'global', level: 'info', module: 'tools', message: `bot status -> ${typeRaw} ${text} (${presence}) by ${interaction.user.tag}` });
    return;
  }

  const url = interaction.options.getString('url') ?? interaction.options.getAttachment('file')?.url ?? '';
  if (!url) {
    await ephemeral(interaction, t(lang, 'Send an image link or attach the image.', 'أرسل رابط صورة أو أرفق الصورة.'));
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`image ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > MAX_UPLOAD) {
      await interaction.editReply(t(lang, `The file is ${Math.round(buf.byteLength / 1048576)} MB; Discord allows 10 MB.`, `الملف ${Math.round(buf.byteLength / 1048576)} ميجا، وديسكورد يسمح 10 ميجا.`));
      return;
    }
    if (sub === 'avatar') {
      await me.setAvatar(buf);
      await interaction.editReply(t(lang, 'Avatar updated.', 'تغيّر الأفاتار.'));
    } else {
      await me.setBanner(buf);
      await interaction.editReply(t(lang, 'Banner updated.', 'تغيّر البنر.'));
    }
    ctx.store.addEvent({ guildId: interaction.guild?.id ?? 'global', level: 'info', module: 'tools', message: `bot ${sub} updated by ${interaction.user.tag}` });
  } catch (error) {
    const message = (error as Error).message;
    const hint =
      sub === 'banner'
        ? t(lang, 'Banner needs to be at least 600x240, png or jpg.', 'البنر لازم يكون على الأقل 600x240، وصيغة png أو jpg.')
        : t(lang, 'Avatar needs to be a square image at least 128x128, png or jpg.', 'الأفاتار لازم يكون مربع وعلى الأقل 128x128، وصيغة png أو jpg.');
    await interaction.editReply(t(lang, `Discord refused it: ${message}\n${hint}`, `ديسكورد رفضها: ${message}\n${hint}`));
  }
}

export async function handleExtraCommand(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  if (!interaction.guild) {
    await ephemeral(interaction, 'This command works inside a server only.');
    return;
  }
  switch (interaction.commandName) {
    case 'whois':
      return handleWhois(interaction, ctx);
    case 'emoji':
      return handleEmoji(interaction, ctx);
    case 'bot':
      return handleBot(interaction, ctx);
    case 'event':
      return handleEvent(interaction, ctx);
    case 'reset':
      return handleReset(interaction, ctx);
    case 'history':
      return handleHistory(interaction, ctx);
    case 'banner':
      return handleBanner(interaction, ctx);
    case 'poll':
      return handlePoll(interaction);
    case 'embed':
      return handleEmbedCommand(interaction, ctx);
    case 'prefix':
      return handlePrefix(interaction, ctx);
    case 'roles':
      return handleRoles(interaction, ctx);
    case 'logs':
      return handleLogs(interaction, ctx);
    case 'protect':
      return handleProtect(interaction, ctx);
    case 'welcome':
      return handleWelcome(interaction, ctx);
    case 'help':
      return handleHelp(interaction, ctx);
    default:
      return;
  }
}

/* ------------------------------------------------------------ text prefix */

/** Plain-text commands with the guild prefix. Reads only, on purpose: a text
 *  command that changes the server is one typo away from an incident, so the
 *  destructive surface stays on slash commands where Discord shows the options. */
export async function handlePrefixMessage(
  message: Message,
  ctx: SystemsContext,
): Promise<boolean> {
  if (!message.inGuild() || message.author.bot) return false;
  const guild = message.guild!;
  const prefix = ctx.systems.getGuild(guild.id).prefix.value;
  if (!prefix || !message.content.startsWith(prefix)) return false;
  const raw = message.content.slice(prefix.length).trim().split(/\s+/)[0] ?? '';
  const name = raw.toLowerCase();
  if (!(PREFIX_COMMANDS as readonly string[]).includes(name)) return false;
  const lang = langOf(ctx, guild.id);
  const target = message.mentions.users.first() ?? message.author;

  if (name === 'ping') {
    const sent = await message.reply({ content: '…' });
    const latency = sent.createdTimestamp - message.createdTimestamp;
    await sent.edit({
      embeds: [
        panelEmbed({
          lang,
          title: 'Pong',
          description: `${t(lang, 'Round trip', 'الذهاب والعودة')} **${latency} ms** · ${t(lang, 'Gateway', 'الاتصال')} **${Math.round(ctx.client.ws.ping)} ms**`,
        }),
      ],
    });
    return true;
  }

  if (name === 'help') {
    const counts = totalCommands();
    const groups = groupedCommands(lang);
    await message.reply({
      embeds: [
        panelEmbed({
          lang,
          title: t(lang, 'Commands', 'الأوامر'),
          description: [
            groups.map((group) => `**${group.label}** · ${group.rows.map((row) => `\`/${row.name}\``).join(' ')}`).join('\n'),
            '',
            t(lang, `${counts.commands} commands and ${counts.subcommands} subcommands. Slash commands show their options; these answer as text too.`, `${counts.commands} أمر و${counts.subcommands} أمر فرعي. أوامر السلاش تعرض خياراتها؛ وهذي تشتغل كنص بعد.`),
          ].join('\n'),
        }),
      ],
    });
    return true;
  }

  if (name === 'avatar') {
    const url = target.displayAvatarURL({ size: 1024 });
    await message.reply({ embeds: [new EmbedBuilder().setColor(0x2563eb).setTitle(target.tag).setImage(url)] });
    return true;
  }

  if (name === 'banner') {
    const fresh = await target.fetch(true).catch(() => target);
    const url = fresh.bannerURL({ size: 1024 });
    await message.reply(
      url
        ? { embeds: [new EmbedBuilder().setColor(0x2563eb).setTitle(fresh.tag).setImage(url)] }
        : { content: t(lang, 'No banner on that profile.', 'ما في بانر في هذا الملف.') },
    );
    return true;
  }

  if (name === 'userinfo') {
    const member = await guild.members.fetch(target.id).catch(() => null);
    await message.reply({
      embeds: [
        panelEmbed({
          lang,
          title: target.tag,
          description: `<@${target.id}> · \`${target.id}\``,
          thumbnail: target.displayAvatarURL({ size: 256 }),
          fields: [
            { name: t(lang, 'Account', 'الحساب'), value: stamp(target.createdAt), inline: true },
            { name: t(lang, 'Joined', 'دخل'), value: stamp(member?.joinedAt ?? null), inline: true },
            { name: t(lang, 'Roles', 'الرتب'), value: member ? String(Math.max(0, member.roles.cache.size - 1)) : '—', inline: true },
          ],
        }),
      ],
    });
    return true;
  }

  await message.reply({
    embeds: [
      panelEmbed({
        lang,
        title: guild.name,
        description: `\`${guild.id}\``,
        thumbnail: guild.iconURL({ size: 256 }),
        fields: [
          { name: t(lang, 'Owner', 'المالك'), value: `<@${guild.ownerId}>`, inline: true },
          { name: t(lang, 'Members', 'الأعضاء'), value: String(guild.memberCount), inline: true },
          { name: t(lang, 'Channels', 'الرومات'), value: String(guild.channels.cache.size), inline: true },
          { name: t(lang, 'Roles', 'الرتب'), value: String(guild.roles.cache.size), inline: true },
          { name: t(lang, 'Boosts', 'البوستات'), value: `${guild.premiumSubscriptionCount ?? 0} (${t(lang, 'tier', 'مستوى')} ${guild.premiumTier})`, inline: true },
          { name: t(lang, 'Created', 'أنشئ'), value: stamp(guild.createdAt), inline: true },
        ],
      }),
    ],
  });
  return true;
}
