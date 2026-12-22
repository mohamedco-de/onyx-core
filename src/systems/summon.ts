import { MessageFlags, type ChatInputCommandInteraction, type GuildMember } from 'discord.js';
import type { Lang } from '../i18n';
import type { SystemsContext } from './context';

const say = (lang: Lang, en: string, ar: string): string => (lang === 'ar' ? ar : en);

/** Caller cooldowns live in memory: a restart clears them, which is the
 *  forgiving direction for a member who just used the command. */
const cooldownUntil = new Map<string, number>();

/**
 * /summon - pulls the people you name into the voice channel you are sitting
 * in. A cooldown and a per-call cap keep it a nudge, not a dragnet.
 */
export async function handleSummon(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = ctx.store.getGuild(guild.id)?.locale ?? 'en';
  const cfg = ctx.systems.getGuild(guild.id).summon;

  if (!cfg.enabled) {
    await interaction.reply({ content: say(lang, 'Summon is switched off on this server.', 'الاستدعاء مطفي في هذا السيرفر.'), flags: MessageFlags.Ephemeral });
    return;
  }

  const member = interaction.member as GuildMember | null;
  const channel = member?.voice?.channel ?? null;
  if (!member || !channel) {
    await interaction.reply({ content: say(lang, 'Join a voice channel first, then summon.', 'ادخل قناة صوتية أول، بعدين استدعي.'), flags: MessageFlags.Ephemeral });
    return;
  }

  const key = `${guild.id}:${member.id}`;
  const until = cooldownUntil.get(key) ?? 0;
  if (Date.now() < until) {
    const left = Math.ceil((until - Date.now()) / 1000);
    await interaction.reply({ content: say(lang, `Wait ${left}s before summoning again.`, `انتظر ${left} ثانية قبل ما تستدعي مرة ثانية.`), flags: MessageFlags.Ephemeral });
    return;
  }

  const named = interaction.options.getString('users') ?? '';
  const ids = [...new Set(named.split(/[\s,<>@!]+/).filter((part) => /^\d{15,25}$/.test(part)))].filter((id) => id !== member.id);
  if (!ids.length) {
    await interaction.reply({ content: say(lang, 'Name at least one member: /summon users:@name', 'اذكر عضو على الأقل: /summon users:@اسم'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (ids.length > cfg.maxPerCall) {
    await interaction.reply({ content: say(lang, `You can summon ${cfg.maxPerCall} at a time.`, `تقدر تستدعي ${cfg.maxPerCall} في المرة.`), flags: MessageFlags.Ephemeral });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const moved: string[] = [];
  const skipped: string[] = [];
  for (const id of ids) {
    const target = await guild.members.fetch(id).catch(() => null);
    if (!target || target.user.bot || !target.voice?.channel || target.voice.channelId === channel.id) {
      skipped.push(id);
      continue;
    }
    const ok = await target.voice.setChannel(channel, `Summoned by ${member.user.tag}`).then(() => true).catch(() => false);
    if (ok) moved.push(id);
    else skipped.push(id);
  }

  if (moved.length) cooldownUntil.set(key, Date.now() + Math.max(0, cfg.cooldownSeconds) * 1000);

  if (cfg.dm) {
    for (const id of moved) {
      const target = guild.members.cache.get(id);
      await target
        ?.send(say(lang, `${member.user.tag} summoned you to ${channel.name} in ${guild.name}.`, `${member.user.tag} استدعاك إلى ${channel.name} في ${guild.name}.`))
        .catch(() => undefined);
    }
  }

  const parts: string[] = [];
  if (moved.length) parts.push(say(lang, `Moved into ${channel.name}: ${moved.map((id) => `<@${id}>`).join(' ')}`, `نُقلوا إلى ${channel.name}: ${moved.map((id) => `<@${id}>`).join(' ')}`));
  if (skipped.length) parts.push(say(lang, `Not moved (not in voice, or already here): ${skipped.map((id) => `<@${id}>`).join(' ')}`, `ما نُقلوا (مو في صوت أو موجودين أصلًا): ${skipped.map((id) => `<@${id}>`).join(' ')}`));
  await interaction.editReply({ content: parts.join('\n') || say(lang, 'Nobody to move.', 'ما في أحد ينقل.') });
}
