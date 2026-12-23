import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts, loadImage, type Image } from '@napi-rs/canvas';
import type { GuildMember } from 'discord.js';
import type { Lang } from '../i18n';

/* The badge tracker card, 1800x750: one image per badge, the same shape the
   Control panel posts from its badges menu — the wave plate on the left with
   the current level emblem, and the tracker on the right. Everything here is
   read with the bot's own token: account age and the boost date come from the
   member object, the play/stream counters from our own presence tracking. */

const FONT_DIR = path.join(__dirname, '..', 'web', 'public', 'fonts');
const BADGE_DIR = path.join(__dirname, '..', 'web', 'public', 'badges');
const FAMILY = 'Onyx Badge';
const LATIN = 'Onyx Badge Latin';

let fontsReady = false;
function registerFonts(): void {
  if (fontsReady) return;
  for (const file of [
    'IBMPlexSansArabic-Regular.ttf',
    'IBMPlexSansArabic-Medium.ttf',
    'IBMPlexSansArabic-SemiBold.ttf',
    'IBMPlexSansArabic-Bold.ttf',
  ]) {
    const full = path.join(FONT_DIR, file);
    if (fs.existsSync(full)) GlobalFonts.registerFromPath(full, FAMILY);
  }
  // Latin sub-labels keep a tighter grotesk than the Arabic face
  const latin = path.join(FONT_DIR, 'SpaceGrotesk-700.woff2');
  if (fs.existsSync(latin)) {
    try {
      GlobalFonts.registerFromPath(latin, LATIN);
    } catch {
      /* woff2 may be rejected by the font loader; the Arabic face covers it */
    }
  }
  fontsReady = true;
}

export type BadgeKind = 'nitro' | 'boost' | 'age' | 'stream' | 'time' | 'variety';

export const BADGE_KINDS: BadgeKind[] = ['nitro', 'boost', 'age', 'stream', 'time', 'variety'];

export interface BadgeStats {
  streamSeconds: number;
  gameSeconds: number;
  games: string[];
}

interface Tier {
  key: string;
  label: string;
  /** months for date tiers, hours or games for the counted ones */
  min: number;
}

const AGE_TIERS: Tier[] = ['seed', 'sprout', 'sapling', 'blossom', 'redwood', 'sequoia', 'bristlecone', 'stromatolite', 'primordial'].map(
  (key, index) => ({ key, label: key.charAt(0).toUpperCase() + key.slice(1), min: (index + 1) * 12 }),
);

const BOOST_TIERS: Tier[] = [
  { key: '1m', label: '1 Month', min: 0 },
  { key: '2m', label: '2 Months', min: 2 },
  { key: '3m', label: '3 Months', min: 3 },
  { key: '6m', label: '6 Months', min: 6 },
  { key: '9m', label: '9 Months', min: 9 },
  { key: '12m', label: '12 Months', min: 12 },
  { key: '15m', label: '15 Months', min: 15 },
  { key: '18m', label: '18 Months', min: 18 },
  { key: '24m', label: '24 Months', min: 24 },
];

const NITRO_TIERS: Tier[] = [
  { key: 'stone', label: 'Stone', min: 0 },
  { key: 'bronze', label: 'Bronze', min: 1 },
  { key: 'silver', label: 'Silver', min: 3 },
  { key: 'gold', label: 'Gold', min: 6 },
  { key: 'platinum', label: 'Platinum', min: 12 },
  { key: 'diamond', label: 'Diamond', min: 24 },
  { key: 'emerald', label: 'Emerald', min: 36 },
  { key: 'ruby', label: 'Ruby', min: 60 },
  { key: 'opal', label: 'Opal', min: 72 },
];

const levelTiers = (keys: string[], mins: number[]): Tier[] =>
  keys.map((key, index) => ({ key, label: key.charAt(0).toUpperCase() + key.slice(1), min: mins[index] }));

const STREAM_TIERS = levelTiers(
  ['newcomer', 'fledgling', 'breakout', 'standout', 'trendsetter', 'headliner', 'star', 'sensation', 'visionary', 'phenomenon'],
  [1, 5, 20, 75, 150, 300, 500, 1000, 2000, 5000],
);

const TIME_TIERS = levelTiers(
  ['casual', 'recreational', 'dedicated', 'committed', 'serious', 'devoted', 'seasoned', 'ironclad', 'unshakeable', 'eternal'],
  [1, 5, 20, 75, 150, 300, 500, 1000, 2000, 5000],
);

const VARIETY_TIERS = levelTiers(
  ['sampler', 'dabbler', 'enthusiast', 'ranger', 'explorer', 'adventurer', 'voyager', 'maverick', 'polymath', 'universalist'],
  [2, 5, 10, 15, 20, 30, 40, 60, 80, 100],
);

interface KindSpec {
  titleAr: string;
  titleEn: string;
  tag: string;
  color: string;
  folder: 'misc' | 'nitro' | 'boost';
  unitAr: string;
  unitEn: string;
  labelAr: string;
  labelEn: string;
  /** counted tiers carry a "+" on the header figure, date tiers do not */
  plus: boolean;
}

const SPEC: Record<BadgeKind, KindSpec> = {
  nitro: {
    titleAr: 'شارة النيترو',
    titleEn: 'Nitro Badge',
    tag: 'NITRO BADGE TRACKER',
    color: '#b6ff3b',
    folder: 'nitro',
    unitAr: 'شهر',
    unitEn: 'MONTHS',
    labelAr: 'أشهر النيترو',
    labelEn: 'NITRO MONTHS',
    plus: false,
  },
  boost: {
    titleAr: 'شارة البوست',
    titleEn: 'Boost Badge',
    tag: 'BOOST BADGE TRACKER',
    color: '#ff6bf0',
    folder: 'boost',
    unitAr: 'شهر',
    unitEn: 'MONTHS',
    labelAr: 'أشهر البوست',
    labelEn: 'BOOST MONTHS',
    plus: false,
  },
  age: {
    titleAr: 'شارة عمر الحساب',
    titleEn: 'Account Age Badge',
    tag: 'ACCOUNT AGE BADGE TRACKER',
    color: '#bee0a0',
    folder: 'misc',
    unitAr: 'سنة',
    unitEn: 'YEARS',
    labelAr: 'عمر الحساب',
    labelEn: 'ACCOUNT AGE',
    plus: false,
  },
  stream: {
    titleAr: 'شارة البث',
    titleEn: 'Streaming Badge',
    tag: 'STREAMING BADGE TRACKER',
    color: '#b06bff',
    folder: 'misc',
    unitAr: 'ساعة',
    unitEn: 'HOURS',
    labelAr: 'ساعات البث',
    labelEn: 'STREAMING HOURS',
    plus: true,
  },
  time: {
    titleAr: 'شارة وقت اللعب',
    titleEn: 'Game Time Badge',
    tag: 'GAME TIME BADGE TRACKER',
    color: '#3bd6ff',
    folder: 'misc',
    unitAr: 'ساعة',
    unitEn: 'HOURS',
    labelAr: 'ساعات اللعب',
    labelEn: 'PLAY HOURS',
    plus: true,
  },
  variety: {
    titleAr: 'شارة تنوع الألعاب',
    titleEn: 'Game Variety Badge',
    tag: 'GAME VARIETY BADGE TRACKER',
    color: '#ffb23b',
    folder: 'misc',
    unitAr: 'لعبة',
    unitEn: 'GAMES',
    labelAr: 'ألعاب مختلفة',
    labelEn: 'DIFFERENT GAMES',
    plus: true,
  },
};

export interface BadgeState {
  kind: BadgeKind;
  tiers: Tier[];
  cur: number;
  progress: number;
  /** why there is no level yet, when cur is -1 */
  locked: string;
  headerBig: string;
  headerUnit: string;
  headerLabel: string;
  nextNote: string;
  bottom: string;
}

const t = (lang: Lang, en: string, ar: string): string => (lang === 'ar' ? ar : en);

const addMonths = (from: Date, months: number): Date => {
  const out = new Date(from.getTime());
  const day = out.getDate();
  out.setMonth(out.getMonth() + months);
  if (out.getDate() < day) out.setDate(0);
  return out;
};

const diffMonthsDays = (from: Date, to: Date): { months: number; days: number } => {
  if (to <= from) return { months: 0, days: 0 };
  let months = 0;
  let cursor = new Date(from.getTime());
  while (addMonths(from, months + 1) <= to) months += 1;
  cursor = addMonths(from, months);
  const days = Math.floor((to.getTime() - cursor.getTime()) / 86_400_000);
  return { months, days };
};

const word = (n: number, one: string, two: string, few: string, many: string): string => {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return few;
  return many;
};

const fmt = (value: number): string => value.toLocaleString('en-US');

/** months since a date, for the date-based ladders */
function monthsSince(since: Date, now: Date): number {
  const { months } = diffMonthsDays(since, now);
  return months;
}

function stateForDate(kind: BadgeKind, tiers: Tier[], since: Date | null, now: Date, lang: Lang): BadgeState {
  const ar = lang === 'ar';
  const spec = SPEC[kind];
  if (!since) {
    return {
      kind,
      tiers,
      cur: -1,
      progress: 0,
      locked: t(lang, 'nothing to track yet', 'ما فيه شي نتبعه بعد'),
      headerBig: '—',
      headerUnit: spec.unitEn,
      headerLabel: spec.labelEn,
      nextNote: '',
      bottom: '',
    };
  }
  const months = monthsSince(since, now);
  let cur = -1;
  tiers.forEach((tier, index) => {
    if (months >= tier.min) cur = index;
  });
  const next = tiers[cur + 1] ?? null;
  let progress = 1;
  if (next) {
    const from = cur >= 0 ? addMonths(since, tiers[cur].min) : since;
    const to = addMonths(since, next.min);
    progress = Math.min(1, Math.max(0, (now.getTime() - from.getTime()) / (to.getTime() - from.getTime())));
  }
  const headerTier = tiers[Math.max(cur, 0)];
  const headerBig =
    cur >= 0
      ? kind === 'age'
        ? String(Math.round(headerTier.min / 12))
        : String(headerTier.min)
      : kind === 'age'
        ? String(Math.floor(months / 12))
        : String(months);
  const remain = next ? diffMonthsDays(now, addMonths(since, next.min)) : null;
  let bottom = t(lang, 'you reached the top level of this badge', 'وصلت لأعلى مستوى للشارة');
  if (next && remain) {
    const parts: string[] = [];
    const years = Math.floor(remain.months / 12);
    const rest = remain.months % 12;
    if (years > 0) parts.push(`${years} ${word(years, ar ? 'سنة' : 'year', ar ? 'سنتين' : 'years', ar ? 'سنوات' : 'years', ar ? 'سنة' : 'years')}`);
    if (rest > 0) parts.push(`${rest} ${word(rest, ar ? 'شهر' : 'month', ar ? 'شهرين' : 'months', ar ? 'أشهر' : 'months', ar ? 'شهر' : 'months')}`);
    if (years === 0 && remain.days > 0)
      parts.push(`${remain.days} ${word(remain.days, ar ? 'يوم' : 'day', ar ? 'يومين' : 'days', ar ? 'أيام' : 'days', ar ? 'يوماً' : 'days')}`);
    bottom = `${t(lang, 'left: ', 'باقي لك ')}${parts.join(ar ? ' و' : ' ')}`;
  }
  return {
    kind,
    tiers,
    cur,
    progress,
    locked: '',
    headerBig,
    headerUnit: ar ? spec.unitAr : spec.unitEn,
    headerLabel: ar ? spec.labelAr : spec.labelEn,
    nextNote: next
      ? kind === 'age'
        ? t(lang, `in ${Math.round(next.min / 12)} years`, `بعد ${Math.round(next.min / 12)} سنوات`)
        : t(lang, `at ${next.min} months`, `عند ${next.min} شهر`)
      : t(lang, 'all levels complete', 'اكتملت كل المستويات'),
    bottom,
  };
}

function stateForCount(kind: BadgeKind, tiers: Tier[], value: number, lang: Lang): BadgeState {
  const ar = lang === 'ar';
  const spec = SPEC[kind];
  let cur = -1;
  tiers.forEach((tier, index) => {
    if (value >= tier.min) cur = index;
  });
  const next = tiers[cur + 1] ?? null;
  let progress = 1;
  if (next) {
    const base = cur >= 0 ? tiers[cur].min : 0;
    progress = Math.min(1, Math.max(0, (value - base) / (next.min - base)));
  }
  const headerTier = tiers[Math.max(cur, 0)];
  const unit = ar ? spec.unitAr : spec.unitEn;
  return {
    kind,
    tiers,
    cur,
    progress,
    locked: t(lang, 'nothing tracked yet', 'ما فيه شي متسجل بعد'),
    headerBig: cur >= 0 ? `${fmt(headerTier.min)}+` : fmt(value),
    headerUnit: unit,
    headerLabel: ar ? spec.labelAr : spec.labelEn,
    nextNote: next ? t(lang, `at ${fmt(next.min)} ${unit.toLowerCase()}`, `عند ${fmt(next.min)} ${unit}`) : t(lang, 'all levels complete', 'اكتملت كل المستويات'),
    bottom: next
      ? t(lang, `next badge at ${fmt(next.min)} ${next.min === 1 ? unit.toLowerCase().replace(/s$/, '') : unit.toLowerCase()}`, `الشارة القادمة عند ${fmt(next.min)} ${unit}`)
      : t(lang, 'you reached the top level of this badge', 'وصلت لأعلى مستوى للشارة'),
  };
}

export function badgeState(kind: BadgeKind, member: GuildMember, stats: BadgeStats, lang: Lang, now = new Date()): BadgeState {
  const created = member.user.createdAt ?? new Date(Number((BigInt(member.id) >> 22n) + 1420070400000n));
  if (kind === 'age') return stateForDate('age', AGE_TIERS, created, now, lang);
  if (kind === 'boost') return stateForDate('boost', BOOST_TIERS, member.premiumSince ?? null, now, lang);
  if (kind === 'nitro') return stateForDate('nitro', NITRO_TIERS, null, now, lang);
  if (kind === 'stream') return stateForCount('stream', STREAM_TIERS, Math.floor(stats.streamSeconds / 3600), lang);
  if (kind === 'time') return stateForCount('time', TIME_TIERS, Math.floor(stats.gameSeconds / 3600), lang);
  return stateForCount('variety', VARIETY_TIERS, stats.games.length, lang);
}

/* ---------------------------------------------------------------- render */

const W = 1661;
const H = 692;
const SCALE = 1800 / W;

const artCache = new Map<string, Image | null>();

async function load(full: string, cacheKey: string): Promise<Image | null> {
  if (artCache.has(cacheKey)) return artCache.get(cacheKey) ?? null;
  let image: Image | null = null;
  try {
    image = await loadImage(fs.readFileSync(full));
  } catch {
    image = null;
  }
  artCache.set(cacheKey, image);
  return image;
}

const art = (rel: string): Promise<Image | null> => load(path.join(BADGE_DIR, rel), rel);

const tierArt = (spec: KindSpec, key: string): Promise<Image | null> => art(`tiers/${spec.folder}/${key}.png`);

function roundRect(ctx: any, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function cover(ctx: any, image: Image, x: number, y: number, w: number, h: number): void {
  const scale = Math.max(w / image.width, h / image.height);
  const dw = image.width * scale;
  const dh = image.height * scale;
  ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function contain(ctx: any, image: Image, cx: number, cy: number, size: number): void {
  const scale = Math.min(size / image.width, size / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  ctx.drawImage(image, cx - w / 2, cy - h / 2, w, h);
}

function text(
  ctx: any,
  value: string,
  x: number,
  y: number,
  font: string,
  color: string,
  align: 'left' | 'right' | 'center' = 'right',
  spacing?: string,
): number {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (spacing !== undefined) {
    try {
      ctx.letterSpacing = spacing;
    } catch {
      /* older canvas builds ignore letter spacing */
    }
  }
  ctx.fillText(value, x, y);
  const width = ctx.measureText(value).width;
  if (spacing !== undefined) {
    try {
      ctx.letterSpacing = '0px';
    } catch {
      /* ignore */
    }
  }
  return width;
}

export async function renderBadgeCard(member: GuildMember, state: BadgeState, lang: Lang): Promise<Buffer> {
  registerFonts();
  const ar = lang === 'ar';
  const spec = SPEC[state.kind];
  const accent = spec.color;
  const canvas = createCanvas(1800, Math.round(H * SCALE));
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);

  // plate
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#191d24');
  bg.addColorStop(1, '#0b0d11');
  roundRect(ctx, 0, 0, W, H, 46);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.save();
  roundRect(ctx, 0, 0, W, H, 46);
  ctx.clip();
  const glow = ctx.createRadialGradient(W * 0.75, 0, 20, W * 0.75, 0, 520);
  glow.addColorStop(0, 'rgba(120,170,255,0.10)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // left plate: wave art in Onyx blue, the mark, the level emblem, the level pill
  const wave = await art('bg-wave-mono.png');
  ctx.save();
  roundRect(ctx, 25, 25, 609, 642, 30);
  ctx.clip();
  if (wave) cover(ctx, wave, 25, 25, 609, 642);
  else {
    ctx.fillStyle = '#20252e';
    ctx.fillRect(25, 25, 609, 642);
  }
  ctx.globalCompositeOperation = 'color';
  ctx.fillStyle = '#2f5ea8';
  ctx.fillRect(25, 25, 609, 642);
  ctx.globalCompositeOperation = 'source-over';
  const shade = ctx.createLinearGradient(0, 25, 0, 667);
  shade.addColorStop(0, 'rgba(6,8,12,0.35)');
  shade.addColorStop(0.55, 'rgba(6,8,12,0.15)');
  shade.addColorStop(1, 'rgba(6,8,12,0.72)');
  ctx.fillStyle = shade;
  ctx.fillRect(25, 25, 609, 642);
  ctx.restore();

  text(ctx, 'ONYX', 58, 78, `700 40px "${LATIN}", "${FAMILY}"`, '#ffffff', 'left', '7px');
  text(ctx, 'CORE', 58, 112, `500 19px "${FAMILY}"`, 'rgba(255,255,255,0.6)', 'left', '9px');
  roundRect(ctx, 25, 25, 609, 642, 30);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.stroke();

  const tierIndex = state.cur >= 0 ? state.cur : 0;
  const bigArt = await tierArt(spec, state.tiers[tierIndex].key);
  ctx.beginPath();
  ctx.arc(329, 287, 140, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(14,17,22,0.86)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(329, 287, 112, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(8,10,13,0.9)';
  ctx.fill();
  if (bigArt) contain(ctx, bigArt, 329, 287, 176);

  roundRect(ctx, 196, 518, 266, 102, 30);
  ctx.fillStyle = '#151a21';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.stroke();
  const curLabel = state.cur >= 0 ? state.tiers[state.cur].label : t(lang, 'locked', 'مقفل');
  text(ctx, curLabel.toUpperCase(), 329, 557, `600 34px "${LATIN}", "${FAMILY}"`, '#ffffff', 'center');
  text(ctx, t(lang, 'current level', 'المستوى الحالي'), 329, 598, `400 21px "${FAMILY}"`, '#8b93a1', 'center');

  // header
  const bigWidth = text(ctx, state.headerBig, 715, 89, `600 82px "${FAMILY}"`, '#ffffff', 'left');
  text(ctx, state.headerUnit, 715 + bigWidth + 16, 79, `500 20px "${FAMILY}"`, '#8b93a1', 'left');
  text(ctx, state.headerLabel, 715 + bigWidth + 16, 107, `400 17px "${FAMILY}"`, '#6c7480', 'left');
  text(ctx, ar ? spec.titleAr : spec.titleEn, 1587, 95, `600 41px "${FAMILY}"`, '#ffffff', 'right');
  text(ctx, spec.tag, 1589, 137, `700 19px "${LATIN}"`, accent, 'right', '5px');
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(712, 183, 876, 2);

  // the big figure
  const maxed = state.cur >= 0 && state.cur === state.tiers.length - 1;
  if (state.cur < 0) {
    const zero = text(ctx, '0', 709, 306, `600 150px "${FAMILY}"`, '#ffffff', 'left');
    text(ctx, '%', 709 + zero + 6, 300, `600 60px "${FAMILY}"`, accent, 'left');
  } else if (maxed) {
    text(ctx, 'MAX', 709, 306, `600 150px "${FAMILY}"`, '#ffffff', 'left');
  } else {
    const pct = Math.round(state.progress * 100);
    const width = text(ctx, String(pct), 709, 306, `600 150px "${FAMILY}"`, '#ffffff', 'left');
    text(ctx, '%', 709 + width + 6, 300, `600 60px "${FAMILY}"`, accent, 'left');
  }

  // next level block
  const next = state.tiers[state.cur + 1] ?? null;
  text(ctx, next ? t(lang, 'next badge', 'الشارة القادمة') : t(lang, 'top level', 'أعلى مستوى'), 1462, 224, `400 19px "${FAMILY}"`, '#6c7480');
  text(ctx, next ? next.label.toUpperCase() : 'MAX', 1462, 262, `600 58px "${LATIN}", "${FAMILY}"`, '#ffffff');
  text(ctx, state.nextNote, 1462, 310, `400 19px "${FAMILY}"`, '#6c7480');
  if (next) {
    roundRect(ctx, 1485, 212, 108, 108, 26);
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.stroke();
    const nextArt = await tierArt(spec, next.key);
    if (nextArt) contain(ctx, nextArt, 1539, 266, 76);
  }

  // progress rail
  const bx = 715;
  const bRight = 1592;
  const rail = bRight - bx;
  const by = 420;
  roundRect(ctx, bx, by, rail, 9, 4.5);
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.fill();
  const knob = bRight - rail * Math.max(0, Math.min(1, state.progress));
  if (state.cur >= 0 && state.progress > 0) {
    roundRect(ctx, knob, by, bRight - knob, 9, 4.5);
    ctx.fillStyle = accent;
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(knob, by + 4.5, 12, 0, Math.PI * 2);
  ctx.fillStyle = '#14181e';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = accent;
  ctx.stroke();
  text(ctx, next ? next.label.toUpperCase() : 'MAX', bx, 474, `700 19px "${LATIN}"`, '#6c7480', 'left', '3px');
  text(ctx, (state.cur >= 0 ? state.tiers[state.cur].label : t(lang, 'locked', 'مقفل')).toUpperCase(), bRight, 474, `700 19px "${LATIN}"`, '#6c7480', 'right', '3px');
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(712, 532, 876, 2);

  // footer row
  text(ctx, `@${member.user.username}`, 715, 595, `400 25px "${FAMILY}"`, '#5d6470', 'left');
  const foot = state.cur < 0 ? state.locked : state.bottom;
  if (foot) {
    ctx.save();
    if (ar) ctx.direction = 'rtl';
    text(ctx, foot, bRight, 590, `500 30px "${FAMILY}"`, state.cur < 0 ? '#8b93a1' : '#ffffff', 'right');
    ctx.restore();
  }

  return canvas.encode('png');
}

/* ------------------------------------------------------------ nitro card */

import type { NitroInfo } from './nitro';

/** The Nitro/boost read: what Discord actually hands a bot, perk by perk. */
export async function renderNitroCard(info: NitroInfo, lang: Lang): Promise<Buffer> {
  registerFonts();
  const ar = lang === 'ar';
  const accent = '#b6ff3b';
  const canvas = createCanvas(1800, Math.round(H * SCALE));
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#191d24');
  bg.addColorStop(1, '#0b0d11');
  roundRect(ctx, 0, 0, W, H, 46);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.save();
  roundRect(ctx, 0, 0, W, H, 46);
  ctx.clip();
  const glow = ctx.createRadialGradient(W * 0.75, 0, 20, W * 0.75, 0, 520);
  glow.addColorStop(0, 'rgba(120,255,140,0.08)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  const wave = await art('bg-wave-mono.png');
  ctx.save();
  roundRect(ctx, 25, 25, 609, 642, 30);
  ctx.clip();
  if (wave) cover(ctx, wave, 25, 25, 609, 642);
  else {
    ctx.fillStyle = '#20252e';
    ctx.fillRect(25, 25, 609, 642);
  }
  ctx.globalCompositeOperation = 'color';
  ctx.fillStyle = '#2f5ea8';
  ctx.fillRect(25, 25, 609, 642);
  ctx.globalCompositeOperation = 'source-over';
  const shade = ctx.createLinearGradient(0, 25, 0, 667);
  shade.addColorStop(0, 'rgba(6,8,12,0.35)');
  shade.addColorStop(0.55, 'rgba(6,8,12,0.15)');
  shade.addColorStop(1, 'rgba(6,8,12,0.72)');
  ctx.fillStyle = shade;
  ctx.fillRect(25, 25, 609, 642);
  ctx.restore();

  text(ctx, 'ONYX', 58, 78, `700 40px "${LATIN}", "${FAMILY}"`, '#ffffff', 'left', '7px');
  text(ctx, 'CORE', 58, 112, `500 19px "${FAMILY}"`, 'rgba(255,255,255,0.6)', 'left', '9px');
  roundRect(ctx, 25, 25, 609, 642, 30);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.stroke();

  const emblem = await art('tiers/nitro/stone.png');
  ctx.beginPath();
  ctx.arc(329, 287, 140, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(14,17,22,0.86)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(329, 287, 112, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(8,10,13,0.9)';
  ctx.fill();
  if (emblem) contain(ctx, emblem, 329, 287, 176);

  roundRect(ctx, 176, 518, 306, 102, 30);
  ctx.fillStyle = '#151a21';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.stroke();
  const status = info.nitroSince
    ? t(lang, 'NITRO ACTIVE', 'نيترو مفعّل')
    : info.detected > 0
      ? t(lang, 'NITRO PERKS', 'مستلزمات نيترو')
      : t(lang, 'NO PERKS', 'بدون مستلزمات');
  text(ctx, status, 329, 557, `600 30px "${FAMILY}"`, '#ffffff', 'center');
  text(ctx, t(lang, 'what the bot can see', 'اللي البوت يشوفه'), 329, 598, `400 20px "${FAMILY}"`, '#8b93a1', 'center');

  // header
  const bigWidth = text(ctx, String(info.detected), 715, 89, `600 82px "${FAMILY}"`, '#ffffff', 'left');
  text(ctx, t(lang, 'signals', 'إشارة'), 715 + bigWidth + 16, 79, `500 20px "${FAMILY}"`, '#8b93a1', 'left');
  text(ctx, t(lang, `of ${info.perks.length}`, `من ${info.perks.length}`), 715 + bigWidth + 16, 107, `400 17px "${FAMILY}"`, '#6c7480', 'left');
  text(ctx, t(lang, 'Nitro status', 'حالة النيترو'), 1587, 95, `600 41px "${FAMILY}"`, '#ffffff', 'right');
  text(ctx, 'NITRO STATUS CHECK', 1589, 137, `700 19px "${LATIN}"`, accent, 'right', '5px');
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(712, 183, 876, 2);

  // perk rows
  let y = 232;
  for (const perk of info.perks) {
    ctx.beginPath();
    ctx.arc(1578, y, 7, 0, Math.PI * 2);
    ctx.fillStyle = perk.present ? accent : 'rgba(255,255,255,0.18)';
    ctx.fill();
    text(ctx, ar ? perk.labelAr : perk.labelEn, 1560, y, `500 26px "${FAMILY}"`, perk.present ? '#ffffff' : '#7a828e', 'right');
    text(ctx, ar ? perk.valueAr : perk.valueEn, 900, y, `400 23px "${FAMILY}"`, perk.present ? '#b9c2d0' : '#5b636e', 'left');
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(880, y + 26, 712, 1);
    y += 58;
  }

  // boost strip
  const strip = 528;
  const nitroValue = info.nitroSince
    ? `${new Date(info.nitroSince).toISOString().slice(0, 10)}${info.nitroTenureMonths != null ? ` · ${t(lang, `${info.nitroTenureMonths} mo`, `${info.nitroTenureMonths} شهر`)}` : ''}`
    : info.nitroTenureMonths != null
      ? t(lang, `${info.nitroTenureMonths} months by badge`, `${info.nitroTenureMonths} شهر من الشارة`)
      : t(lang, 'not readable', 'غير مقروء');
  const cells: Array<{ label: string; value: string }> = [
    { label: t(lang, 'nitro since', 'النيترو من'), value: nitroValue },
    {
      label: t(lang, 'boost since', 'البوست من'),
      value: info.premiumSince
        ? new Date(info.premiumSince).toISOString().slice(0, 10)
        : t(lang, 'none', 'لا يوجد'),
    },
    {
      label: t(lang, 'server boosts', 'بوستات السيرفر'),
      value: info.inGuild ? `${info.guildBoosts} · ${t(lang, `tier ${info.guildTier}`, `مستوى ${info.guildTier}`)}` : t(lang, 'not in this server', 'مو بالسيرفر'),
    },
  ];
  cells.forEach((cell, index) => {
    const x = 715 + index * 296;
    roundRect(ctx, x, strip, 280, 84, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.stroke();
    text(ctx, cell.label, x + 20, strip + 26, `400 17px "${FAMILY}"`, '#6c7480', 'left');
    text(ctx, cell.value, x + 20, strip + 56, `600 22px "${FAMILY}"`, '#e6ebf2', 'left');
  });

  text(ctx, `@${info.username}`, 715, 654, `400 25px "${FAMILY}"`, '#5d6470', 'left');
  ctx.save();
  if (ar) ctx.direction = 'rtl';
  text(
    ctx,
    info.nitroSource === 'user'
      ? t(lang, 'nitro read from the profile endpoint', 'النيترو مقروء من profile endpoint')
      : t(lang, 'nitro read from public cosmetics — no user token set', 'النيترو مقروء من الـcosmetics العامة — ما فيه توكن مستخدم'),
    1592,
    654,
    `400 18px "${FAMILY}"`,
    '#5d6470',
    'right',
  );
  ctx.restore();

  return canvas.encode('png');
}
