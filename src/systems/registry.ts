import type { Lang } from '../i18n';

/** One catalogue for the whole command surface. The bot's /help command and the
 *  dashboard's Commands page both read this, so what a member sees in Discord and
 *  what an admin sees on the site can never drift apart.
 *
 *  `needs` is the one thing that must exist before the command can do its job
 *  (a panel channel, a log channel, a role). Empty means it works out of the box. */

export type CommandCategory = 'protection' | 'moderation' | 'cases' | 'settings' | 'tools' | 'community';

export interface CommandEntry {
  name: string;
  category: CommandCategory;
  /** the Discord permission the command itself asks for, in words */
  permission: { en: string; ar: string };
  description: { en: string; ar: string };
  subcommands?: Array<{ name: string; description: { en: string; ar: string } }>;
  /** what has to be configured first; null when nothing does */
  needs?: { en: string; ar: string } | null;
  /** every command listed here is wired to a handler; false is never shipped */
  live: boolean;
}

const bi = (en: string, ar: string) => ({ en, ar });

export const COMMANDS: CommandEntry[] = [
  {
    name: 'onyx',
    category: 'protection',
    permission: bi('Manage Server', 'إدارة السيرفر'),
    description: bi('The core panel: posture, modules, lockdown, language, whitelist.', 'لوحة الأساس: الحالة، الوحدات، القفل، اللغة، القائمة البيضاء.'),
    subcommands: [
      { name: 'panel', description: bi('Post the control panel in this channel.', 'انشر لوحة التحكم في هذا الروم.') },
      { name: 'setup', description: bi('Set the master log channel.', 'حدد روم السجل الرئيسي.') },
      { name: 'module', description: bi('Turn one protection module on or off.', 'شغّل أو أطفئ وحدة حماية.') },
      { name: 'lockdown', description: bi('Freeze the server now, or lift it.', 'جمّد السيرفر الآن، أو فك التجميد.') },
      { name: 'whitelist add|remove|list', description: bi('Members the protection never touches.', 'أعضاء الحماية ما تلمسهم.') },
      { name: 'case', description: bi('Read one case in full.', 'اقرأ حالة كاملة.') },
      { name: 'cases', description: bi('Recent cases in this server.', 'آخر الحالات في السيرفر.') },
      { name: 'setlang', description: bi('Switch the bot between Arabic and English.', 'بدّل البوت بين العربي والإنجليزي.') },
      { name: 'automod', description: bi('Push the filter rules into Discord AutoMod.', 'ارسل قواعد الفلترة إلى أوتو مود ديسكورد.') },
      { name: 'status', description: bi('Gateway latency and uptime.', 'سرعة الاتصال ومدة التشغيل.') },
    ],
    live: true,
  },
  {
    name: 'protect',
    category: 'protection',
    permission: bi('Manage Server', 'إدارة السيرفر'),
    description: bi('Tune anti-nuke, anti-raid and anti-spam from Discord.', 'اضبط مكافحة التخريب والدخول الجماعي والسبام من ديسكورد.'),
    subcommands: [
      { name: 'status', description: bi('Every module with its thresholds and punishment.', 'كل وحدة مع حدودها وعقوبتها.') },
      { name: 'antinuke', description: bi('Punishment and burst limit for destructive admins.', 'العقوبة وحد الانفجار للمشرفين المخربين.') },
      { name: 'antiraid', description: bi('Join rate, account age and lockdown on raid.', 'معدل الدخول وعمر الحساب والقفل عند الهجوم.') },
      { name: 'antispam', description: bi('Message rate, duplicates and mention limit.', 'معدل الرسائل والتكرار وحد المنشن.') },
    ],
    live: true,
  },
  {
    name: 'mod',
    category: 'moderation',
    permission: bi('depends on the action; the bot also needs its role above theirs', 'حسب الأمر؛ ورتبة البوت فوق رتبتهم'),
    description: bi('Ban, kick, timeout, warn, purge, slowmode, lock and role changes.', 'حظر، طرد، تايم أوت، تحذير، حذف، سلو مود، قفل وتغيير رتب.'),
    subcommands: [
      { name: 'ban', description: bi('Ban a member, optionally clearing their messages.', 'احظر عضو، مع خيار حذف رسائله.') },
      { name: 'unban', description: bi('Lift a ban by user id.', 'فك الحظر بمعرف المستخدم.') },
      { name: 'kick', description: bi('Remove a member from the server.', 'اطرد عضو من السيرفر.') },
      { name: 'timeout', description: bi('Mute for a set number of minutes.', 'أعطِ تايم أوت بعدد دقائق.') },
      { name: 'untimeout', description: bi('Lift a timeout early.', 'شيل التايم أوت قبل وقته.') },
      { name: 'warn', description: bi('Record a warning on a member.', 'سجّل تحذير على عضو.') },
      { name: 'warnings', description: bi('List a member warnings.', 'اعرض تحذيرات عضو.') },
      { name: 'clearwarnings', description: bi('Wipe every warning on a member.', 'امسح كل تحذيرات عضو.') },
      { name: 'purge', description: bi('Delete the last 1 to 100 messages here.', 'احذف آخر ١ إلى ١٠٠ رسالة هنا.') },
      { name: 'slowmode', description: bi('Set the channel slowmode in seconds.', 'حدد السلو مود بالثواني.') },
      { name: 'lock', description: bi('Stop members from sending messages.', 'امنع الأعضاء من الإرسال.') },
      { name: 'unlock', description: bi('Let members send messages again.', 'ارجع اسمح بالإرسال.') },
      { name: 'role', description: bi('Add or remove one role from a member.', 'أضف أو اشل رتبة من عضو.') },
      { name: 'nick', description: bi('Rename a member, or reset their name.', 'غيّر لقب عضو أو صفّره.') },
    ],
    live: true,
  },
  {
    name: 'whois',
    category: 'cases',
    permission: bi('Read Message History', 'قراءة سجل الرسائل'),
    description: bi('Everything about one member on a single card: join date, roles, warnings, cases.', 'كل شي عن عضو في كارد واحد: تاريخ الدخول، الرتب، التحذيرات، الحالات.'),
    live: true,
  },
  {
    name: 'history',
    category: 'cases',
    permission: bi('Read Message History', 'قراءة سجل الرسائل'),
    description: bi('Every moderation action taken on a member, newest first.', 'كل إجراء إداري على عضو، الأحدث أولاً.'),
    live: true,
  },
  {
    name: 'logs',
    category: 'settings',
    permission: bi('Manage Server', 'إدارة السيرفر'),
    description: bi('Point each log stream at a channel, or read the current routing.', 'وجّه كل نوع سجل إلى روم، أو اعرض التوجيه الحالي.'),
    subcommands: [
      { name: 'set', description: bi('Set the channel for moderation, members, messages or welcome.', 'حدد روم السجل للإدارة أو الأعضاء أو الرسائل أو الترحيب.') },
      { name: 'show', description: bi('Show where every log stream currently goes.', 'اعرض وين يروح كل نوع سجل الآن.') },
    ],
    live: true,
  },
  {
    name: 'prefix',
    category: 'settings',
    permission: bi('Manage Server', 'إدارة السيرفر'),
    description: bi('Read or change the text prefix the bot answers to.', 'اقرأ أو غيّر بادئة الأوامر النصية.'),
    live: true,
  },
  {
    name: 'roles',
    category: 'settings',
    permission: bi('Manage Roles', 'إدارة الرتب'),
    description: bi('Self-assign role menu: members pick their own roles from one panel.', 'قائمة رتب ذاتية: الأعضاء يختارون رتبهم من بانل واحد.'),
    subcommands: [
      { name: 'add', description: bi('Add a role to the menu.', 'أضف رتبة للقائمة.') },
      { name: 'remove', description: bi('Take a role off the menu.', 'اشل رتبة من القائمة.') },
      { name: 'panel', description: bi('Post or refresh the menu in a channel.', 'انشر أو حدّث القائمة في روم.') },
      { name: 'list', description: bi('See what is on the menu.', 'اعرض اللي في القائمة.') },
    ],
    needs: bi('A role below the bot’s own top role', 'رتبة تحت أعلى رتبة للبوت'),
    live: true,
  },
  {
    name: 'say',
    category: 'tools',
    permission: bi('Manage Messages', 'إدارة الرسائل'),
    description: bi('Send a message as the bot, plain or in the Onyx card style.', 'أرسل رسالة بالبوت، عادية أو بستايل كارد أونكس.'),
    live: true,
  },
  {
    name: 'embed',
    category: 'tools',
    permission: bi('Manage Messages', 'إدارة الرسائل'),
    description: bi('Build an Onyx card: title, body, colour, footer and image.', 'اصنع كارد أونكس: عنوان، نص، لون، تذييل وصورة.'),
    live: true,
  },
  {
    name: 'announce',
    category: 'tools',
    permission: bi('Manage Messages', 'إدارة الرسائل'),
    description: bi('Announcement card with an optional role ping.', 'كارد إعلان مع تنبيه رتبة اختياري.'),
    live: true,
  },
  {
    name: 'poll',
    category: 'tools',
    permission: bi('Manage Messages', 'إدارة الرسائل'),
    description: bi('Native Discord poll with up to five answers and a timer.', 'تصويت ديسكورد أصلي بخمس إجابات كحد أقصى ومؤقت.'),
    live: true,
  },
  {
    name: 'userinfo',
    category: 'tools',
    permission: bi('Read Message History', 'قراءة سجل الرسائل'),
    description: bi('Account and membership facts.', 'بيانات الحساب والعضوية.'),
    live: true,
  },
  {
    name: 'serverinfo',
    category: 'tools',
    permission: bi('Read Message History', 'قراءة سجل الرسائل'),
    description: bi('Server facts: owner, counts, boosts, creation date.', 'بيانات السيرفر: المالك، الأعداد، البوستات، تاريخ الإنشاء.'),
    live: true,
  },
  {
    name: 'avatar',
    category: 'tools',
    permission: bi('Read Message History', 'قراءة سجل الرسائل'),
    description: bi('Global and server avatar at full size.', 'الأفتار العام وأفتار السيرفر بالحجم الكامل.'),
    live: true,
  },
  {
    name: 'banner',
    category: 'tools',
    permission: bi('Read Message History', 'قراءة سجل الرسائل'),
    description: bi('A member’s profile banner and its colour.', 'بانر العضو ولونه.'),
    live: true,
  },
  {
    name: 'ping',
    category: 'tools',
    permission: bi('none', 'بدون'),
    description: bi('Gateway latency and uptime.', 'سرعة الاتصال ومدة التشغيل.'),
    live: true,
  },
  {
    name: 'emoji',
    category: 'tools',
    permission: bi('Manage Expressions', 'إدارة التعبيرات'),
    description: bi('Upload an emoji or sticker from a link or attachment, and see the caps left.', 'ارفع إيموجي أو ستيكر من رابط أو مرفق، وشوف الحد الباقي.'),
    subcommands: [
      { name: 'add', description: bi('Add one emoji or sticker.', 'أضف إيموجي أو ستيكر واحد.') },
      { name: 'list', description: bi('How many are used, and what is left.', 'كم مستخدم وكم باقي من الحد.') },
    ],
    needs: bi('Manage Expressions permission', 'صلاحية إدارة التعبيرات'),
    live: true,
  },
  {
    name: 'event',
    category: 'tools',
    permission: bi('Manage Events', 'إدارة الأحداث'),
    description: bi('Scheduled server events: create, list, delete.', 'أحداث السيرفر المجدولة: إنشاء، عرض، حذف.'),
    subcommands: [
      { name: 'create', description: bi('Schedule an event with a start time and place.', 'جدول حدث بوقت ومكان.') },
      { name: 'list', description: bi('Upcoming events with links.', 'الأحداث القادمة مع روابطها.') },
      { name: 'delete', description: bi('Cancel an event by name.', 'ألغِ حدث بالاسم.') },
    ],
    needs: bi('Manage Events permission', 'صلاحية إدارة الأحداث'),
    live: true,
  },
  {
    name: 'reset',
    category: 'settings',
    permission: bi('Administrator', 'مسؤول كامل'),
    description: bi('Wipe a member or the whole server, after typing the confirmation word.', 'صفّر عضو أو السيرفر كامل، بعد كتابة كلمة التأكيد.'),
    subcommands: [
      { name: 'member', description: bi('Clear one member warnings, XP and balance; cases stay.', 'امسح تحذيرات عضو و XP ورصيده؛ الحالات تبقى.') },
      { name: 'server', description: bi('Clear every profile and warning in this server.', 'امسح كل الملفات والتحذيرات في السيرفر.') },
    ],
    needs: bi('Nothing; it asks you to type the confirmation', 'ما يحتاج شي؛ يطلب منك كتابة التأكيد'),
    live: true,
  },
  {
    name: 'bot',
    category: 'settings',
    permission: bi('Bot owner only', 'مالك البوت فقط'),
    description: bi('Change the bot avatar, banner, username and status.', 'غيّر أفاتار البوت والبنر والاسم والحالة.'),
    subcommands: [
      { name: 'avatar', description: bi('From a link or attachment.', 'من رابط أو مرفق.') },
      { name: 'banner', description: bi('From a link or attachment.', 'من رابط أو مرفق.') },
      { name: 'name', description: bi('New username, 2 to 32 characters.', 'اسم جديد، من 2 إلى 32 حرف.') },
      { name: 'status', description: bi('Activity text, type and presence.', 'نص الحالة ونوعها والحضور.') },
    ],
    needs: bi('OWNER_IDS in the bot environment', 'OWNER_IDS في إعدادات البوت'),
    live: true,
  },
  {
    name: 'help',
    category: 'tools',
    permission: bi('none', 'بدون'),
    description: bi('This catalogue, grouped the same way the dashboard groups it.', 'هذا الجرد، مرتب بنفس ترتيب الداشبورد.'),
    live: true,
  },
  {
    name: 'afk',
    category: 'tools',
    permission: bi('none', 'بدون'),
    description: bi('Set an away note; the bot answers anyone who pings you.', 'حدد سبب غياب؛ البوت يرد على اللي يذكرك.'),
    live: true,
  },
  {
    name: 'summon',
    category: 'tools',
    permission: bi('Mention Everyone', 'منشن الجميع'),
    description: bi('Call up to three members into the channel you are in.', 'نادِ حتى ثلاثة أعضاء للروم اللي أنت فيه.'),
    live: true,
  },
  {
    name: 'verify',
    category: 'community',
    permission: bi('Manage Server', 'إدارة السيرفر'),
    description: bi('The verification gate: one button, a code or one click, and the role the owner picked.', 'بوابة التحقق: زر واحد، كود أو ضغطة، والرتبة اللي يحددها المالك.'),
    subcommands: [
      { name: 'setup', description: bi('Role, method, code, panel channel and how many wrong tries are allowed.', 'الرتبة، الطريقة، الكود، روم البانل، وعدد المحاولات الغلط.') },
      { name: 'panel', description: bi('Post the verification card with its button.', 'انشر كارد التحقق بزرّه.') },
      { name: 'toggle', description: bi('Turn the gate on or off.', 'شغّل أو أطفئ البوابة.') },
      { name: 'status', description: bi('Show the current gate settings.', 'اعرض إعدادات البوابة.') },
    ],
    needs: bi('A role below the bot’s own top role', 'رتبة تحت أعلى رتبة للبوت'),
    live: true,
  },
  {
    name: 'economy',
    category: 'community',
    permission: bi('none', 'بدون'),
    description: bi('Coins: balance, daily, work, pay, shop, inventory.', 'العملات: الرصيد، اليومي، الشغل، التحويل، المتجر، المخزون.'),
    needs: bi('Economy on in the dashboard', 'تشغيل الاقتصاد من الداشبورد'),
    live: true,
  },
  {
    name: 'profile',
    category: 'community',
    permission: bi('none', 'بدون'),
    description: bi('A member card with level, balance and rank.', 'كارد عضو فيه المستوى والرصيد والترتيب.'),
    live: true,
  },
  {
    name: 'top',
    category: 'community',
    permission: bi('none', 'بدون'),
    description: bi('Leaderboards: balance, level or voice time.', 'المتصدرون: الرصيد أو المستوى أو وقت الفويس.'),
    live: true,
  },
  {
    name: 'ticket',
    category: 'community',
    permission: bi('Manage Channels', 'إدارة الرومات'),
    description: bi('Support tickets with a panel, claim, close and transcripts.', 'تكتات دعم مع بانل واستلام وإغلاق وترانسكريبت.'),
    subcommands: [
      { name: 'setup', description: bi('Category, panel channel, staff role, log.', 'الكاتيجوري، روم البانل، رتبة الدعم، السجل.') },
      { name: 'panel', description: bi('Post the open-a-ticket panel.', 'انشر بانل فتح التكت.') },
      { name: 'claim', description: bi('Claim the ticket you are in.', 'استلم التكت اللي أنت فيه.') },
      { name: 'add | remove', description: bi('Add or remove a member from the ticket.', 'أضف أو اشل عضو من التكت.') },
      { name: 'close', description: bi('Close the ticket and log the transcript.', 'اقفل التكت وسجّل الترانسكريبت.') },
    ],
    needs: bi('Ticket setup in the dashboard or /ticket setup', 'إعداد التكت من الداشبورد أو /ticket setup'),
    live: true,
  },
  {
    name: 'giveaway',
    category: 'community',
    permission: bi('Manage Events', 'إدارة الفعاليات'),
    description: bi('Timed giveaways with an entry button, reroll and list.', 'جيف أوايات بمؤقت مع زر دخول وإعادة سحب وقائمة.'),
    live: true,
  },
  {
    name: 'voice',
    category: 'community',
    permission: bi('Manage Channels', 'إدارة الرومات'),
    description: bi('Temporary voice rooms: hub, rename, limit, transfer, claim.', 'رومات فويس مؤقتة: هَب، تسمية، حد، نقل، استلام.'),
    needs: bi('A hub voice channel in the dashboard', 'روم فويس هَب من الداشبورد'),
    live: true,
  },
  {
    name: 'music',
    category: 'community',
    permission: bi('none', 'بدون'),
    description: bi('Play, skip, queue, loop and volume through the Lavalink node.', 'شغّل، تخطَّ، القائمة، التكرار والصوت عبر عقدة لافالينك.'),
    needs: bi('A voice channel you are in', 'روم فويس تكون فيه'),
    live: true,
  },
  {
    name: 'fun',
    category: 'community',
    permission: bi('none', 'بدون'),
    description: bi('Hug, pat, slap, poke, kiss, bite, wave, highfive, cuddle.', 'حضن، تربيت، كف، نكز، بوسة، عض، تلويح، كفّ عالي، عناق.'),
    live: true,
  },
];

export const CATEGORY_ORDER: CommandCategory[] = ['protection', 'moderation', 'cases', 'settings', 'tools', 'community'];

export const CATEGORY_LABEL: Record<CommandCategory, { en: string; ar: string }> = {
  protection: { en: 'Protection', ar: 'الحماية' },
  moderation: { en: 'Moderation', ar: 'الإدارة' },
  cases: { en: 'Cases', ar: 'الحالات' },
  settings: { en: 'Settings', ar: 'الإعدادات' },
  tools: { en: 'Tools', ar: 'الأدوات' },
  community: { en: 'Community', ar: 'المجتمع' },
};

export function commandRows(lang: Lang) {
  return COMMANDS.map((entry) => ({
    name: entry.name,
    category: entry.category,
    categoryLabel: CATEGORY_LABEL[entry.category][lang],
    permission: entry.permission[lang],
    description: entry.description[lang],
    subcommands: (entry.subcommands ?? []).map((sub) => ({ name: sub.name, description: sub.description[lang] })),
    needs: entry.needs ? entry.needs[lang] : null,
    live: entry.live,
  }));
}

export function groupedCommands(lang: Lang) {
  return CATEGORY_ORDER.map((category) => ({
    key: category,
    label: CATEGORY_LABEL[category][lang],
    rows: commandRows(lang).filter((row) => row.category === category),
  })).filter((group) => group.rows.length > 0);
}

/** Commands that also answer as a plain text message with the guild prefix.
 *  Kept short on purpose: reads only, nothing that changes the server. */
export const PREFIX_COMMANDS = ['ping', 'help', 'avatar', 'userinfo', 'serverinfo', 'banner'] as const;

export const totalCommands = (): { commands: number; subcommands: number } => ({
  commands: COMMANDS.length,
  subcommands: COMMANDS.reduce((sum, entry) => sum + (entry.subcommands?.length ?? 0), 0),
});
