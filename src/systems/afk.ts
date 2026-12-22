import { MessageFlags, type ChatInputCommandInteraction, type Message } from 'discord.js';
import type { Lang } from '../i18n';
import type { SystemsContext } from './context';

const langOf = (ctx: SystemsContext, guildId: string): Lang => ctx.store.getGuild(guildId)?.locale ?? 'en';

const say = (lang: Lang, en: string, ar: string): string => (lang === 'ar' ? ar : en);

/** "2h 14m" / "ساعتين و14 دقيقة" - short enough for a chat reply. */
export function humanAway(ms: number, lang: Lang): string {
  const minutes = Math.max(1, Math.round(ms / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  const parts: string[] = [];
  if (days) parts.push(say(lang, `${days}d`, `${days} يوم`));
  if (hours) parts.push(say(lang, `${hours}h`, `${hours} س`));
  if (!days && rest) parts.push(say(lang, `${rest}m`, `${rest} د`));
  return parts.join(' ') || say(lang, 'a moment', 'لحظة');
}

/** /afk - set it, and the same command takes it off again. */
export async function handleAfk(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const reason = (interaction.options.getString('reason') ?? '').trim();
  const current = ctx.systems.afkGet(guild.id, interaction.user.id);

  if (current && !reason) {
    ctx.systems.afkClear(guild.id, interaction.user.id);
    await interaction.reply({
      content: say(lang, `Welcome back. You were away for ${humanAway(Date.now() - Date.parse(current.since), lang)}.`, `حمدًا لله على السلامة. غبت ${humanAway(Date.now() - Date.parse(current.since), lang)}.`),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const entry = ctx.systems.afkSet(guild.id, {
    userId: interaction.user.id,
    tag: interaction.user.tag,
    reason: reason || say(lang, 'Away', 'بعيد'),
    since: new Date().toISOString(),
  });
  await interaction.reply({
    content: say(lang, `You are marked away: ${entry.reason}. I will tell anyone who pings you, and clear it the moment you talk.`, `تم تسجيلك بعيد: ${entry.reason}. أي أحد يذكرك بعلمه، ويتشال أول ما تتكلم.`),
    flags: MessageFlags.Ephemeral,
  });
}

/** Runs on every message in the guild: clears the author's own away flag and
 *  answers anyone who pings a member who is away. */
export async function onAfkMessage(message: Message, ctx: SystemsContext): Promise<void> {
  if (!message.inGuild() || message.author.bot) return;
  const guildId = message.guildId;
  const lang = langOf(ctx, guildId);

  const own = ctx.systems.afkGet(guildId, message.author.id);
  if (own) {
    ctx.systems.afkClear(guildId, message.author.id);
    await message
      .reply({
        content: say(lang, `Welcome back <@${message.author.id}>, you were away for ${humanAway(Date.now() - Date.parse(own.since), lang)}.`, `حمدًا لله على السلامة <@${message.author.id}>، غبت ${humanAway(Date.now() - Date.parse(own.since), lang)}.`),
        allowedMentions: { repliedUser: false },
      })
      .catch(() => undefined);
    return;
  }

  if (!message.mentions.users.size) return;
  const away: Array<{ id: string; since: string; reason: string }> = [];
  for (const user of message.mentions.users.values()) {
    if (user.id === message.author.id || user.bot) continue;
    const entry = ctx.systems.afkGet(guildId, user.id);
    if (entry) away.push({ id: user.id, since: entry.since, reason: entry.reason });
  }
  if (!away.length) return;

  const lines = away.map((row) =>
    say(lang, `<@${row.id}> is away since ${humanAway(Date.now() - Date.parse(row.since), lang)}: ${row.reason}`, `<@${row.id}> بعيد من ${humanAway(Date.now() - Date.parse(row.since), lang)}: ${row.reason}`),
  );
  await message
    .reply({ content: lines.join('\n'), allowedMentions: { repliedUser: false, parse: [] } })
    .catch(() => undefined);
}
