import type { Lang } from '../i18n';

/** Bilingual strings for the systems layer. The dashboard keeps its strings in
 *  src/i18n/*.json; bot replies for the new systems live here so a system file
 *  carries its own words next to the code that sends them. */
type Bi = { en: string; ar: string };

export const S: Record<string, Bi> = {
  /* shared */
  'no-permission': { en: 'You need **{0}** for that.', ar: 'تحتاج صلاحية **{0}** لهذا.' },
  'guild-only': { en: 'This command only works inside a server.', ar: 'هذا الأمر يشتغل داخل السيرفر فقط.' },
  'user-not-found': { en: 'I could not find that member.', ar: 'ما قدرت ألقى هذا العضو.' },
  'bot-higher': { en: 'My role sits below that member, so Discord refuses the action. Move my role up and try again.', ar: 'رتبتي تحت رتبة هذا العضو، فديسكورد يرفض. ارفع رتبتي وجرب مرة ثانية.' },
  'done': { en: 'Done.', ar: 'تم.' },
  'error': { en: 'That failed: {0}', ar: 'صار خطأ: {0}' },
  'reason-none': { en: 'No reason given', ar: 'بدون سبب' },
  'unknown': { en: 'Unknown', ar: 'غير معروف' },

  /* activation */
  'act.title': { en: 'Verification', ar: 'التفعيل' },
  'act.body': {
    en: 'Press **Verify** below to unlock the server.\nYou get <@&{0}> the moment you do.',
    ar: 'اضغط **تفعيل** تحت عشان تفتح السيرفر.\nتاخذ <@&{0}> أول ما تسويها.',
  },
  'act.body-norole': {
    en: 'Press **Verify** below to unlock the server.',
    ar: 'اضغط **تفعيل** تحت عشان تفتح السيرفر.',
  },
  'act.button': { en: 'Verify', ar: 'تفعيل' },
  'act.code-title': { en: 'Enter the code', ar: 'اكتب الكود' },
  'act.code-label': { en: 'Code from the panel', ar: 'الكود من البانل' },
  'act.code-hint': { en: 'Type the code shown in the verification message.', ar: 'اكتب الكود الموجود في رسالة التفعيل.' },
  'act.code-wrong': { en: 'That code is not right. Try again.', ar: 'الكود غلط. جرب مرة ثانية.' },
  'act.code-wrong-left': { en: 'That code is not right. {0} tries left.', ar: 'الكود غلط. باقي لك {0} محاولات.' },
  'act.code-locked': {
    en: 'Too many wrong codes. Wait ten minutes and try again, or open a ticket for the staff.',
    ar: 'محاولات كثيرة غلط. انتظر عشر دقائق وجرب مرة ثانية، أو افتح تكت للفريق.',
  },
  'act.already-role': { en: 'You already have <@&{0}>.', ar: 'أنت عندك <@&{0}> من قبل.' },
  'act.role-too-high': {
    en: 'The verification role <@&{0}> sits above my own role, so Discord will not let me hand it out. Move my role up and try again.',
    ar: 'رتبة التحقق <@&{0}> فوق رتبتي، فديسكورد ما يسمح لي أعطيها. ارفع رتبتي وجرب مرة ثانية.',
  },
  'act.already': { en: 'You are already verified.', ar: 'أنت مفعّل من قبل.' },
  'act.ok': { en: 'Verified. Welcome to **{0}**.', ar: 'تم التفعيل. أهلاً بك في **{0}**.' },
  'act.setup-done': {
    en: 'Verification is live in <#{0}>. Role: {1}',
    ar: 'التفعيل شغال في <#{0}>. الرتبة: {1}',
  },
  'act.setup-missing-channel': { en: 'Pick a channel for the panel first: `/activation setup channel:#…`', ar: 'اختر روم للبانل أول: `/activation setup channel:#…`' },
  'act.status': {
    en: '**Verification** — {0}\nChannel: {1}\nRole: {2}\nMode: {3}\nVerified so far: **{4}**',
    ar: '**التفعيل** — {0}\nالروم: {1}\nالرتبة: {2}\nالطريقة: {3}\nالمفعّلين: **{4}**',
  },
  'act.on': { en: 'on', ar: 'مفعّل' },
  'act.off': { en: 'off', ar: 'مطفي' },
  'act.mode-button': { en: 'one click', ar: 'ضغطة واحدة' },
  'act.mode-code': { en: 'code', ar: 'كود' },
  'act.panel-posted': { en: 'Panel posted in <#{0}>.', ar: 'انرسل البانل في <#{0}>.' },
  'act.log': { en: '{0} verified.', ar: '{0} تفعّل.' },
  'give.bots-out': { en: 'Bot accounts cannot join a giveaway.', ar: 'حسابات البوت ما تدخل السحب.' },
  'act.mode-dm': { en: 'code in DM', ar: 'كود في الخاص' },
  'act.dm-body': {
    en: 'Your verification code for **{0}** is **{1}**.\nSend it back to me here in this chat. It expires in {2} minutes.',
    ar: 'كود التفعيل حق **{0}** هو **{1}**.\nاكتبه لي هنا في نفس المحادثة. صلاحيته {2} دقايق.',
  },
  'act.dm-sent': {
    en: 'I sent a 4-digit code to your direct messages. Send it back to me there and you are in.',
    ar: 'أرسلت لك كود من ٤ أرقام في الخاص. اكتبه لي هناك وتكون مفعّل.',
  },
  'act.dm-failed': {
    en: 'I could not send you a direct message. Open your privacy settings so this server can DM you, then try again.',
    ar: 'ما قدرت أرسل لك خاص. افتح إعدادات الخصوصية عشان السيرفر يقدر يراسلك، وجرب مرة ثانية.',
  },
  'act.dm-wrong-left': {
    en: 'Wrong code. {0} tries left.',
    ar: 'الكود غلط. باقي لك {0} محاولات.',
  },
  'act.dm-expired': {
    en: 'That code expired. Press verify again to get a new one.',
    ar: 'انتهت صلاحية الكود. اضغط تفعيل مرة ثانية عشان يوصلك كود جديد.',
  },
  'act.dm-locked': {
    en: 'Too many wrong codes. Press verify again to get a new one.',
    ar: 'كثرت الأكواد الغلط. اضغط تفعيل مرة ثانية عشان يوصلك كود جديد.',
  },
  'act.dm-ok': {
    en: 'Correct. You are verified in **{0}**{1}. The dashboard is open for you now.',
    ar: 'صح. تم تفعيلك في **{0}**{1}. الداشبورد صار مفتوح لك.',
  },
  'act.dm-ok-role': { en: ' and got <@&{0}>', ar: ' وانعطتك <@&{0}>' },
  'act.dm-role-failed': {
    en: 'You are verified, but I could not hand out the role: it sits above my own role in the server.',
    ar: 'تم تفعيلك، لكن ما قدرت أعطيك الرتبة: هي أعلى من رتبتي في السيرفر.',
  },

  /* economy */
  'eco.disabled': { en: 'The economy is switched off in this server.', ar: 'الاقتصاد مطفي في هذا السيرفر.' },
  'eco.balance': { en: '{0} · balance **{1}**', ar: '{0} · رصيدك **{1}**' },
  'eco.balance-other': { en: '{0} · balance **{1}**', ar: '{0} · رصيده **{1}**' },
  'eco.daily-ok': { en: 'Daily collected: **+{0}**{1}\nStreak **{2}** · balance **{3}**', ar: 'استلمت اليومي: **+{0}**{1}\nستريك **{2}** · رصيدك **{3}**' },
  'eco.daily-wait': { en: 'Next daily in **{0}**.', ar: 'اليومي الجاي بعد **{0}**.' },
  'eco.daily-streak': { en: ' (streak bonus +{0})', ar: ' (بونص الستريك +{0})' },
  'eco.work-ok': { en: '{0}\n**+{1}** · balance **{2}**', ar: '{0}\n**+{1}** · رصيدك **{2}**' },
  'eco.work-wait': { en: 'You are tired. Work again in **{0}**.', ar: 'تعبت. ارتاح **{0}** وارجع اشتغل.' },
  'eco.pay-ok': { en: 'Sent **{0}** to {1}{2}.', ar: 'حوّلت **{0}** لـ {1}{2}.' },
  'eco.pay-tax': { en: ' (tax {0})', ar: ' (ضريبة {0})' },
  'eco.pay-min': { en: 'The smallest transfer is **{0}**.', ar: 'أقل تحويل **{0}**.' },
  'eco.pay-self': { en: 'You cannot pay yourself.', ar: 'ما تقدر تحول لنفسك.' },
  'eco.pay-broke': { en: 'You do not have that much.', ar: 'ما عندك هذا المبلغ.' },
  'eco.pay-off': { en: 'Transfers are switched off here.', ar: 'التحويلات مطفية هنا.' },
  'eco.top-title': { en: 'Top balances', ar: 'أعلى الأرصدة' },
  'eco.top-empty': { en: 'Nobody has earned anything yet.', ar: 'ما في أحد جمع شي للحين.' },
  'eco.shop-title': { en: 'Shop', ar: 'المتجر' },
  'eco.shop-empty': { en: 'The shop is empty. An admin can add items with `/economy shop add`.', ar: 'المتجر فاضي. الأدمن يضيف عناصر بـ `/economy shop add`.' },
  'eco.buy-ok': { en: 'Bought **{0}** for **{1}**.{2}', ar: 'اشتريت **{0}** بـ **{1}**.{2}' },
  'eco.buy-role': { en: ' Role given.', ar: ' وانعطتك الرتبة.' },
  'eco.buy-broke': { en: 'You need **{0}** more.', ar: 'ناقصك **{0}**.' },
  'eco.buy-stock': { en: 'That item is sold out.', ar: 'هذا العنصر خلص.' },
  'eco.buy-missing': { en: 'No item with that id.', ar: 'ما في عنصر بهذا المعرف.' },
  'eco.inv-title': { en: 'Inventory', ar: 'المخزون' },
  'eco.inv-empty': { en: 'Nothing yet.', ar: 'ما عندك شي.' },
  'eco.added': { en: 'Adjusted {0}: **{1}** → **{2}**.', ar: 'عدّلت رصيد {0}: **{1}** → **{2}**.' },
  'eco.amount-bad': { en: 'Give me a number above zero.', ar: 'أعطني رقم أكبر من صفر.' },
  'eco.stats': { en: 'Members with a wallet: **{0}** · total supply **{1}**', ar: 'الأعضاء اللي عندهم محفظة: **{0}** · إجمالي المعروض **{1}**' },

  /* profile / top */
  'prof.title': { en: '{0}', ar: '{0}' },
  'prof.balance': { en: 'Wallet', ar: 'المحفظة' },
  'prof.level': { en: 'Level', ar: 'المستوى' },
  'prof.streak': { en: 'Daily streak', ar: 'ستريك اليومي' },
  'prof.earned': { en: 'Total earned', ar: 'إجمالي المكتسب' },
  'prof.verified': { en: 'Verified', ar: 'مفعّل' },
  'prof.joined': { en: 'Joined', ar: 'تاريخ الدخول' },
  'top.balance': { en: 'Top by balance', ar: 'الأعلى بالرصيد' },
  'top.level': { en: 'Top by level', ar: 'الأعلى بالمستوى' },
  'top.activity': { en: 'Top by messages', ar: 'الأكثر تفاعلاً' },
  'top.empty': { en: 'Nothing to rank yet.', ar: 'ما في شي للترتيب بعد.' },
  'top.line': { en: '**{0}.** {1} — {2}', ar: '**{0}.** {1} — {2}' },

  /* moderation */
  'mod.banned': { en: '**{0}** was banned. {1}', ar: '**{0}** انحظر. {1}' },
  'mod.kicked': { en: '**{0}** was kicked. {1}', ar: '**{0}** انطرد. {1}' },
  'mod.timeout': { en: '**{0}** is timed out for **{1}**. {2}', ar: '**{0}** انعطى تايم أوت **{1}**. {2}' },
  'mod.untimeout': { en: 'Timeout lifted for **{0}**.', ar: 'انشال التايم أوت عن **{0}**.' },
  'mod.warned': { en: '**{0}** warned ({1} total). {2}', ar: '**{0}** انعطى تحذير (المجموع {1}). {2}' },
  'mod.warnings-title': { en: 'Warnings for {0}', ar: 'تحذيرات {0}' },
  'mod.warnings-empty': { en: 'No warnings on that member.', ar: 'ما عليه ولا تحذير.' },
  'mod.purged': { en: 'Deleted **{0}** messages.', ar: 'انحذفت **{0}** رسالة.' },
  'mod.purge-range': { en: 'Give me a count between 1 and 100.', ar: 'أعطني رقم بين ١ و ١٠٠.' },
  'mod.slowmode': { en: 'Slowmode set to **{0}**.', ar: 'السلو مود صار **{0}**.' },
  'mod.locked': { en: 'Locked **{0}**.', ar: 'انقفل **{0}**.' },
  'mod.unlocked': { en: 'Unlocked **{0}**.', ar: 'انفتح **{0}**.' },
  'mod.role-added': { en: 'Gave **{0}** to {1}.', ar: 'أعطيت **{0}** لـ {1}.' },
  'mod.role-removed': { en: 'Took **{0}** from {1}.', ar: 'شلت **{0}** من {1}.' },
  'mod.nick': { en: 'Nickname set for **{0}**.', ar: 'انغير لقب **{0}**.' },
  'mod.unbanned': { en: 'Unbanned `{0}`.', ar: 'انفك الحظر عن `{0}`.' },
  'mod.warn-cleared': { en: 'Cleared {0} warnings for **{1}**.', ar: 'انمسحت {0} تحذيرات عن **{1}**.' },
  'mod.case': { en: 'Case `{0}`', ar: 'الحالة `{0}`' },

  /* say / announce */
  'say.sent': { en: 'Sent.', ar: 'انرسلت.' },
  'say.empty': { en: 'Write something first.', ar: 'اكتب شي أول.' },
  'ann.sent': { en: 'Announcement sent to <#{0}>.', ar: 'انرسل الإعلان في <#{0}>.' },

  /* tickets */
  'tick.disabled': { en: 'Tickets are switched off here.', ar: 'التكتات مطفية هنا.' },
  'tick.panel-title': { en: 'Support', ar: 'الدعم' },
  'tick.panel-body': {
    en: 'Need help? Open a ticket and a member of staff will answer.\nOne ticket per member at a time.',
    ar: 'تحتاج مساعدة؟ افتح تكت وفريق الدعم يرد عليك.\nتكت واحد لكل عضو في نفس الوقت.',
  },
  'tick.panel-button': { en: 'Open a ticket', ar: 'افتح تكت' },
  'tick.panel-posted': { en: 'Ticket panel posted in <#{0}>.', ar: 'انرسل بانل التكتات في <#{0}>.' },
  'tick.setup-needed': { en: 'Set the category first: `/ticket setup category:#…`', ar: 'حدد الكاتيجوري أول: `/ticket setup category:#…`' },
  'tick.opened': { en: 'Ticket opened: {0}', ar: 'انفتح التكت: {0}' },
  'tick.limit': { en: 'You already have an open ticket: {0}', ar: 'عندك تكت مفتوح: {0}' },
  'tick.subject': { en: 'What do you need help with?', ar: 'بأيش نساعدك؟' },
  'tick.intro': { en: '{0} opened this ticket. Write the details below and the support team answers here.', ar: '{0} فتح التذكرة. اكتب تفاصيل مشكلتك تحت وفريق الدعم يرد عليك هنا.' },
  'tick.claimed': { en: 'Claimed by {0}.', ar: 'استلمه {0}.' },
  'tick.claimed-already': { en: 'Already claimed by {0}.', ar: 'مستلم من {0}.' },
  'tick.closed': { en: 'Ticket closed by {0}.', ar: 'انقفل التكت بواسطة {0}.' },
  'tick.closed-note': { en: 'This channel closes in 5 seconds.', ar: 'هذا الروم ينحذف بعد ٥ ثواني.' },
  'tick.not-ticket': { en: 'This is not a ticket channel.', ar: 'هذا مو روم تكت.' },
  'tick.added': { en: 'Added {0} to the ticket.', ar: 'أضفت {0} للتكت.' },
  'tick.removed': { en: 'Removed {0} from the ticket.', ar: 'شلت {0} من التكت.' },
  'tick.transcript': { en: 'Transcript saved.', ar: 'انحفظ الترانسكريبت.' },
  'tick.none': { en: 'No tickets yet.', ar: 'ما في تكتات بعد.' },
  'tick.list': { en: 'Tickets', ar: 'التكتات' },
  'tick.rename': { en: 'Ticket renamed.', ar: 'انغير اسم التكت.' },
  'tick.claim-btn': { en: 'Claim', ar: 'استلام' },
  'tick.claim-btn-done': { en: 'Claimed by {0}', ar: 'مستلم بواسطة {0}' },
  'tick.card-body': { en: 'A staff member will answer you here. Everything in this room stays between you and the team.', ar: 'أحد أعضاء الفريق بيرد عليك هنا. كل اللي في الروم ده بينك وبين الفريق.' },
  'tick.f-owner': { en: 'Opened by', ar: 'صاحب التذكرة' },
  'tick.f-status': { en: 'Status', ar: 'الحالة' },
  'tick.f-prio': { en: 'Priority', ar: 'الأولوية' },
  'tick.f-claimer': { en: 'Handled by', ar: 'المستلم' },
  'tick.f-opened': { en: 'Opened', ar: 'وقت الفتح' },
  'tick.f-messages': { en: 'Messages', ar: 'الرسائل' },
  'tick.status-open': { en: 'Open', ar: 'مفتوحة' },
  'tick.status-claimed': { en: 'Claimed', ar: 'مستلمة' },
  'tick.no-claimer': { en: 'Nobody yet', ar: 'لا أحد' },
  'tick.prio-high': { en: 'High', ar: 'عالية' },
  'tick.prio-normal': { en: 'Normal', ar: 'عادية' },
  'tick.prio-low': { en: 'Low', ar: 'منخفضة' },
  'tick.tools': { en: 'Support tools', ar: 'أدوات السبورت' },
  'tick.t-claim': { en: 'Claim the ticket', ar: 'استلام التذكرة' },
  'tick.t-claim-d': { en: 'Your name goes on the ticket and the button locks', ar: 'اسمك يتسجل على التذكرة والزر يتقفل' },
  'tick.t-priority': { en: 'Change priority', ar: 'تغيير الأولوية' },
  'tick.t-priority-d': { en: 'High, normal or low', ar: 'عالية أو عادية أو منخفضة' },
  'tick.t-add': { en: 'Add a member', ar: 'إضافة عضو' },
  'tick.t-add-d': { en: 'Give a member access to this room', ar: 'ادّي عضو حق دخول الروم' },
  'tick.t-remove': { en: 'Remove a member', ar: 'شيل عضو' },
  'tick.t-remove-d': { en: 'Take a member out of this room', ar: 'اطلع عضو من الروم' },
  'tick.t-transfer': { en: 'Hand the ticket over', ar: 'تحويل التذكرة' },
  'tick.t-transfer-d': { en: 'Another staff member takes the case', ar: 'عضو تاني من الفريق يمسك الحالة' },
  'tick.t-rename': { en: 'Rename the room', ar: 'تغيير اسم الروم' },
  'tick.t-rename-d': { en: 'A clearer name for the case', ar: 'اسم أوضح للحالة' },
  'tick.t-ping': { en: 'Nudge the member', ar: 'تنبيه صاحب التذكرة' },
  'tick.t-ping-d': { en: 'Ping them in this room', ar: 'منشن له في الروم' },
  'tick.t-transcript': { en: 'Download the transcript', ar: 'تنزيل الترانسكريبت' },
  'tick.t-transcript-d': { en: 'The conversation so far as an HTML file', ar: 'المحادثة لحد دلوقتي كملف HTML' },
  'tick.t-close': { en: 'Close the ticket', ar: 'إغلاق التذكرة' },
  'tick.t-close-d': { en: 'Saves the transcript and removes the room', ar: 'يحفظ الترانسكريبت ويشيل الروم' },
  'tick.t-delete': { en: 'Delete the ticket', ar: 'حذف التذكرة' },
  'tick.t-delete-d': { en: 'Removes the room with no transcript', ar: 'يشيل الروم من غير ترانسكريبت' },
  'tick.prio-title': { en: 'Priority for {0}', ar: 'أولوية {0}' },
  'tick.prio-set': { en: 'Priority is now **{0}**.', ar: 'الأولوية بقت **{0}**.' },
  'tick.member-title': { en: 'Pick a member', ar: 'اختار عضو' },
  'tick.transfer-done': { en: 'The ticket is now with {0}.', ar: 'التذكرة بقت عند {0}.' },
  'tick.rename-title': { en: 'New room name', ar: 'اسم الروم الجديد' },
  'tick.rename-label': { en: 'Name', ar: 'الاسم' },
  'tick.ping-sent': { en: 'Nudged {0}.', ar: 'نبّهت {0}.' },
  'tick.ping-msg': { en: '{0} · staff are waiting on you.', ar: '{0} · الفريق مستني ردك.' },
  'tick.confirm-close': { en: 'Close **{0}** and save the transcript?', ar: 'أقفل **{0}** وأحفظ الترانسكريبت؟' },
  'tick.confirm-delete': { en: 'Delete **{0}** with no transcript? This cannot be undone.', ar: 'أحذف **{0}** من غير ترانسكريبت؟ مفيش رجوع بعد كده.' },
  'tick.confirm-yes': { en: 'Yes, do it', ar: 'أيوه، اعملها' },
  'tick.confirm-no': { en: 'Cancel', ar: 'إلغاء' },
  'tick.deleted': { en: 'Ticket deleted by {0}.', ar: 'اتمسحت التذكرة بواسطة {0}.' },
  'tick.claim-log': { en: '{0} took the ticket.', ar: '{0} استلم التذكرة.' },
  'tick.staff-only': { en: 'Only the support team can use these tools.', ar: 'أدوات السبورت للفريق بس.' },

  /* giveaways */
  'give.created': { en: 'Giveaway started: **{0}**', ar: 'انطلق الجيف أواي: **{0}**' },
  'give.enter': { en: 'You are in. Good luck.', ar: 'دخلت. بالتوفيق.' },
  'give.left': { en: 'You left the giveaway.', ar: 'خرجت من الجيف أواي.' },
  'give.ended': { en: 'Giveaway ended', ar: 'انتهى الجيف أواي' },
  'give.winners': { en: 'Winners: {0}', ar: 'الفائزين: {0}' },
  'give.nowinners': { en: 'Nobody entered, so there is no winner.', ar: 'ما دخل أحد، فما في فائز.' },
  'give.none': { en: 'No giveaway with that id.', ar: 'ما في جيف أواي بهذا المعرف.' },
  'give.rerolled': { en: 'New winner: {0}', ar: 'الفائز الجديد: {0}' },
  'give.entry-line': { en: '{0} entries', ar: '{0} مشارك' },
  'give.host': { en: 'Hosted by {0}', ar: 'من {0}' },
  'give.list': { en: 'Giveaways', ar: 'الجيف أوايات' },
  'give.button': { en: 'Enter', ar: 'شارك' },

  /* voice */
  'voice.disabled': { en: 'Temporary voice is switched off here.', ar: 'الصوت المؤقت مطفي هنا.' },
  'voice.setup-needed': { en: 'Set the hub channel first: `/voice setup hub:#…`', ar: 'حدد روم الإنشاء أول: `/voice setup hub:#…`' },
  'voice.created': { en: 'Your room is ready: {0}', ar: 'رومك جاهز: {0}' },
  'voice.panel-title': { en: 'Voice controls', ar: 'تحكم الصوت' },
  'voice.panel-body': {
    en: '**{0}**\nOwner: {1}\nUse the buttons to manage your room. It disappears when everyone leaves.',
    ar: '**{0}**\nصاحبها: {1}\nاستخدم الأزرار لتدير رومك. تنحذف لما يطلع الكل.',
  },
  'voice.locked': { en: 'Room locked.', ar: 'الروم انقفل.' },
  'voice.unlocked': { en: 'Room unlocked.', ar: 'الروم انفتح.' },
  'voice.renamed': { en: 'Room renamed.', ar: 'انغير اسم الروم.' },
  'voice.limit': { en: 'Member limit set to **{0}**.', ar: 'حد الأعضاء صار **{0}**.' },
  'voice.claimed': { en: 'You own this room now.', ar: 'الروم صار لك.' },
  'voice.not-owner': { en: 'Only the room owner can do that.', ar: 'صاحب الروم بس يقدر يسويها.' },
  'voice.not-in-room': { en: 'Join your voice room first.', ar: 'ادخل رومك الصوتي أول.' },
  'voice.kicked': { en: '{0} was moved out.', ar: '{0} انطلع من الروم.' },
  'voice.transferred': { en: 'Room given to {0}.', ar: 'الروم انتقل لـ {0}.' },
  'voice.limit-bad': { en: 'Give me 0–99 (0 = no limit).', ar: 'أعطني ٠–٩٩ (٠ = بلا حد).' },
  'voice.panel-posted': { en: 'Voice panel posted in <#{0}>.', ar: 'انرسل بانل الصوت في <#{0}>.' },
  'voice.hub-panel-title': { en: 'Join to create', ar: 'ادخل وسوّ روم' },
  'voice.hub-panel-body': { en: 'Join **{0}** and you get your own room, with a control panel.', ar: 'ادخل **{0}** ويصير لك روم خاص، مع بانل تحكم.' },

  /* music */
  'music.offline': {
    en: 'No music node is answering right now. Try again in a minute.',
    ar: 'ما فيه نود أغاني شغال الآن — جرّب بعد دقيقة.',
  },
  'music.node-down': {
    en: 'All music nodes refused the track. Try another song or try again shortly.',
    ar: 'كل نودات الأغاني رفضت التشغيل. جرّب أغنية ثانية أو جرّب بعد شوية.',
  },
  'music.disabled': { en: 'Music is switched off here.', ar: 'الأغاني مطفية هنا.' },
  'music.no-voice': { en: 'Join a voice channel first.', ar: 'ادخل روم صوتي أول.' },
  'music.queued': { en: 'Queued **{0}** ({1}).', ar: 'انضافت **{0}** ({1}).' },
  'music.nowplaying': { en: 'Now playing', ar: 'شغال الآن' },
  'music.added': { en: 'Added to queue', ar: 'انضافت للقائمة' },
  'music.queue-title': { en: 'Queue', ar: 'القائمة' },
  'music.queue-empty': { en: 'The queue is empty.', ar: 'القائمة فاضية.' },
  'music.skipped': { en: 'Skipped.', ar: 'تخطيت.' },
  'music.stopped': { en: 'Stopped and left the channel.', ar: 'وقفت وطلعت من الروم.' },
  'music.paused': { en: 'Paused.', ar: 'وقفت مؤقتاً.' },
  'music.resumed': { en: 'Resumed.', ar: 'كملت.' },
  'music.volume': { en: 'Volume set to **{0}%**.', ar: 'الصوت صار **{0}%**.' },
  'music.loop': { en: 'Loop: **{0}**.', ar: 'التكرار: **{0}**.' },
  'music.nothing': {
    en: 'Nothing is playing right now — start a track with /music play.',
    ar: 'مفيش حاجة شغالة الآن — شغّل أغنية الأول بأمر /music play.',
  },
  'music.card-old': {
    en: 'That card is from an older track — the controls live on the newest card.',
    ar: 'هذا الكارد لأغنية قديمة — الأزرار على آخر كارد.',
  },
  'music.card-ended': { en: 'Playback ended.', ar: 'انتهى التشغيل.' },
  'music.card-stale': {
    en: 'This card is from an earlier session. Start a track with /music play.',
    ar: 'هذا الكارد من تشغيل قديم. شغّل أغنية جديدة بأمر /music play.',
  },
  'music.dj': { en: 'You need the DJ role for that.', ar: 'تحتاج رتبة الـDJ لهذا.' },

  /* info / fun */
  'info.created': { en: 'Created', ar: 'تاريخ الإنشاء' },
  'info.joined': { en: 'Joined', ar: 'تاريخ الدخول' },
  'info.roles': { en: 'Roles', ar: 'الرتبات' },
  'info.members': { en: 'Members', ar: 'الأعضاء' },
  'info.channels': { en: 'Channels', ar: 'الرومات' },
  'info.boosts': { en: 'Boosts', ar: 'البوستات' },
  'info.owner': { en: 'Owner', ar: 'المالك' },
  'info.ping': { en: 'Gateway **{0} ms** · uptime **{1}**', ar: 'الاتصال **{0} مللي** · مدة التشغيل **{1}**' },
  'fun.self': { en: 'You cannot do that to yourself.', ar: 'ما تقدر تسويها لنفسك.' },
  'fun.hug': { en: '{0} hugs {1}', ar: '{0} عانق {1}' },
  'fun.pat': { en: '{0} pats {1}', ar: '{0} ربت على {1}' },
  'fun.slap': { en: '{0} slaps {1}', ar: '{0} كفخ {1}' },
  'fun.poke': { en: '{0} pokes {1}', ar: '{0} نكز {1}' },
  'fun.kiss': { en: '{0} kisses {1}', ar: '{0} باس {1}' },
  'fun.bite': { en: '{0} bites {1}', ar: '{0} عض {1}' },
  'fun.wave': { en: '{0} waves at {1}', ar: '{0} سلّم على {1}' },
  'fun.highfive': { en: '{0} high-fives {1}', ar: '{0} صفق كف مع {1}' },
  'fun.cuddle': { en: '{0} cuddles {1}', ar: '{0} تحاضن مع {1}' },
};

export function st(lang: Lang, key: string, vars: Array<string | number | null | undefined> = []): string {
  const entry = S[key];
  const template = entry ? entry[lang] ?? entry.en : key;
  return template.replace(/\{(\d+)\}/g, (_match, index: string) => {
    const value = vars[Number(index)];
    return value === null || value === undefined ? '' : String(value);
  });
}

export function money(lang: Lang, currency: { symbol: string; name: string; nameAr: string; icon: string | null }, amount: number): string {
  const n = Math.round(amount).toLocaleString('en-US');
  const unit = lang === 'ar' ? currency.nameAr : currency.name;
  if (currency.icon) {
    const emoji = /^\d{15,25}$/.test(currency.icon) ? `<:onyx:${currency.icon}>` : currency.icon;
    return `${n} ${emoji}`;
  }
  return `${n} ${currency.symbol}`;
}

export function duration(ms: number, lang: Lang): string {
  const mins = Math.max(0, Math.round(ms / 60000));
  if (mins < 60) return lang === 'ar' ? `${mins} دقيقة` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  const rest = mins % 60;
  if (hours < 24) return lang === 'ar' ? `${hours} س ${rest ? `${rest} د` : ''}`.trim() : `${hours}h ${rest ? `${rest}m` : ''}`.trim();
  const days = Math.floor(hours / 24);
  return lang === 'ar' ? `${days} يوم` : `${days}d`;
}
