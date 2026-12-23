import { APP_EMOJIS } from './app-emojis';

/* Every emoji the bot sends is a custom app emoji, drawn in the same style as
   the owner's original set: a blue gradient glyph, no plate. Unicode emoji are
   never sent, so replies, embeds, cards and buttons all pull from here. */

export interface AppEmoji {
  id: string;
  name: string;
  animated?: boolean;
}

/** drawn for this bot, same visual language as the original set */
const DRAWN: Record<string, AppEmoji> = {
  play: { id: '1585357877160321234', name: 'onyx_play' },
  pause: { id: '1585357874710970509', name: 'onyx_pause' },
  skip: { id: '1585357882969301263', name: 'onyx_skip' },
  stop: { id: '1585357885217570906', name: 'onyx_stop' },
  loop: { id: '1585357873188306965', name: 'onyx_loop' },
  shuffle: { id: '1585357880838590476', name: 'onyx_shuffle' },
  volume_up: { id: '1585357892452884570', name: 'onyx_volume_up' },
  volume_down: { id: '1585357887872704633', name: 'onyx_volume_down' },
  queue: { id: '1585357879009878056', name: 'onyx_queue' },
  gift: { id: '1585359082846552148', name: 'onyx_gift' },
  warning: { id: '1585358601579405416', name: 'onyx_warning' },
  users: { id: '1585358600098816231', name: 'onyx_users' },
  like: { id: '1585358598265905313', name: 'onyx_like' },
  dislike: { id: '1585358591584637018', name: 'onyx_dislike' },
  flag: { id: '1585358594520653884', name: 'onyx_flag' },
};

/** the owner's original set, copied 1:1 into the application */
const ORIGINAL_NAMES = [
  'accept',
  'apps',
  'ban',
  'bank',
  'bell',
  'boost',
  'broadcast',
  'broom',
  'calendar',
  'card',
  'cart',
  'chart',
  'chat',
  'check',
  'clock',
  'coins',
  'cross',
  'crown',
  'door',
  'edit',
  'event',
  'exchange',
  'eye',
  'file',
  'folder',
  'gamepad',
  'gear',
  'hash',
  'heart',
  'hidden',
  'image',
  'info',
  'join',
  'key',
  'kick',
  'link',
  'lock',
  'mic',
  'minus',
  'music',
  'mute',
  'nick',
  'nitro',
  'onyxicon',
  'order',
  'pay_card',
  'pay_wallet',
  'pin',
  'ping',
  'plus',
  'profit',
  'qty',
  'question',
  'receipt',
  'refresh',
  'reset',
  'review',
];

export const EMOJI: Record<string, AppEmoji> = { ...DRAWN };
for (const name of ORIGINAL_NAMES) {
  const found = (APP_EMOJIS as Record<string, { id: string; animated: boolean }>)[name];
  if (found) EMOJI[name] = { id: found.id, name, animated: found.animated };
}

/** the mention form, for message content and embed text */
export function em(name: string): string {
  const emoji = EMOJI[name];
  if (!emoji) return '';
  return `<${emoji.animated ? 'a' : ''}:${emoji.name}:${emoji.id}>`;
}

/** the object form, for buttons, selects and reactions */
export function emojiRef(name: string): AppEmoji | undefined {
  return EMOJI[name];
}
