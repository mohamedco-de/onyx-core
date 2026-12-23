import type { ModuleKey } from '../types';

/* Declarative option schema for the module settings pages. Every row here is a
   real field of GuildModules that the protection engine reads, so nothing on
   these pages is decorative: each control writes its own config path and the
   page reloads from the server with the saved value. */

export type FieldType = 'toggle' | 'select' | 'number' | 'text' | 'channel' | 'role' | 'roleList';
type Text = { en: string; ar: string };

export interface Field {
  path: string;
  type: FieldType;
  label: Text;
  hint?: Text;
  options?: Array<{ value: string; label: Text }>;
  min?: number;
  max?: number;
  unit?: Text;
}

export interface Tab {
  id: string;
  label: Text;
  fields: Field[];
}

const on = (en: string, ar: string): Text => ({ en, ar });

export const MODULE_TABS: Record<ModuleKey, Tab[]> = {
  antinuke: [
    {
      id: 'settings',
      label: on('Settings', 'الإعدادات'),
      fields: [
        { path: 'enabled', type: 'toggle', label: on('Module armed', 'الموديول شغّال'), hint: on('Turn the whole module on or off. Off means the engine ignores every anti-nuke event.', 'تشغيل أو إيقاف الموديول بالكامل. لو مطفي، المحرك يتجاهل كل أحداث التخريب.') },
        {
          path: 'punishment', type: 'select', label: on('Punishment', 'العقوبة'),
          hint: on('What happens to the account that trips a threshold.', 'اللي يصير بالحساب اللي يتجاوز الحد.'),
          options: [
            { value: 'ban', label: on('Ban', 'بان') },
            { value: 'kick', label: on('Kick', 'كيك') },
            { value: 'timeout', label: on('Timeout', 'تايم أوت') },
          ],
        },
      ],
    },
    {
      id: 'restore',
      label: on('Auto-restore', 'الاسترجاع التلقائي'),
      fields: [
        { path: 'options.restore', type: 'toggle', label: on('Rebuild deleted channels and roles', 'إعادة بناء الرومات والرتب المحذوفة'), hint: on('A snapshot of the server is kept every ten minutes; anything deleted is rebuilt from it and the case is logged.', 'نسخة من السيرفر بتتحفظ كل ١٠ دقايق، وأي حاجة تتمسح بتتبني تاني منها وبتتسجل حالة.') },
      ],
    },
    {
      id: 'thresholds',
      label: on('Thresholds', 'الحدود'),
      fields: [
        { path: 'burst.count', type: 'number', label: on('Burst actions per minute', 'عدد الإجراءات في الدقيقة'), hint: on('Any mix of destructive actions from one account inside a minute.', 'أي خلط من إجراءات تخريبية من حساب واحد خلال دقيقة.'), min: 1, max: 100 },
        { path: 'burst.windowMs', type: 'number', label: on('Burst window (seconds)', 'مدة النافذة (ثانية)'), hint: on('How long the burst counter keeps counting.', 'كم مدة عدّاد الإجراءات المتتابعة.'), min: 5, max: 3600 },
        { path: 'thresholds.channelDelete.count', type: 'number', label: on('Channel deletes', 'حذف الرومات'), min: 1, max: 50 },
        { path: 'thresholds.roleDelete.count', type: 'number', label: on('Role deletes', 'حذف الرتب'), min: 1, max: 50 },
        { path: 'thresholds.ban.count', type: 'number', label: on('Bans', 'البنات'), min: 1, max: 50 },
        { path: 'thresholds.kick.count', type: 'number', label: on('Kicks', 'الكيكات'), min: 1, max: 50 },
        { path: 'thresholds.channelCreate.count', type: 'number', label: on('Channel creates', 'إنشاء الرومات'), min: 1, max: 50 },
        { path: 'thresholds.roleCreate.count', type: 'number', label: on('Role creates', 'إنشاء الرتب'), min: 1, max: 50 },
        { path: 'thresholds.webhookCreate.count', type: 'number', label: on('Webhook creates', 'إنشاء الويب هوك'), min: 1, max: 50 },
        { path: 'thresholds.emojiDelete.count', type: 'number', label: on('Emoji deletes', 'حذف الإيموجي'), min: 1, max: 50 },
      ],
    },
  ],
  antiraid: [
    {
      id: 'settings',
      label: on('Settings', 'الإعدادات'),
      fields: [
        { path: 'enabled', type: 'toggle', label: on('Module armed', 'الموديول شغّال') },
        {
          path: 'punishment', type: 'select', label: on('Punishment', 'العقوبة'),
          options: [
            { value: 'kick', label: on('Kick', 'كيك') },
            { value: 'ban', label: on('Ban', 'بان') },
            { value: 'timeout', label: on('Timeout', 'تايم أوت') },
          ],
        },
        { path: 'lockdown', type: 'toggle', label: on('Lock the server during a raid', 'قفل السيرفر وقت الهجوم'), hint: on('Locks the channels the bot can manage until the raid window ends.', 'يقفل الرومات اللي البوت يقدر يديرها لحد ما تخلص نافذة الهجوم.') },
        { path: 'strictNewAccounts', type: 'toggle', label: on('Strict new accounts', 'تشديد على الحسابات الجديدة'), hint: on('Applies the punishment to every account younger than the minimum age, even without a raid.', 'يطبّق العقوبة على أي حساب أصغر من العمر الأدنى، حتى بدون هجوم.') },
      ],
    },
    {
      id: 'thresholds',
      label: on('Thresholds', 'الحدود'),
      fields: [
        { path: 'joinRate.count', type: 'number', label: on('Joins per window', 'عدد الدخول في النافذة'), min: 2, max: 200 },
        { path: 'joinRate.windowMs', type: 'number', label: on('Join window (seconds)', 'مدة النافذة (ثانية)'), min: 5, max: 600 },
        { path: 'minAccountAgeDays', type: 'number', label: on('Minimum account age (days)', 'أدنى عمر للحساب (أيام)'), min: 0, max: 365 },
        { path: 'raidCooldownMs', type: 'number', label: on('Raid cooldown (seconds)', 'تهدئة الهجوم (ثانية)'), hint: on('How long the server stays in raid mode after the last trigger.', 'كم يظل السيرفر بوضع الهجوم بعد آخر تفعيل.'), min: 30, max: 86400 },
      ],
    },
  ],
  antispam: [
    {
      id: 'settings',
      label: on('Settings', 'الإعدادات'),
      fields: [
        { path: 'enabled', type: 'toggle', label: on('Module armed', 'الموديول شغّال') },
        {
          path: 'punishment', type: 'select', label: on('Punishment', 'العقوبة'),
          options: [
            { value: 'timeout', label: on('Timeout', 'تايم أوت') },
            { value: 'kick', label: on('Kick', 'كيك') },
            { value: 'ban', label: on('Ban', 'بان') },
          ],
        },
        { path: 'timeoutMinutes', type: 'number', label: on('Timeout length (minutes)', 'مدة التايم أوت (دقائق)'), min: 1, max: 10080 },
        { path: 'escalateAfter', type: 'number', label: on('Escalate after (offences)', 'التصعيد بعد (مخالفات)'), hint: on('After this many spam hits the member moves one punishment step up.', 'بعد هذا العدد من مخالفات السبام يتقدم العضو خطوة في العقوبة.'), min: 1, max: 20 },
      ],
    },
    {
      id: 'thresholds',
      label: on('Thresholds', 'الحدود'),
      fields: [
        { path: 'rate.count', type: 'number', label: on('Messages per rate window', 'رسائل في النافذة'), min: 2, max: 100 },
        { path: 'rate.windowMs', type: 'number', label: on('Rate window (seconds)', 'مدة النافذة (ثانية)'), min: 1, max: 120 },
        { path: 'duplicate.count', type: 'number', label: on('Identical messages', 'رسائل متطابقة'), min: 2, max: 50 },
        { path: 'duplicate.windowMs', type: 'number', label: on('Duplicate window (seconds)', 'نافذة التكرار (ثانية)'), min: 5, max: 600 },
        { path: 'mentionLimit', type: 'number', label: on('Mentions per message', 'المنشنات في الرسالة'), min: 1, max: 50 },
      ],
    },
  ],
  automod: [
    {
      id: 'settings',
      label: on('Settings', 'الإعدادات'),
      fields: [
        { path: 'enabled', type: 'toggle', label: on('Module armed', 'الموديول شغّال') },
        {
          path: 'punishment', type: 'select', label: on('Punishment', 'العقوبة'),
          options: [
            { value: 'delete', label: on('Delete the message', 'حذف الرسالة') },
            { value: 'timeout', label: on('Delete and timeout', 'حذف وتايم أوت') },
          ],
        },
        { path: 'timeoutMinutes', type: 'number', label: on('Timeout length (minutes)', 'مدة التايم أوت (دقائق)'), min: 1, max: 10080 },
      ],
    },
    {
      id: 'filters',
      label: on('Filters', 'الفلاتر'),
      fields: [
        { path: 'filters.badwords.enabled', type: 'toggle', label: on('Bad words', 'الكلمات الممنوعة') },
        {
          path: 'filters.badwords.action', type: 'select', label: on('Bad words action', 'إجراء الكلمات'),
          options: [
            { value: 'delete', label: on('Delete', 'حذف') },
            { value: 'timeout', label: on('Timeout', 'تايم أوت') },
          ],
        },
        { path: 'filters.caps.enabled', type: 'toggle', label: on('Excessive caps', 'حروف كبيرة زيادة') },
        { path: 'filters.caps.minLength', type: 'number', label: on('Minimum length to check', 'أدنى طول للفحص'), min: 3, max: 200 },
        { path: 'filters.caps.percent', type: 'number', label: on('Caps percentage', 'نسبة الحروف الكبيرة'), min: 30, max: 100 },
        { path: 'filters.emojis.enabled', type: 'toggle', label: on('Emoji spam', 'سبام الإيموجي') },
        { path: 'filters.emojis.max', type: 'number', label: on('Emojis per message', 'أقصى إيموجي بالرسالة'), min: 1, max: 60 },
        { path: 'filters.newlines.enabled', type: 'toggle', label: on('Newline spam', 'سبام الأسطر') },
        { path: 'filters.newlines.max', type: 'number', label: on('Lines per message', 'أقصى أسطر بالرسالة'), min: 1, max: 60 },
        { path: 'filters.links.enabled', type: 'toggle', label: on('Link filter', 'فلتر الروابط') },
        { path: 'filters.links.blockLinks', type: 'toggle', label: on('Block every link', 'حجب كل الروابط'), hint: on('Off keeps normal links, but invites are still handled by the switch below.', 'لو مطفي، الروابط العادية تمر، والدعوات تبقى تحت سيطرة الخيار اللي تحته.') },
        { path: 'filters.links.blockInvites', type: 'toggle', label: on('Block Discord invites', 'حجب دعوات ديسكورد') },
        { path: 'filters.phishing.enabled', type: 'toggle', label: on('Phishing links', 'روابط الاحتيال') },
        {
          path: 'filters.phishing.action', type: 'select', label: on('Phishing action', 'إجراء الاحتيال'),
          options: [
            { value: 'delete', label: on('Delete', 'حذف') },
            { value: 'timeout', label: on('Timeout', 'تايم أوت') },
          ],
        },
        { path: 'filters.nsfw.enabled', type: 'toggle', label: on('NSFW detection', 'كشف المحتوى غير اللائق'), hint: on('Uses Discord native NSFW detection on every message.', 'يستخدم كشف ديسكورد الأصلي على كل رسالة.') },
      ],
    },
  ],
  massdelete: [
    {
      id: 'settings',
      label: on('Settings', 'الإعدادات'),
      fields: [
        { path: 'enabled', type: 'toggle', label: on('Module armed', 'الموديول شغّال') },
        {
          path: 'punishment', type: 'select', label: on('Punishment', 'العقوبة'),
          options: [
            { value: 'timeout', label: on('Timeout', 'تايم أوت') },
            { value: 'kick', label: on('Kick', 'كيك') },
            { value: 'ban', label: on('Ban', 'بان') },
          ],
        },
        { path: 'timeoutMinutes', type: 'number', label: on('Timeout length (minutes)', 'مدة التايم أوت (دقائق)'), min: 1, max: 10080 },
      ],
    },
    {
      id: 'thresholds',
      label: on('Thresholds', 'الحدود'),
      fields: [
        { path: 'count', type: 'number', label: on('Messages deleted in the window', 'عدد الرسائل المحذوفة في النافذة'), min: 2, max: 100 },
        { path: 'windowMs', type: 'number', label: on('Window (seconds)', 'النافذة (ثانية)'), min: 1, max: 600 },
      ],
    },
  ],
  webhookguard: [
    {
      id: 'settings',
      label: on('Settings', 'الإعدادات'),
      fields: [
        { path: 'enabled', type: 'toggle', label: on('Module armed', 'الموديول شغّال') },
        {
          path: 'action', type: 'select', label: on('Action', 'الإجراء'),
          options: [
            { value: 'delete', label: on('Delete the webhook', 'حذف الويب هوك') },
            { value: 'alert', label: on('Alert only', 'تنبيه فقط') },
          ],
        },
      ],
    },
  ],
  botguard: [
    {
      id: 'settings',
      label: on('Settings', 'الإعدادات'),
      fields: [
        { path: 'enabled', type: 'toggle', label: on('Module armed', 'الموديول شغّال') },
        {
          path: 'action', type: 'select', label: on('Action', 'الإجراء'),
          options: [
            { value: 'kick', label: on('Kick the bot', 'كيك البوت') },
            { value: 'alert', label: on('Alert only', 'تنبيه فقط') },
          ],
        },
      ],
    },
  ],
};

/* Guild-level settings: the same rows, written through /api/guilds/:id/settings. */
export const GUILD_TABS: Tab[] = [
  {
    id: 'general',
    label: on('General', 'عام'),
    fields: [
      { path: 'logChannelId', type: 'channel', label: on('Log channel ID', 'آي دي روم اللوق'), hint: on('Channel where every moderation action is posted.', 'الروم اللي ينشر فيه كل إجراء إشرافي.') },
      { path: 'quarantineRoleId', type: 'role', label: on('Quarantine role ID', 'آي دي رتبة الحجر'), hint: on('Role given to a member while they are quarantined.', 'الرتبة اللي تنعطى للعضو وهو محجور.') },
      { path: 'channels.moderation', type: 'channel', label: on('Moderation log channel', 'روم لوق الإشراف'), hint: on('Cases from the protection modules post here.', 'حالات موديولات الحماية تنشر هنا.') },
      { path: 'channels.members', type: 'channel', label: on('Member log channel', 'روم لوق الأعضاء'), hint: on('Joins, leaves and raid activity post here.', 'الدخول والخروج ونشاط الهجوم تنشر هنا.') },
      { path: 'channels.messages', type: 'channel', label: on('Message log channel', 'روم لوق الرسائل'), hint: on('Spam, automod and mass-delete cases post here.', 'حالات السبام والأوتومود والحذف الجماعي تنشر هنا.') },
      { path: 'channels.welcome', type: 'channel', label: on('Welcome channel', 'روم الترحيب'), hint: on('Where the welcome module greets new members.', 'الروم اللي يرحّب فيه موديول الترحيب بالأعضاء الجدد.') },
      { path: 'enabled', type: 'toggle', label: on('Onyx Core active on this server', 'أونيكس كور شغّال على السيرفر'), hint: on('Off stops every module from acting, but keeps the configuration.', 'لو مطفي، كل الموديولز تتوقف عن العمل والإعدادات تبقى محفوظة.') },
    ],
  },
  {
    id: 'moderation',
    label: on('Moderation', 'الإشراف'),
    fields: [
      {
        path: 'punishment.default', type: 'select', label: on('Default punishment', 'العقوبة الافتراضية'),
        hint: on('What happens the first time a rule catches a member.', 'اللي يصير أول مرة يخالف العضو.'),
        options: [
          { value: 'ban', label: on('Ban', 'بان') },
          { value: 'kick', label: on('Kick', 'كيك') },
          { value: 'timeout', label: on('Timeout', 'تايم أوت') },
        ],
      },
      { path: 'punishment.escalate', type: 'toggle', label: on('Escalate repeat offenders', 'تصعيد اللي يكرر'), hint: on('Each new offence moves one step up, up to a ban.', 'كل مخالفة جديدة ترقّي خطوة، لحد البان.') },
      { path: 'punishment.notifyMember', type: 'toggle', label: on('DM the member', 'مراسلة العضو خاص'), hint: on('Send the punished member a DM with the reason.', 'إرسال رسالة خاصة للعضو المنعاقب مع السبب.') },
    ],
  },
  {
    id: 'language',
    label: on('Language', 'اللغة'),
    fields: [
      {
        path: 'locale', type: 'select', label: on('Language', 'اللغة'),
        hint: on('Language of the bot replies and this dashboard.', 'لغة ردود البوت ولوحة التحكم.'),
        options: [
          { value: 'en', label: on('English', 'الإنجليزية') },
          { value: 'ar', label: on('Arabic', 'العربية') },
        ],
      },
    ],
  },
];

/* Every module shares the same Advanced tab; the executor reads all of it. */
export const ADVANCED_TAB: Tab = {
  id: 'advanced',
  label: { en: 'Advanced', ar: 'متقدم' },
  fields: [
    {
      path: 'options.dryRun', type: 'toggle',
      label: { en: 'Dry run', ar: 'تجربة جافة' },
      hint: { en: 'Records what the module would do without punishing anyone.', ar: 'يسجّل اللي بيسويه الموديول بدون ما يعاقب أحد.' },
    },
    {
      path: 'options.cooldownMs', type: 'number',
      label: { en: 'Cooldown between actions (seconds)', ar: 'تهدئة بين الإجراءات (ثانية)' },
      hint: { en: 'After one enforced action the module only records cases for this long.', ar: 'بعد إجراء واحد مفعّل، الموديول يسجّل حالات فقط لمدة هذه المدة.' },
      min: 0, max: 3600,
    },
    {
      path: 'options.logChannelId', type: 'channel',
      label: { en: 'Log channel for this module', ar: 'روم لوق خاص بالموديول' },
      hint: { en: 'Overrides the guild log channels for this module only.', ar: 'يتجاوز قنوات اللوق العامة لهذا الموديول فقط.' },
    },
    {
      path: 'options.logRetentionDays', type: 'number',
      label: { en: 'Keep cases for (days)', ar: 'الاحتفاظ بالحالات (أيام)' },
      hint: { en: 'Cases older than this are deleted from the log.', ar: 'الحالات الأقدم من هذا تُحذف من السجل.' },
      min: 1, max: 365,
    },
    {
      path: 'options.trustedRoleIds', type: 'roleList',
      label: { en: 'Trusted role IDs', ar: 'آي دي الرتب الموثوقة' },
      hint: { en: 'Comma separated. Members with one of these roles are watched but never punished.', ar: 'مفصولة بفواصل. الأعضاء اللي معهم وحدة من هذي الرتب يُراقبون ولا يُعاقبون.' },
    },
  ],
};

/* The shared behaviour fields live in each module's first tab, so one screen
   carries every option a module really has. */
for (const key of Object.keys(MODULE_TABS) as ModuleKey[]) {
  const tabs = MODULE_TABS[key];
  const first = tabs[0];
  if (first) first.fields.push(...ADVANCED_TAB.fields);
}
