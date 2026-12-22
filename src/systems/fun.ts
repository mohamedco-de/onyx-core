import { type ChatInputCommandInteraction } from 'discord.js';
import type { Lang } from '../i18n';
import type { SystemsContext } from './context';
import { panelEmbed } from './cards';
import { st } from './lang';

const ACTIONS = ['hug', 'pat', 'slap', 'poke', 'kiss', 'bite', 'wave', 'highfive', 'cuddle'] as const;
type Action = (typeof ACTIONS)[number];

const langOf = (ctx: SystemsContext, guildId: string): Lang => ctx.store.getGuild(guildId)?.locale ?? 'en';

interface NekosResponse {
  results?: Array<{ url?: string }>;
}

/** Free public API; when it is down the card simply has no picture. */
async function gif(action: Action): Promise<string | null> {
  try {
    const res = await fetch(`https://nekos.best/api/v2/${action}`, { signal: AbortSignal.timeout(3500) });
    if (!res.ok) return null;
    const data = (await res.json()) as NekosResponse;
    return data.results?.[0]?.url ?? null;
  } catch {
    return null;
  }
}

export async function handleFun(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang = langOf(ctx, guild.id);
  const sub = interaction.options.getSubcommand(true) as Action;
  const target = interaction.options.getUser('user', true);
  if (target.id === interaction.user.id) {
    await interaction.reply({ content: st(lang, 'fun.self') });
    return;
  }
  await interaction.deferReply();
  const url = await gif(sub);
  const line = st(lang, `fun.${sub}`, [interaction.user.toString(), target.toString()]);
  await interaction.editReply({
    embeds: [
      panelEmbed({
        lang,
        title: line.replace(/\*\*/g, ''),
        description: `**${interaction.user.username}** → **${target.username}**`,
        image: url,
      }),
    ],
  });
}

export { ACTIONS as FUN_ACTIONS };
