import {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ButtonInteraction,
  type StringSelectMenuInteraction,
  type UserSelectMenuInteraction,
  type ChatInputCommandInteraction,
  type Interaction,
  type ModalSubmitInteraction,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';
import type { Lang } from '../i18n';
import type { SystemsContext } from './context';
import { buildStealCommand, handleSteal } from './steal';
import type { MusicService } from './music';
import { handleActivation, handleVerifyButton, handleVerifyModal } from './activation';
import { handleEconomy, handleProfile, handleTop } from './economy';
import { handleMod } from './moderation';
import { handleSay, handleAnnounce } from './utility';
import { handleAvatar, handleUserInfo, handleServerInfo, handlePing } from './info';
import { handleFun } from './fun';
import {
  handleTicket,
  handleTicketOpen,
  handleTicketModal,
  handleTicketCloseButton,
  handleTicketClaimButton,
  handleTicketTools,
  handleTicketPriorityMenu,
  handleTicketMemberSelect,
  handleTicketConfirm,
  handleTicketRenameModal,
  TICKET_TOOLS,
  TICKET_PRIORITY,
  TICKET_MEMBER,
  TICKET_CONFIRM,
  TICKET_RENAME,
} from './tickets';
import { handleGiveaway, handleGiveawayEntry } from './giveaways';
import { handleVoice, handleVoiceButton, handleVoiceModal } from './voice';
import { handleMusic } from './music';
import { handleAfk } from './afk';
import { handleSummon } from './summon';
import { buildExtraCommands, EXTRA_COMMANDS, handleExtraCommand, handleRolesSelect, helpGroups, helpMenu, renderHelp } from './extra';
import { buildSurfaceCommands, SURFACE_COMMANDS, handleSurface } from './surface';
import { em, emojiRef } from './emojis';

const d = (lang: Lang, en: string, ar: string): string => (lang === 'ar' ? ar : en);

/** One surface for every system, in the guild's language. Names stay English
 *  (his rule); descriptions, options and choices follow the guild. */
export function buildSystemCommands(lang: Lang): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  const commands = [
    new SlashCommandBuilder()
      .setName('mod')
      .setDescription(d(lang, 'Moderation: ban, kick, timeout, warn, purge and more.', 'الإدارة: حظر، طرد، تايم أوت، تحذير، حذف رسائل وغيرها.'))
      .addSubcommand((sub) =>
        sub
          .setName('ban')
          .setDescription(d(lang, 'Ban a member.', 'احظر عضو.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who to ban.', 'من تحظر.')).setRequired(true))
          .addStringOption((opt) => opt.setName('reason').setDescription(d(lang, 'Why.', 'السبب.')))
          .addIntegerOption((opt) =>
            opt.setName('delete_days').setDescription(d(lang, 'Delete their messages from the last N days.', 'احذف رسائله من آخر N يوم.')).setMinValue(0).setMaxValue(7),
          ),
      )
      .addSubcommand((sub) =>
        sub
          .setName('kick')
          .setDescription(d(lang, 'Kick a member.', 'اطرد عضو.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who to kick.', 'من تطرد.')).setRequired(true))
          .addStringOption((opt) => opt.setName('reason').setDescription(d(lang, 'Why.', 'السبب.'))),
      )
      .addSubcommand((sub) =>
        sub
          .setName('timeout')
          .setDescription(d(lang, 'Mute a member for a while.', 'أعطِ عضو تايم أوت.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true))
          .addIntegerOption((opt) => opt.setName('minutes').setDescription(d(lang, 'Minutes.', 'الدقائق.')).setRequired(true).setMinValue(1).setMaxValue(40320))
          .addStringOption((opt) => opt.setName('reason').setDescription(d(lang, 'Why.', 'السبب.'))),
      )
      .addSubcommand((sub) =>
        sub
          .setName('untimeout')
          .setDescription(d(lang, 'Lift a timeout.', 'شيل التايم أوت.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true))
          .addStringOption((opt) => opt.setName('reason').setDescription(d(lang, 'Why.', 'السبب.'))),
      )
      .addSubcommand((sub) =>
        sub
          .setName('warn')
          .setDescription(d(lang, 'Warn a member.', 'حذّر عضو.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true))
          .addStringOption((opt) => opt.setName('reason').setDescription(d(lang, 'Why.', 'السبب.'))),
      )
      .addSubcommand((sub) =>
        sub
          .setName('warnings')
          .setDescription(d(lang, 'List a member’s warnings.', 'اعرض تحذيرات عضو.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('clearwarnings')
          .setDescription(d(lang, 'Clear every warning on a member.', 'امسح كل تحذيرات عضو.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('purge')
          .setDescription(d(lang, 'Delete the last messages in this channel.', 'احذف آخر رسائل هذا الروم.'))
          .addIntegerOption((opt) => opt.setName('count').setDescription(d(lang, '1 to 100.', 'من ١ إلى ١٠٠.')).setRequired(true).setMinValue(1).setMaxValue(100)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('slowmode')
          .setDescription(d(lang, 'Set slowmode for this channel.', 'حدد سلو مود للروم.'))
          .addIntegerOption((opt) => opt.setName('seconds').setDescription(d(lang, '0 turns it off.', '٠ يطفيه.')).setRequired(true).setMinValue(0).setMaxValue(21600)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('lock')
          .setDescription(d(lang, 'Stop members from sending messages.', 'امنع الأعضاء من الإرسال.'))
          .addChannelOption((opt) => opt.setName('channel').setDescription(d(lang, 'Defaults to here.', 'افتراضياً هنا.')).addChannelTypes(ChannelType.GuildText))
          .addStringOption((opt) => opt.setName('reason').setDescription(d(lang, 'Why.', 'السبب.'))),
      )
      .addSubcommand((sub) =>
        sub
          .setName('unlock')
          .setDescription(d(lang, 'Let members send messages again.', 'ارجع اسمح بالإرسال.'))
          .addChannelOption((opt) => opt.setName('channel').setDescription(d(lang, 'Defaults to here.', 'افتراضياً هنا.')).addChannelTypes(ChannelType.GuildText))
          .addStringOption((opt) => opt.setName('reason').setDescription(d(lang, 'Why.', 'السبب.'))),
      )
      .addSubcommand((sub) =>
        sub
          .setName('role')
          .setDescription(d(lang, 'Add or remove a role.', 'أضف أو اشل رتبة.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true))
          .addRoleOption((opt) => opt.setName('role').setDescription(d(lang, 'Which role.', 'أي رتبة.')).setRequired(true))
          .addStringOption((opt) =>
            opt
              .setName('action')
              .setDescription(d(lang, 'Add or remove.', 'إضافة أو إزالة.'))
              .addChoices({ name: d(lang, 'add', 'إضافة'), value: 'add' }, { name: d(lang, 'remove', 'إزالة'), value: 'remove' }),
          )
          .addStringOption((opt) => opt.setName('reason').setDescription(d(lang, 'Why.', 'السبب.'))),
      )
      .addSubcommand((sub) =>
        sub
          .setName('nick')
          .setDescription(d(lang, 'Change a nickname.', 'غيّر اللقب.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true))
          .addStringOption((opt) => opt.setName('name').setDescription(d(lang, 'New nickname, empty to reset.', 'اللقب الجديد، اتركه فاضي للتصفير.')))
          .addStringOption((opt) => opt.setName('reason').setDescription(d(lang, 'Why.', 'السبب.'))),
      )
      .addSubcommand((sub) =>
        sub
          .setName('unban')
          .setDescription(d(lang, 'Unban a user id.', 'افك الحظر عن معرف.'))
          .addStringOption((opt) => opt.setName('user_id').setDescription(d(lang, 'Their user id.', 'معرف المستخدم.')).setRequired(true))
          .addStringOption((opt) => opt.setName('reason').setDescription(d(lang, 'Why.', 'السبب.'))),
      ),

    new SlashCommandBuilder()
      .setName('say')
      .setDescription(d(lang, 'Make the bot say something.', 'خلي البوت يقول شي.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addStringOption((opt) => opt.setName('message').setDescription(d(lang, 'What to say.', 'اللي تقوله.')).setRequired(true))
      .addChannelOption((opt) => opt.setName('channel').setDescription(d(lang, 'Where, defaults to here.', 'وين، افتراضياً هنا.')).addChannelTypes(ChannelType.GuildText))
      .addStringOption((opt) =>
        opt
          .setName('style')
          .setDescription(d(lang, 'Plain text or an Onyx card.', 'نص عادي أو كارد أونكس.'))
          .addChoices({ name: d(lang, 'plain', 'عادي'), value: 'plain' }, { name: d(lang, 'card', 'كارد'), value: 'card' }),
      ),

    new SlashCommandBuilder()
      .setName('announce')
      .setDescription(d(lang, 'Post a titled announcement.', 'انشر إعلان بعنوان.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addStringOption((opt) => opt.setName('title').setDescription(d(lang, 'Headline.', 'العنوان.')).setRequired(true))
      .addStringOption((opt) => opt.setName('message').setDescription(d(lang, 'The body.', 'النص.')).setRequired(true))
      .addChannelOption((opt) => opt.setName('channel').setDescription(d(lang, 'Where, defaults to here.', 'وين، افتراضياً هنا.')).addChannelTypes(ChannelType.GuildText))
      .addRoleOption((opt) => opt.setName('ping_role').setDescription(d(lang, 'Role to ping with it.', 'رتبة تنبّه معه.'))),

    new SlashCommandBuilder()
      .setName('verify')
      .setDescription(d(lang, 'Verification gate: panel, role and mode.', 'بوابة التفعيل: البانل والرتبة والطريقة.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addStringOption((opt) =>
        opt
          .setName('action')
          .setDescription(d(lang, 'What to do.', 'شنو تسوي.'))
          .setRequired(true)
          .addChoices(
            { name: 'setup', value: 'setup' },
            { name: 'panel', value: 'panel' },
            { name: 'toggle', value: 'toggle' },
            { name: 'status', value: 'status' },
          ),
      )
      .addChannelOption((opt) => opt.setName('channel').setDescription(d(lang, 'Panel channel.', 'روم البانل.')).addChannelTypes(ChannelType.GuildText))
      .addRoleOption((opt) => opt.setName('role').setDescription(d(lang, 'Role given on verify.', 'الرتبة بعد التفعيل.')))
      .addStringOption((opt) =>
        opt
          .setName('mode')
          .setDescription(d(lang, 'One click or a code.', 'ضغطة أو كود.'))
          .addChoices({ name: d(lang, 'button', 'زر'), value: 'button' }, { name: d(lang, 'code', 'كود'), value: 'code' }),
      )
      .addIntegerOption((opt) => opt.setName('min_age').setDescription(d(lang, 'Minimum account age in days.', 'أقل عمر حساب بالأيام.')).setMinValue(0).setMaxValue(365))
      .addBooleanOption((opt) => opt.setName('strip_roles').setDescription(d(lang, 'Remove other roles until verified.', 'اشل الرتب الثانية لين يتفعّل.')))
      .addStringOption((opt) =>
        opt.setName('code').setDescription(d(lang, 'The code members type, when the mode is code.', 'الكود اللي يكتبه العضو، لما الوضع كود.')).setMinLength(3).setMaxLength(32),
      )
      .addIntegerOption((opt) =>
        opt.setName('max_attempts').setDescription(d(lang, 'Wrong codes allowed per member.', 'محاولات الكود الغلط لكل عضو.')).setMinValue(1).setMaxValue(20),
      )
      .addBooleanOption((opt) => opt.setName('enabled').setDescription(d(lang, 'For toggle: on or off.', 'للتبديل: تشغيل أو إطفاء.'))),
    new SlashCommandBuilder()
      .setName('economy')
      .setDescription(d(lang, 'Coins, daily, work, shop and transfers.', 'العملة واليومي والشغل والمتجر والتحويل.'))
      .addSubcommand((sub) =>
        sub
          .setName('balance')
          .setDescription(d(lang, 'Show a wallet.', 'اعرض المحفظة.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Whose wallet.', 'محفظة من.'))),
      )
      .addSubcommand((sub) => sub.setName('daily').setDescription(d(lang, 'Collect your daily coins.', 'استلم عملاتك اليومية.')))
      .addSubcommand((sub) => sub.setName('work').setDescription(d(lang, 'Work for coins.', 'اشتغل وعليك عملات.')))
      .addSubcommand((sub) =>
        sub
          .setName('pay')
          .setDescription(d(lang, 'Send coins to a member.', 'حوّل عملات لعضو.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'لمن.')).setRequired(true))
          .addIntegerOption((opt) => opt.setName('amount').setDescription(d(lang, 'How many.', 'كم.')).setRequired(true).setMinValue(1)),
      )
      .addSubcommand((sub) => sub.setName('top').setDescription(d(lang, 'Richest members.', 'أغنى الأعضاء.')))
      .addSubcommand((sub) =>
        sub
          .setName('shop')
          .setDescription(d(lang, 'Browse or manage the shop.', 'اعرض أو أدِر المتجر.'))
          .addStringOption((opt) =>
            opt
              .setName('action')
              .setDescription(d(lang, 'What to do.', 'شو تسوي.'))
              .addChoices(
                { name: d(lang, 'list', 'عرض'), value: 'list' },
                { name: d(lang, 'add', 'إضافة'), value: 'add' },
                { name: d(lang, 'remove', 'إزالة'), value: 'remove' },
              ),
          )
          .addStringOption((opt) => opt.setName('name').setDescription(d(lang, 'Item name (add).', 'اسم العنصر (إضافة).')))
          .addIntegerOption((opt) => opt.setName('price').setDescription(d(lang, 'Price (add).', 'السعر (إضافة).')).setMinValue(1))
          .addRoleOption((opt) => opt.setName('role').setDescription(d(lang, 'Role it grants (add).', 'الرتبة اللي يعطيها (إضافة).')))
          .addIntegerOption((opt) => opt.setName('stock').setDescription(d(lang, 'Stock, empty = unlimited.', 'الكمية، فاضي = بلا حد.')))
          .addStringOption((opt) => opt.setName('description').setDescription(d(lang, 'Short description.', 'وصف قصير.')))
          .addStringOption((opt) => opt.setName('id').setDescription(d(lang, 'Item id (remove).', 'معرف العنصر (إزالة).'))),
      )
      .addSubcommand((sub) =>
        sub
          .setName('buy')
          .setDescription(d(lang, 'Buy an item.', 'اشترِ عنصر.'))
          .addStringOption((opt) => opt.setName('id').setDescription(d(lang, 'Item id or name.', 'معرف أو اسم العنصر.')).setRequired(true)),
      )
      .addSubcommand((sub) => sub.setName('inventory').setDescription(d(lang, 'What you own.', 'اللي تملكه.')))
      .addSubcommand((sub) =>
        sub
          .setName('admin')
          .setDescription(d(lang, 'Add, remove or set a balance.', 'أضف أو اشل أو حدد رصيد.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'لمن.')).setRequired(true))
          .addStringOption((opt) =>
            opt
              .setName('action')
              .setDescription(d(lang, 'What to do.', 'شو تسوي.'))
              .setRequired(true)
              .addChoices(
                { name: d(lang, 'add', 'إضافة'), value: 'add' },
                { name: d(lang, 'remove', 'إزالة'), value: 'remove' },
                { name: d(lang, 'set', 'تحديد'), value: 'set' },
              ),
          )
          .addIntegerOption((opt) => opt.setName('amount').setDescription(d(lang, 'How many.', 'كم.')).setRequired(true).setMinValue(0)),
      ),

    new SlashCommandBuilder()
      .setName('profile')
      .setDescription(d(lang, 'Member card: coins, level and streak.', 'كارت العضو: العملات والمستوى والستريك.'))
      .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Whose card.', 'كارت من.'))),

    new SlashCommandBuilder()
      .setName('top')
      .setDescription(d(lang, 'Leaderboards.', 'المتصدرين.'))
      .addStringOption((opt) =>
        opt
          .setName('type')
          .setDescription(d(lang, 'What to rank.', 'شو ترتب.'))
          .addChoices(
            { name: d(lang, 'balance', 'الرصيد'), value: 'balance' },
            { name: d(lang, 'level', 'المستوى'), value: 'level' },
            { name: d(lang, 'activity', 'التفاعل'), value: 'activity' },
          ),
      ),

    new SlashCommandBuilder()
      .setName('ticket')
      .setDescription(d(lang, 'Support tickets.', 'تكتات الدعم.'))
      .addSubcommand((sub) =>
        sub
          .setName('setup')
          .setDescription(d(lang, 'Configure tickets and post the panel.', 'ظبّط التكتات وانشر البانل.'))
          .addChannelOption((opt) => opt.setName('category').setDescription(d(lang, 'Category new tickets go in.', 'الكاتيجوري اللي تنفتح فيه.')))
          .addChannelOption((opt) => opt.setName('panel_channel').setDescription(d(lang, 'Where the panel goes.', 'وين ينرسل البانل.')))
          .addRoleOption((opt) => opt.setName('support_role').setDescription(d(lang, 'Staff role.', 'رتبة الدعم.')))
          .addChannelOption((opt) => opt.setName('log').setDescription(d(lang, 'Transcript log channel.', 'روم سجل الترانسكريبت.')))
          .addIntegerOption((opt) => opt.setName('max_per_member').setDescription(d(lang, 'Open tickets per member, 0 = unlimited.', 'تكتات مفتوحة للعضو، ٠ = بلا حد.'))),
      )
      .addSubcommand((sub) =>
        sub
          .setName('panel')
          .setDescription(d(lang, 'Post the ticket panel.', 'انشر بانل التكتات.'))
          .addChannelOption((opt) => opt.setName('panel_channel').setDescription(d(lang, 'Where.', 'وين.'))),
      )
      .addSubcommand((sub) => sub.setName('close').setDescription(d(lang, 'Close this ticket.', 'اقفل هذا التكت.')))
      .addSubcommand((sub) => sub.setName('claim').setDescription(d(lang, 'Claim this ticket.', 'استلم هذا التكت.')))
      .addSubcommand((sub) =>
        sub
          .setName('add')
          .setDescription(d(lang, 'Add a member to this ticket.', 'أضف عضو لهذا التكت.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('remove')
          .setDescription(d(lang, 'Remove a member from this ticket.', 'اشل عضو من هذا التكت.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('list')
          .setDescription(d(lang, 'List tickets.', 'اعرض التكتات.'))
          .addStringOption((opt) =>
            opt
              .setName('status')
              .setDescription(d(lang, 'Open or closed.', 'مفتوحة أو مقفلة.'))
              .addChoices({ name: d(lang, 'open', 'مفتوحة'), value: 'open' }, { name: d(lang, 'closed', 'مقفلة'), value: 'closed' }),
          ),
      )
      .addSubcommand((sub) =>
        sub
          .setName('rename')
          .setDescription(d(lang, 'Rename this ticket channel.', 'غيّر اسم روم التكت.'))
          .addStringOption((opt) => opt.setName('name').setDescription(d(lang, 'New name.', 'الاسم الجديد.')).setRequired(true)),
      ),

    new SlashCommandBuilder()
      .setName('giveaway')
      .setDescription(d(lang, 'Giveaways with buttons and rerolls.', 'جيف أواي بأزرار وإعادة سحب.'))
      .addSubcommand((sub) =>
        sub
          .setName('create')
          .setDescription(d(lang, 'Start a giveaway.', 'ابدأ جيف أواي.'))
          .addStringOption((opt) => opt.setName('prize').setDescription(d(lang, 'What they win.', 'شنو يفوزون.')).setRequired(true))
          .addIntegerOption((opt) => opt.setName('minutes').setDescription(d(lang, 'How long it runs.', 'كم دقيقة.')))
          .addIntegerOption((opt) => opt.setName('winners').setDescription(d(lang, 'How many winners.', 'كم فائز.')))
          .addChannelOption((opt) => opt.setName('channel').setDescription(d(lang, 'Where.', 'وين.'))),
      )
      .addSubcommand((sub) =>
        sub
          .setName('end')
          .setDescription(d(lang, 'End a giveaway now.', 'انهِ الجيف أواي الآن.'))
          .addStringOption((opt) => opt.setName('id').setDescription(d(lang, 'Giveaway id, like G-001.', 'معرف الجيف أواي، مثل G-001.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('reroll')
          .setDescription(d(lang, 'Draw a new winner.', 'اسحب فائز جديد.'))
          .addStringOption((opt) => opt.setName('id').setDescription(d(lang, 'Giveaway id.', 'معرف الجيف أواي.')).setRequired(true)),
      )
      .addSubcommand((sub) => sub.setName('list').setDescription(d(lang, 'List giveaways.', 'اعرض الجيف أوايات.'))),

    new SlashCommandBuilder()
      .setName('voice')
      .setDescription(d(lang, 'Temporary voice rooms.', 'رومات صوتية مؤقتة.'))
      .addSubcommand((sub) =>
        sub
          .setName('setup')
          .setDescription(d(lang, 'Set the join-to-create hub.', 'حدد روم الإنشاء التلقائي.'))
          .addChannelOption((opt) => opt.setName('hub').setDescription(d(lang, 'The channel members join.', 'الروم اللي يدخلونه.')))
          .addChannelOption((opt) => opt.setName('category').setDescription(d(lang, 'Where rooms appear.', 'وين تطلع الرومات.')))
          .addChannelOption((opt) => opt.setName('panel_channel').setDescription(d(lang, 'Where the info panel goes.', 'وين بانل الشرح.')))
          .addStringOption((opt) => opt.setName('name').setDescription(d(lang, 'Room name, {user} = their name.', 'اسم الروم، {user} = اسمه.')))
          .addIntegerOption((opt) => opt.setName('limit').setDescription(d(lang, 'Default member limit, 0 = none.', 'حد الأعضاء الافتراضي، ٠ = بلا حد.')))
          .addIntegerOption((opt) => opt.setName('max_rooms').setDescription(d(lang, 'Rooms per member.', 'رومات لكل عضو.'))),
      )
      .addSubcommand((sub) => sub.setName('lock').setDescription(d(lang, 'Lock your room.', 'اقفل رومك.')))
      .addSubcommand((sub) => sub.setName('unlock').setDescription(d(lang, 'Unlock your room.', 'افتح رومك.')))
      .addSubcommand((sub) =>
        sub
          .setName('rename')
          .setDescription(d(lang, 'Rename your room.', 'غيّر اسم رومك.'))
          .addStringOption((opt) => opt.setName('name').setDescription(d(lang, 'New name.', 'الاسم الجديد.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('limit')
          .setDescription(d(lang, 'Set the member limit.', 'حدد حد الأعضاء.'))
          .addIntegerOption((opt) => opt.setName('limit').setDescription(d(lang, '0 = none.', '٠ = بلا حد.')).setRequired(true).setMinValue(0).setMaxValue(99)),
      )
      .addSubcommand((sub) => sub.setName('claim').setDescription(d(lang, 'Take over an ownerless room.', 'استلم روم بلا صاحب.')))
      .addSubcommand((sub) =>
        sub
          .setName('transfer')
          .setDescription(d(lang, 'Give the room to someone.', 'انقل الروم لواحد.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'لمن.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('kick')
          .setDescription(d(lang, 'Move someone out of your room.', 'طلّع واحد من رومك.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true)),
      ),

    new SlashCommandBuilder()
      .setName('music')
      .setDescription(d(lang, 'Play music in voice.', 'شغّل أغاني في الصوت.'))
      .addSubcommand((sub) =>
        sub
          .setName('play')
          .setDescription(d(lang, 'Play a song or a link.', 'شغّل أغنية أو رابط.'))
          .addStringOption((opt) => opt.setName('query').setDescription(d(lang, 'Name or URL.', 'الاسم أو الرابط.')).setRequired(true)),
      )
      .addSubcommand((sub) => sub.setName('skip').setDescription(d(lang, 'Skip the current track.', 'تخطَّ الأغنية.')))
      .addSubcommand((sub) => sub.setName('stop').setDescription(d(lang, 'Stop and leave.', 'وقّف واطلع.')))
      .addSubcommand((sub) => sub.setName('pause').setDescription(d(lang, 'Pause.', 'إيقاف مؤقت.')))
      .addSubcommand((sub) => sub.setName('resume').setDescription(d(lang, 'Resume.', 'كمّل.')))
      .addSubcommand((sub) =>
        sub
          .setName('volume')
          .setDescription(d(lang, 'Set the volume.', 'حدد الصوت.'))
          .addIntegerOption((opt) => opt.setName('percent').setDescription(d(lang, '0 to 150.', 'من ٠ إلى ١٥٠.')).setRequired(true).setMinValue(0).setMaxValue(150)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('loop')
          .setDescription(d(lang, 'Loop off, track or queue.', 'تكرار: طفي، أغنية، قائمة.'))
          .addStringOption((opt) =>
            opt
              .setName('mode')
              .setDescription(d(lang, 'Mode.', 'الطريقة.'))
              .addChoices(
                { name: d(lang, 'off', 'طفي'), value: 'off' },
                { name: d(lang, 'track', 'أغنية'), value: 'track' },
                { name: d(lang, 'queue', 'قائمة'), value: 'queue' },
              ),
          ),
      )
      .addSubcommand((sub) => sub.setName('queue').setDescription(d(lang, 'Show the queue.', 'اعرض القائمة.')))
      .addSubcommand((sub) => sub.setName('nowplaying').setDescription(d(lang, 'What is playing now.', 'شنو شغال الآن.'))),

    new SlashCommandBuilder()
      .setName('avatar')
      .setDescription(d(lang, 'Show a member’s avatar.', 'اعرض أفتار عضو.'))
      .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Whose avatar.', 'أفتار من.'))),

    new SlashCommandBuilder()
      .setName('userinfo')
      .setDescription(d(lang, 'Member details.', 'معلومات العضو.'))
      .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.'))),

    new SlashCommandBuilder().setName('serverinfo').setDescription(d(lang, 'Server details.', 'معلومات السيرفر.')),

    new SlashCommandBuilder().setName('ping').setDescription(d(lang, 'Gateway latency and uptime.', 'سرعة الاتصال ومدة التشغيل.')),

    new SlashCommandBuilder()
      .setName('fun')
      .setDescription(d(lang, 'Interaction commands with GIFs.', 'أوامر تفاعل مع صور متحركة.'))
      .addSubcommand((sub) =>
        sub
          .setName('hug')
          .setDescription(d(lang, 'Hug someone.', 'عانق أحد.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('pat')
          .setDescription(d(lang, 'Pat someone.', 'ربت على أحد.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('slap')
          .setDescription(d(lang, 'Slap someone.', 'كفخ أحد.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('poke')
          .setDescription(d(lang, 'Poke someone.', 'انكز أحد.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('kiss')
          .setDescription(d(lang, 'Kiss someone.', 'بوس أحد.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('bite')
          .setDescription(d(lang, 'Bite someone.', 'عض أحد.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('wave')
          .setDescription(d(lang, 'Wave at someone.', 'سلّم على أحد.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('highfive')
          .setDescription(d(lang, 'High-five someone.', 'صفق كف مع أحد.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('cuddle')
          .setDescription(d(lang, 'Cuddle someone.', 'تحاضن مع أحد.'))
          .addUserOption((opt) => opt.setName('user').setDescription(d(lang, 'Who.', 'من.')).setRequired(true)),
      ),
    new SlashCommandBuilder()
      .setName('afk')
      .setDescription(d(lang, 'Mark yourself away, or come back.', 'سجّل نفسك بعيد، أو ارجع.'))
      .addStringOption((opt) => opt.setName('reason').setDescription(d(lang, 'Why you are away.', 'سبب الغياب.'))),
    new SlashCommandBuilder()
      .setName('summon')
      .setDescription(d(lang, 'Pull members into your voice channel.', 'اسحب أعضاء إلى قناتك الصوتية.'))
      .addStringOption((opt) =>
        opt
          .setName('users')
          .setDescription(d(lang, 'Who to summon (mention up to three).', 'من تستدعي (اذكر حتى ثلاثة).'))
          .setRequired(true),
      ),
    buildStealCommand(lang),
  ];
  return [...commands.map((command) => command.toJSON()), ...buildExtraCommands(lang), ...buildSurfaceCommands(lang)];
}

export const SYSTEM_COMMANDS = new Set([
  'steal',
  'mod',
  'say',
  'announce',
  'verify',
  'economy',
  'profile',
  'top',
  'ticket',
  'giveaway',
  'voice',
  'music',
  'avatar',
  'userinfo',
  'serverinfo',
  'ping',
  'fun',
  'afk',
  'summon',
  ...EXTRA_COMMANDS,
  ...SURFACE_COMMANDS,
]);

export async function handleSystemCommand(
  interaction: ChatInputCommandInteraction,
  ctx: SystemsContext,
  music: MusicService,
): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: 'This command works inside a server only.', flags: MessageFlags.Ephemeral });
    return;
  }
  switch (interaction.commandName) {
    case 'mod':
      return handleMod(interaction, ctx);
    case 'say':
      return handleSay(interaction, ctx);
    case 'announce':
      return handleAnnounce(interaction, ctx);
    case 'verify':
      return handleActivation(interaction, ctx);
    case 'economy':
      return handleEconomy(interaction, ctx);
    case 'profile':
      return handleProfile(interaction, ctx);
    case 'top':
      return handleTop(interaction, ctx);
    case 'ticket':
      return handleTicket(interaction, ctx);
    case 'giveaway':
      return handleGiveaway(interaction, ctx);
    case 'voice':
      return handleVoice(interaction, ctx);
    case 'music':
      return handleMusic(interaction, ctx, music);
    case 'avatar':
      return handleAvatar(interaction, ctx);
    case 'userinfo':
      return handleUserInfo(interaction, ctx);
    case 'serverinfo':
      return handleServerInfo(interaction, ctx);
    case 'ping':
      return handlePing(interaction, ctx);
    case 'fun':
      return handleFun(interaction, ctx);
    case 'afk':
      return handleAfk(interaction, ctx);
    case 'summon':
      return handleSummon(interaction, ctx);
    case 'steal':
      return handleSteal(interaction, ctx);
    default:
      if (EXTRA_COMMANDS.has(interaction.commandName)) return handleExtraCommand(interaction, ctx);
      if (SURFACE_COMMANDS.has(interaction.commandName)) return handleSurface(interaction, ctx);
      return;
  }
}

/** Returns true when the component belonged to a system. */
export async function handleSystemComponent(
  interaction: ButtonInteraction | StringSelectMenuInteraction | UserSelectMenuInteraction,
  ctx: SystemsContext,
  music?: MusicService,
): Promise<boolean> {
  const id = interaction.customId;
  if (id.startsWith('onyx:mus:')) {
    if (!music) return false;
    if (!interaction.isButton()) return false;
    await music.handleButton(interaction);
    return true;
  }
  if (id === 'onyx:roles:pick' && interaction.isStringSelectMenu()) {
    await handleRolesSelect(interaction, ctx);
    return true;
  }
  if (id === 'onyx:help' && interaction.isStringSelectMenu()) {
    const guildId = interaction.guildId ?? '';
    const lang: Lang = ctx.store.getGuild(guildId)?.locale ?? 'en';
    const groups = helpGroups(lang);
    const key = interaction.values[0] ?? groups[0]?.key;
    await interaction.deferUpdate();
    const png = await renderHelp(groups, key, lang);
    await interaction.editReply({ files: [{ attachment: png, name: 'help.png' }], components: [helpMenu(groups, key, lang)] });
    return true;
  }
  if (!interaction.isButton()) return false;
  if (id === 'onyx:verify') {
    await handleVerifyButton(interaction, ctx);
    return true;
  }
  if (id === 'onyx:ticket:open') {
    await handleTicketOpen(interaction, ctx);
    return true;
  }
  if (id === 'onyx:ticket:close') {
    await handleTicketCloseButton(interaction, ctx);
    return true;
  }
  if (id === 'onyx:ticket:claim') {
    await handleTicketClaimButton(interaction, ctx);
    return true;
  }
  if (id === TICKET_TOOLS && interaction.isStringSelectMenu()) {
    await handleTicketTools(interaction, ctx);
    return true;
  }
  if (id.startsWith(TICKET_PRIORITY) && interaction.isStringSelectMenu()) {
    await handleTicketPriorityMenu(interaction, ctx);
    return true;
  }
  if (id.startsWith(TICKET_MEMBER) && interaction.isUserSelectMenu()) {
    await handleTicketMemberSelect(interaction, ctx);
    return true;
  }
  if (id.startsWith(TICKET_CONFIRM) && interaction.isButton()) {
    await handleTicketConfirm(interaction, ctx);
    return true;
  }
  if (id.startsWith('onyx:give:enter:')) {
    await handleGiveawayEntry(interaction, ctx, id.slice('onyx:give:enter:'.length));
    return true;
  }
  if (id.startsWith('onyx:voice:')) {
    const [, , action, channelId] = id.split(':');
    await handleVoiceButton(interaction, ctx, action, channelId);
    return true;
  }
  if (id.startsWith('onyx:eco:')) {
    const action = id.split(':')[2];
    await handleEconomyButton(interaction, ctx, action);
    return true;
  }
  return false;
}

export async function handleSystemModal(
  interaction: ModalSubmitInteraction,
  ctx: SystemsContext,
): Promise<boolean> {
  if (interaction.customId === 'onyx:verify:code') {
    await handleVerifyModal(interaction, ctx);
    return true;
  }
  if (interaction.customId === 'onyx:ticket:new') {
    await handleTicketModal(interaction, ctx);
    return true;
  }
  if (interaction.customId.startsWith(TICKET_RENAME)) {
    await handleTicketRenameModal(interaction, ctx);
    return true;
  }
  if (interaction.customId.startsWith('onyx:voice:renamemodal:') || interaction.customId.startsWith('onyx:voice:limitmodal:')) {
    await handleVoiceModal(interaction, ctx);
    return true;
  }
  return false;
}

async function handleEconomyButton(interaction: ButtonInteraction, ctx: SystemsContext, action: string): Promise<void> {
  const guild = interaction.guild;
  if (!guild) return;
  const lang: Lang = ctx.store.getGuild(guild.id)?.locale ?? 'en';
  const eco = ctx.systems.getGuild(guild.id).economy;
  const profile = ctx.systems.profile(guild.id, interaction.user.id, interaction.user.tag);
  if (action === 'daily') {
    const last = profile.lastDaily ? new Date(profile.lastDaily).getTime() : 0;
    const wait = eco.daily.hours * 3600000 - (Date.now() - last);
    if (last && wait > 0) {
      await interaction.reply({ content: `${em('clock')} ${Math.round(wait / 60000)}m`, flags: MessageFlags.Ephemeral });
      return;
    }
    profile.streak = last && Date.now() - last < 48 * 3600000 ? profile.streak + 1 : 1;
    const bonus = Math.min(eco.daily.streakMax, (profile.streak - 1) * eco.daily.streakStep);
    profile.lastDaily = new Date().toISOString();
    ctx.systems.adjust(guild.id, interaction.user.id, interaction.user.tag, eco.daily.amount + bonus);
    await interaction.reply({ content: `${em('check')} +${eco.daily.amount + bonus}`, flags: MessageFlags.Ephemeral });
    return;
  }
  if (action === 'work') {
    const last = profile.lastWork ? new Date(profile.lastWork).getTime() : 0;
    const wait = eco.work.minutes * 60000 - (Date.now() - last);
    if (last && wait > 0) {
      await interaction.reply({ content: `${em('clock')} ${Math.round(wait / 60000)}m`, flags: MessageFlags.Ephemeral });
      return;
    }
    const pay = Math.floor(Math.random() * (eco.work.max - eco.work.min + 1)) + eco.work.min;
    profile.lastWork = new Date().toISOString();
    ctx.systems.adjust(guild.id, interaction.user.id, interaction.user.tag, pay);
    await interaction.reply({ content: `${em('check')} +${pay}`, flags: MessageFlags.Ephemeral });
    return;
  }
  if (action === 'top') {
    const rows = ctx.systems.top(guild.id, 10);
    await interaction.reply({
      embeds: [
        {
          color: 0x3b82f6,
          title: lang === 'ar' ? 'أعلى الأرصدة' : 'Top balances',
          description: rows.length
            ? rows.map((row, index) => `**${index + 1}.** <@${row.userId}> — ${row.balance + row.bank}`).join('\n')
            : lang === 'ar'
              ? 'ما في أحد بعد.'
              : 'Nobody yet.',
        },
      ],
      flags: MessageFlags.Ephemeral,
    });
  }
}

export type { Interaction };
