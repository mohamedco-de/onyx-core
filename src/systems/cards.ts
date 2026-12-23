import {
  ActionRowBuilder,
  ButtonBuilder,
  ContainerBuilder,
  EmbedBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
  type ButtonStyle,
} from 'discord.js';
import config from '../config';
import type { Lang } from '../i18n';
import { st } from './lang';

export const BLUE = config.brand.color;

/** Footer every card carries: the name a member knows, then where it lives. */
export function brandFooter(): string {
  const host = (() => {
    try {
      return new URL(config.baseUrl).host;
    } catch {
      return config.baseUrl;
    }
  })();
  return `${config.brand.name} · ${host}`;
}
export const BLUE_SOFT = config.brand.colorSoft;
export const GREEN = 0x34d399;
export const RED = 0xef4444;
export const AMBER = 0xfbbf24;

/** Classic embed card, used for anything a member reads and acts on. */
export function panelEmbed(input: {
  lang: Lang;
  title: string;
  description: string;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  thumbnail?: string | null;
  image?: string | null;
  footer?: string;
  color?: number;
}): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(input.color ?? BLUE)
    .setAuthor({ name: config.brand.name, iconURL: `${config.baseUrl}/static/img/mark-96.png` })
    .setTitle(input.title)
    .setDescription(input.description.slice(0, 4000))
    .setFooter({ text: input.footer ?? brandFooter() })
    .setTimestamp();
  if (input.fields?.length) embed.addFields(input.fields.slice(0, 25));
  if (input.thumbnail) embed.setThumbnail(input.thumbnail);
  if (input.image) embed.setImage(input.image);
  return embed;
}

/** Components V2 card: banner, body, buttons. The house style for announcements. */
export function brandCard(input: {
  lang: Lang;
  body: string;
  banner?: string;
  buttons?: ActionRowBuilder<ButtonBuilder>;
  accent?: number;
}): ContainerBuilder {
  const card = new ContainerBuilder().setAccentColor(input.accent ?? BLUE);
  const banner = input.banner ?? `${config.baseUrl}/static/img/card-banner.png`;
  card.addMediaGalleryComponents(
    new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(banner).setDescription(config.brand.name)),
  );
  card.addTextDisplayComponents(new TextDisplayBuilder().setContent(input.body.slice(0, 3900)));
  if (input.buttons) {
    card.addSeparatorComponents(new SeparatorBuilder().setDivider(true));
    card.addActionRowComponents(input.buttons);
  }
  return card;
}

export function button(input: {
  id: string;
  label: string;
  style?: ButtonStyle;
  emoji?: string;
  disabled?: boolean;
}): ButtonBuilder {
  const built = new ButtonBuilder().setCustomId(input.id).setLabel(input.label).setStyle(input.style ?? 2);
  if (input.emoji) built.setEmoji(input.emoji);
  if (input.disabled) built.setDisabled(true);
  return built;
}

/** A ten-cell progress bar, used on profile and level cards. */
export function bar(value: number, max: number, size = 10): string {
  const ratio = max <= 0 ? 0 : Math.min(1, Math.max(0, value / max));
  const filled = Math.round(ratio * size);
  return `${'▰'.repeat(filled)}${'▱'.repeat(size - filled)}`;
}

export function xpNeeded(level: number): number {
  return 100 + (level - 1) * 75;
}

export function timeLeft(iso: string, lang: Lang): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return lang === 'ar' ? 'الآن' : 'now';
  const mins = Math.round(ms / 60000);
  if (mins < 60) return lang === 'ar' ? `${mins} دقيقة` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return lang === 'ar' ? `${hours} ساعة` : `${hours}h`;
  return lang === 'ar' ? `${Math.floor(hours / 24)} يوم` : `${Math.floor(hours / 24)}d`;
}

export function label(lang: Lang, en: string, ar: string): string {
  return lang === 'ar' ? ar : en;
}

export { st };
