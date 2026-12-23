import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  ModalBuilder,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type GuildMember,
  type Guild,
  type Message,
  type ModalSubmitInteraction,
  type TextChannel,
} from 'discord.js';
import { randomInt } from 'node:crypto';
import { translator, type Lang } from '../i18n';
import type { SystemsContext } from './context';
import { panelEmbed, label } from './cards';
import { st } from './lang';

export const VERIFY_BUTTON = 'onyx:verify';
export const VERIFY_MODAL = 'onyx:verify:code';

function langOf(ctx: SystemsContext, guildId: string): Lang {
  return ctx.store.getGuild(guildId)?.locale ?? 'en';
}

function verifyRows(lang: Lang): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(VERIFY_BUTTON).setLabel(st(lang, 'act.button')).setStyle(ButtonStyle.Primary),
  );
}

export async function postPanel(channel: TextChannel, ctx: SystemsContext, lang: Lang): Promise<void> {
  const cfg = ctx.systems.getGuild(channel.guild.id);
  const role = cfg.activation.roleId ? `<@&${cfg.activation.roleId}>` : '';
  const body = role ? st(lang, 'act.body', [cfg.activation.roleId]) : st(lang, 'act.body-norole');
  // the code is never printed: the owner hands it out, the panel only opens the modal
  const lines = [body];
  const embed = panelEmbed({
    lang,
    title: st(lang, 'act.title'),
    description: lines.join('\n'),
    thumbnail: channel.guild.iconURL({ size: 128 }) ?? null,
    footer: `${channel.guild.name} · ${st(lang, 'act.title')}`,
  });
  await channel.send({ embeds: [embed], components: [verifyRows(lang)] });
  cfg.activation.channelId = channel.id;
  cfg.activation.lastPanelAt = new Date().toISOString();
  ctx.systems.patchGuild(channel.guild.id, { activation: cfg.activation });
}

export async function handleActivation(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const cfg = ctx.systems.getGuild(guild.id);
  const sub = interaction.options.getString('action') ?? 'status';

  if (sub === 'status') {
    const channel = cfg.activation.channelId ? `<#${cfg.activation.channelId}>` : st(lang, 'unknown');
    const role = cfg.activation.roleId ? `<@&${cfg.activation.roleId}>` : st(lang, 'unknown');
    await interaction.reply({
      content: st(lang, 'act.status', [
        st(lang, cfg.activation.enabled ? 'act.on' : 'act.off'),
        channel,
        role,
        st(lang, cfg.activation.mode === 'code' ? 'act.mode-code' : 'act.mode-button'),
        cfg.activation.verified,
      ]),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'toggle') {
    const enabled = interaction.options.getBoolean('enabled') ?? true;
    cfg.activation.enabled = enabled;
    ctx.systems.patchGuild(guild.id, { activation: cfg.activation });
    await interaction.reply({
      content: st(lang, enabled ? 'act.on' : 'act.off'),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const channelOption = interaction.options.getChannel('channel');
  const roleOption = interaction.options.getRole('role');
  const mode = interaction.options.getString('mode');
  const minAge = interaction.options.getInteger('min_age');
  const strip = interaction.options.getBoolean('strip_roles');
  const codeOption = interaction.options.getString('code');
  const attemptsOption = interaction.options.getInteger('max_attempts');

  if (channelOption) cfg.activation.channelId = channelOption.id;
  if (roleOption) cfg.activation.roleId = roleOption.id;
  if (mode === 'button' || mode === 'code') cfg.activation.mode = mode;
  if (typeof minAge === 'number') cfg.activation.minAccountAgeDays = Math.max(0, minAge);
  if (typeof strip === 'boolean') cfg.activation.stripRoles = strip;
  if (codeOption) cfg.activation.code = codeOption.trim().slice(0, 32);
  if (typeof attemptsOption === 'number') cfg.activation.maxAttempts = attemptsOption;
  cfg.activation.enabled = true;
  ctx.systems.patchGuild(guild.id, { activation: cfg.activation });

  if (sub === 'setup' || sub === 'panel') {
    const target = (channelOption ?? (cfg.activation.channelId ? guild.channels.cache.get(cfg.activation.channelId) : null)) as TextChannel | null;
    if (!target) {
      await interaction.reply({ content: st(lang, 'act.setup-missing-channel'), flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await postPanel(target, ctx, lang);
    if (sub === 'setup') {
      await interaction.editReply({
        content: st(lang, 'act.setup-done', [target.id, cfg.activation.roleId ? `<@&${cfg.activation.roleId}>` : st(lang, 'unknown')]),
      });
    } else {
      await interaction.editReply({ content: st(lang, 'act.panel-posted', [target.id]) });
    }
    ctx.store.addEvent({
      guildId: guild.id,
      level: 'info',
      module: 'activation',
      message: `Verification panel posted in #${target.name} by ${interaction.user.tag}`,
    });
    return;
  }

  await interaction.reply({ content: st(lang, 'done'), flags: MessageFlags.Ephemeral });
}

/** Gives the configured verified role. Reports whether the role sits above us. */
async function assignRole(
  guild: Guild,
  member: GuildMember,
  ctx: SystemsContext,
): Promise<{ roleId: string | null; tooHigh: boolean; already: boolean }> {
  const cfg = ctx.systems.getGuild(guild.id);
  const target = cfg.activation.roleId ? guild.roles.cache.get(cfg.activation.roleId) : null;
  if (!target) return { roleId: null, tooHigh: false, already: false };
  if (member.roles.cache.has(target.id)) return { roleId: target.id, tooHigh: false, already: true };
  const me = guild.members.me;
  if (me && target.position >= me.roles.highest.position) return { roleId: target.id, tooHigh: true, already: false };
  await member.roles.add(target, 'Onyx Core verification').catch(() => undefined);
  return { roleId: target.id, tooHigh: false, already: false };
}

function fourDigits(): string {
  return String(randomInt(0, 10_000)).padStart(4, '0');
}

/** Sends a fresh 4-digit code in a DM and keeps it against the member. */
export async function sendDmCode(
  guild: Guild,
  member: GuildMember,
  ctx: SystemsContext,
): Promise<{ ok: boolean; reason?: 'dm' | 'disabled' }> {
  const lang = langOf(ctx, guild.id);
  const cfg = ctx.systems.getGuild(guild.id);
  if (!cfg.activation.enabled) return { ok: false, reason: 'disabled' };
  const ttl = Math.max(1, Math.min(60, cfg.activation.codeTtlMinutes ?? 10));
  const code = fourDigits();
  const expires = new Date(Date.now() + ttl * 60_000).toISOString();
  ctx.systems.patchProfile(guild.id, member.id, {
    verifyCode: code,
    verifyCodeExpiresAt: expires,
    verifyCodeTries: 0,
  });
  const sent = await member
    .send({ content: st(lang, 'act.dm-body', [guild.name, code, String(ttl)]) })
    .catch(() => null);
  if (!sent) {
    ctx.systems.patchProfile(guild.id, member.id, { verifyCode: null, verifyCodeExpiresAt: null });
    return { ok: false, reason: 'dm' };
  }
  ctx.store.addEvent({
    guildId: guild.id,
    level: 'info',
    module: 'activation',
    message: `Verification code sent by DM to ${member.user.tag}`,
  });
  return { ok: true };
}

/** Reads a 4-digit code out of a DM and finishes the verification there. */
export async function handleDmMessage(message: Message, ctx: SystemsContext): Promise<boolean> {
  if (message.author.bot) return false;
  const given = message.content.trim();
  if (!/^\d{4}$/.test(given)) return false;
  for (const guild of message.client.guilds.cache.values()) {
    const profile = ctx.systems.getProfile(guild.id, message.author.id);
    if (!profile?.verifyCode) continue;
    const lang = langOf(ctx, guild.id);
    const cfg = ctx.systems.getGuild(guild.id);
    const expires = profile.verifyCodeExpiresAt ? new Date(profile.verifyCodeExpiresAt).getTime() : 0;
    if (Date.now() > expires) {
      ctx.systems.patchProfile(guild.id, message.author.id, { verifyCode: null, verifyCodeExpiresAt: null });
      await message.reply({ content: st(lang, 'act.dm-expired') }).catch(() => undefined);
      return true;
    }
    if (given !== profile.verifyCode) {
      const tries = (profile.verifyCodeTries ?? 0) + 1;
      const left = Math.max(0, (cfg.activation.maxAttempts ?? 5) - tries);
      logVerification(ctx, guild.id, message.author.id, message.author.tag, 'code', false);
      if (left <= 0) {
        ctx.systems.patchProfile(guild.id, message.author.id, {
          verifyCode: null,
          verifyCodeExpiresAt: null,
          verifyCodeTries: 0,
          verifyFails: tries,
          verifyFailAt: new Date().toISOString(),
        });
        await message.reply({ content: st(lang, 'act.dm-locked') }).catch(() => undefined);
        return true;
      }
      ctx.systems.patchProfile(guild.id, message.author.id, { verifyCodeTries: tries });
      await message.reply({ content: st(lang, 'act.dm-wrong-left', [String(left)]) }).catch(() => undefined);
      return true;
    }
    const member = await guild.members.fetch(message.author.id).catch(() => null);
    if (!member) {
      ctx.systems.patchProfile(guild.id, message.author.id, { verifyCode: null, verifyCodeExpiresAt: null });
      await message.reply({ content: st(lang, 'act.dm-expired') }).catch(() => undefined);
      return true;
    }
    ctx.systems.patchProfile(guild.id, message.author.id, {
      verifyCode: null,
      verifyCodeExpiresAt: null,
      verifyCodeTries: 0,
      verifyFails: 0,
      verifyFailAt: null,
    });
    const result = await assignRole(guild, member, ctx);
    ctx.systems.markVerified(guild.id, member.id, member.user.tag);
    const roleText = result.roleId && !result.tooHigh ? st(lang, 'act.dm-ok-role', [result.roleId]) : '';
    const lines = [st(lang, 'act.dm-ok', [guild.name, roleText])];
    if (result.tooHigh) lines.push(st(lang, 'act.dm-role-failed'));
    await message.reply({ content: lines.join('\n') }).catch(() => undefined);
    logVerification(ctx, guild.id, member.id, member.user.tag, 'code', true);
    ctx.store.addEvent({
      guildId: guild.id,
      level: 'info',
      module: 'activation',
      message: st(lang, 'act.log', [member.user.tag]),
    });
    const logId = ctx.store.getGuild(guild.id)?.logChannelId;
    if (logId) {
      const channel = guild.channels.cache.get(logId);
      if (channel?.isTextBased()) {
        await channel
          .send({ content: st(lang, 'act.log', [`${member.user.tag} (\`${member.id}\`)`]) })
          .catch(() => undefined);
      }
    }
    return true;
  }
  return false;
}

async function grant(interaction: ButtonInteraction | ModalSubmitInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const cfg = ctx.systems.getGuild(guild.id);
  const member = await guild.members.fetch(interaction.user.id).catch(() => null);
  if (!member) {
    await interaction.reply({ content: st(lang, 'user-not-found'), flags: MessageFlags.Ephemeral });
    return;
  }
  const target = cfg.activation.roleId ? guild.roles.cache.get(cfg.activation.roleId) : null;
  const me = guild.members.me;
  if (target && me) {
    if (member.roles.cache.has(target.id)) {
      ctx.systems.markVerified(guild.id, member.id, member.user.tag);
      await interaction.editReply({ content: st(lang, 'act.already-role', [target.id]) }).catch(() => undefined);
      return;
    }
    if (target.position >= me.roles.highest.position) {
      await interaction.editReply({ content: st(lang, 'act.role-too-high', [target.id]) }).catch(() => undefined);
      return;
    }
    await member.roles.add(target, 'Onyx Core verification').catch(() => undefined);
  }
  ctx.systems.markVerified(guild.id, member.id, member.user.tag);
  const text = st(lang, 'act.ok', [guild.name]);
  if (interaction.deferred || interaction.replied) await interaction.editReply({ content: text }).catch(() => undefined);
  else await interaction.reply({ content: text, flags: MessageFlags.Ephemeral });

  logVerification(ctx, guild.id, member.id, member.user.tag, 'direct', true);
  ctx.store.addEvent({
    guildId: guild.id,
    level: 'info',
    module: 'activation',
    message: st(lang, 'act.log', [member.user.tag]),
  });
  const logId = ctx.store.getGuild(guild.id)?.logChannelId;
  if (logId) {
    const channel = guild.channels.cache.get(logId);
    if (channel?.isTextBased()) {
      await channel
        .send({ content: st(lang, 'act.log', [`${member.user.tag} (\`${member.id}\`)`]) })
        .catch(() => undefined);
    }
  }
}

/** Every attempt lands in the case log, success or failure, with the method used. */
function logVerification(
  ctx: SystemsContext,
  guildId: string,
  userId: string,
  tag: string,
  method: 'code' | 'direct',
  ok: boolean,
): void {
  const lang = langOf(ctx, guildId);
  ctx.store.addCase({
    guildId,
    module: 'system',
    severity: ok ? 'low' : 'medium',
    title: label(lang, ok ? 'Verification passed' : 'Verification failed', ok ? 'تحقق ناجح' : 'تحقق فاشل'),
    detail: label(
      lang,
      `${tag} tried the ${method === 'code' ? 'code' : 'one-click'} gate and ${ok ? 'was let in' : 'did not match the code'}.`,
      `${tag} جرّب بوابة ${method === 'code' ? 'الكود' : 'الضغطة الواحدة'} و${ok ? 'دخل' : 'الكود ما طابق'}.`,
    ),
    actorId: userId,
    actorTag: tag,
    targetId: userId,
    targetTag: tag,
    action: 'verify',
    status: 'resolved',
    evidence: [{ label: label(lang, 'Method', 'الطريقة'), value: method }],
  });
}

export async function handleVerifyButton(interaction: ButtonInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const cfg = ctx.systems.getGuild(guild.id);
  const profile = ctx.systems.getProfile(guild.id, interaction.user.id);
  if (profile?.verified || (cfg.activation.roleId && interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild))) {
    // staff and already-verified members get a quiet answer instead of a second role
    if (profile?.verified) {
      await interaction.reply({ content: st(lang, 'act.already'), flags: MessageFlags.Ephemeral });
      return;
    }
  }
  if (cfg.activation.mode === 'dm') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const member = await guild.members.fetch(interaction.user.id).catch(() => null);
    if (!member) {
      await interaction.editReply({ content: st(lang, 'user-not-found') }).catch(() => undefined);
      return;
    }
    const sent = await sendDmCode(guild, member, ctx);
    await interaction
      .editReply({ content: st(lang, sent.ok ? 'act.dm-sent' : 'act.dm-failed') })
      .catch(() => undefined);
    return;
  }
  if (cfg.activation.mode === 'code') {
    const modal = new ModalBuilder()
      .setCustomId(VERIFY_MODAL)
      .setTitle(st(lang, 'act.code-title'))
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('code')
            .setLabel(st(lang, 'act.code-label'))
            .setPlaceholder(st(lang, 'act.code-hint'))
            .setStyle(TextInputStyle.Short)
            .setMinLength(1)
            .setMaxLength(32)
            .setRequired(true),
        ),
      );
    await interaction.showModal(modal);
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await grant(interaction, ctx);
}

export async function handleVerifyModal(interaction: ModalSubmitInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const cfg = ctx.systems.getGuild(guild.id);
  const given = interaction.fields.getTextInputValue('code').trim();
  if (given.toUpperCase() !== cfg.activation.code.toUpperCase()) {
    const profile = ctx.systems.profile(guild.id, interaction.user.id, interaction.user.tag);
    const windowMs = 10 * 60 * 1000;
    const last = profile.verifyFailAt ? new Date(profile.verifyFailAt).getTime() : 0;
    const fails = Date.now() - last < windowMs ? (profile.verifyFails ?? 0) + 1 : 1;
    ctx.systems.patchProfile(guild.id, interaction.user.id, { verifyFails: fails, verifyFailAt: new Date().toISOString() });
    logVerification(ctx, guild.id, interaction.user.id, interaction.user.tag, 'code', false);
    const left = Math.max(0, (cfg.activation.maxAttempts ?? 5) - fails);
    const body = left > 0 ? st(lang, 'act.code-wrong-left', [left]) : st(lang, 'act.code-locked');
    await interaction.reply({ content: body, flags: MessageFlags.Ephemeral });
    return;
  }
  ctx.systems.patchProfile(guild.id, interaction.user.id, { verifyFails: 0, verifyFailAt: null });
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await grant(interaction, ctx);
}

/** On join: strip roles the gate should not hand out before verification. */
export async function onMemberJoin(member: GuildMember, ctx: SystemsContext): Promise<void> {
  const cfg = ctx.systems.getGuild(member.guild.id);
  if (!cfg.activation.enabled) return;
  const me = member.guild.members.me;
  if (!me) return;
  if (cfg.activation.stripRoles) {
    const removable = member.roles.cache.filter(
      (role) => role.id !== member.guild.id && !role.managed && role.position < me.roles.highest.position,
    );
    if (removable.size) await member.roles.remove(removable, 'Onyx Core verification gate').catch(() => undefined);
  }
  const profile = ctx.systems.profile(member.guild.id, member.id, member.user.tag);
  if (!profile.verified) {
    const lang = langOf(ctx, member.guild.id);
    const t = translator(lang);
    const channel = cfg.activation.channelId ? `<#${cfg.activation.channelId}>` : '';
    await member
      .send({
        content: label(
          lang,
          `Welcome to **${member.guild.name}**. To unlock the server, open ${channel || 'the verification channel'} and press **${t('act.button')}**.`,
          `أهلاً بك في **${member.guild.name}**. عشان تفتح السيرفر، افتح ${channel || 'روم التفعيل'} واضغط **${t('act.button')}**.`,
        ),
      })
      .catch(() => undefined);
  }
}

export const ACTIVATION_PERMS = PermissionFlagsBits.ManageGuild;
