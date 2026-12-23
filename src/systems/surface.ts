import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type GuildMember,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
  type TextChannel,
} from 'discord.js';
import type { Lang } from '../i18n';
import type { SystemsContext } from './context';
import { panelEmbed } from './cards';
import { TRIGGER_LIST } from './profile-room';
import { BADGE_KINDS, badgeState, renderBadgeCard, renderNitroCard, type BadgeKind } from './badge-cards';
import { readNitro } from './nitro';
import { badgeStats } from './badge-stats';
import type { ModuleKey } from '../types';

/* The wide surface: one command per job, so a member types /ban instead of
   /mod ban, and the dashboard's command page can show each one on its own line.
   Everything here writes the same stores the panel and the dashboard write, so a
   /warn from Discord shows up in the case log and on the site. */

const t = (lang: Lang, en: string, ar: string): string => (lang === 'ar' ? ar : en);

const langOf = (ctx: SystemsContext, guildId: string): Lang => ctx.store.getGuild(guildId)?.locale ?? 'en';

const ok = (lang: Lang, title: string, description: string): EmbedBuilder =>
  panelEmbed({ lang, title, description });

const stamp = (ms: number): string => `<t:${Math.floor(ms / 1000)}:F> · <t:${Math.floor(ms / 1000)}:R>`;

/** one card per member every 20 seconds, the same pace the reference uses */
const BADGE_COOLDOWN = 20_000;
const badgeUsed = new Map<string, number>();

const hex = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const clean = value.replace('#', '').trim();
  return /^[0-9a-fA-F]{6}$/.test(clean) ? `#${clean.toLowerCase()}` : null;
};

async function say(interaction: ChatInputCommandInteraction, embed: EmbedBuilder, ephemeral = true): Promise<void> {
  const payload = { embeds: [embed], ...(ephemeral ? { flags: MessageFlags.Ephemeral as const } : {}) };
  if (interaction.deferred || interaction.replied) await interaction.editReply(payload as never);
  else await interaction.reply(payload as never);
}

async function deny(interaction: ChatInputCommandInteraction, lang: Lang, en: string, ar: string): Promise<void> {
  await say(interaction, ok(lang, t(lang, 'Not now', 'مو الحين'), t(lang, en, ar)));
}

const MOD_REASON = (lang: Lang): string => t(lang, 'No reason given.', 'بدون سبب.');

/** Every action lands in the case log, so /history and the dashboard agree. */
function record(
  ctx: SystemsContext,
  interaction: ChatInputCommandInteraction,
  action: string,
  target: { id: string; tag: string } | null,
  detail: string,
  module: ModuleKey | 'system' = 'system',
): void {
  const guild = interaction.guild!;
  ctx.store.addCase({
    guildId: guild.id,
    module,
    severity: 'high',
    title: `${action}${target ? ` · ${target.tag}` : ''}`,
    detail,
    actorId: interaction.user.id,
    actorTag: interaction.user.tag,
    targetId: target?.id ?? null,
    targetTag: target?.tag ?? null,
    action,
    status: 'resolved',
  });
}

export const SURFACE_COMMANDS = new Set([
  'profile-room',
  'badge',
  'ban',
  'unban',
  'kick',
  'timeout',
  'warn',
  'warnings',
  'mute',
  'unmute',
  'purge',
  'slowmode',
  'lock',
  'unlock',
  'hide',
  'unhide',
  'nick',
  'topic',
  'role',
  'cases',
  'case',
  'caseclose',
  'antinuke',
  'raidmode',
  'joingate',
  'verification',
  'autorole',
  'starboard',
  'goodbye',
  'stats',
  'uptime',
  'rank',
  'leaderboard',
  'color',
  'suggest',
  'reminder',
  'invites',
  'members',
]);

export function buildSurfaceCommands(lang: Lang): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  const reason = (opt: { setName: (n: string) => unknown; setDescription: (d: string) => unknown }) => opt;
  const user = (name: string, en: string, ar: string, required = true) =>
    new SlashCommandBuilder().addUserOption((o) => o.setName(name).setDescription(t(lang, en, ar)).setRequired(required));

  const commands = [
    new SlashCommandBuilder()
      .setName('ban')
      .setDescription(t(lang, 'Ban a member and log the case.', 'احظر عضو وسجّل الحالة.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
      .addUserOption((o) => o.setName('user').setDescription(t(lang, 'Who to ban.', 'من تحظر.')).setRequired(true))
      .addStringOption((o) => o.setName('reason').setDescription(t(lang, 'Why.', 'السبب.')))
      .addIntegerOption((o) => o.setName('delete_days').setDescription(t(lang, 'Delete their messages from the last N days.', 'احذف رسائله من آخر N يوم.')).setMinValue(0).setMaxValue(7)),
    new SlashCommandBuilder()
      .setName('unban')
      .setDescription(t(lang, 'Lift a ban by user id.', 'ارفع حظر بمعرّف العضو.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
      .addStringOption((o) => o.setName('user_id').setDescription(t(lang, 'The user id.', 'معرّف العضو.')).setRequired(true))
      .addStringOption((o) => o.setName('reason').setDescription(t(lang, 'Why.', 'السبب.'))),
    new SlashCommandBuilder()
      .setName('kick')
      .setDescription(t(lang, 'Kick a member and log the case.', 'اطرد عضو وسجّل الحالة.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
      .addUserOption((o) => o.setName('user').setDescription(t(lang, 'Who to kick.', 'من تطرد.')).setRequired(true))
      .addStringOption((o) => o.setName('reason').setDescription(t(lang, 'Why.', 'السبب.'))),
    new SlashCommandBuilder()
      .setName('timeout')
      .setDescription(t(lang, 'Time a member out.', 'أعطِ عضو تايم أوت.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((o) => o.setName('user').setDescription(t(lang, 'Who.', 'من.')).setRequired(true))
      .addIntegerOption((o) => o.setName('minutes').setDescription(t(lang, 'How long, 1 to 40320.', 'كم دقيقة، 1 إلى 40320.')).setMinValue(1).setMaxValue(40320).setRequired(true))
      .addStringOption((o) => o.setName('reason').setDescription(t(lang, 'Why.', 'السبب.'))),
    new SlashCommandBuilder()
      .setName('warn')
      .setDescription(t(lang, 'Warn a member; warnings are kept per member.', 'حذّر عضو؛ التحذيرات تنحفظ لكل عضو.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((o) => o.setName('user').setDescription(t(lang, 'Who.', 'من.')).setRequired(true))
      .addStringOption((o) => o.setName('reason').setDescription(t(lang, 'Why.', 'السبب.')).setRequired(true)),
    new SlashCommandBuilder()
      .setName('warnings')
      .setDescription(t(lang, 'Every warning on a member.', 'كل التحذيرات على عضو.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((o) => o.setName('user').setDescription(t(lang, 'Who.', 'من.'))),
    new SlashCommandBuilder()
      .setName('mute')
      .setDescription(t(lang, 'Mute a member for ten minutes.', 'أسكت عضو عشر دقائق.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((o) => o.setName('user').setDescription(t(lang, 'Who.', 'من.')).setRequired(true))
      .addIntegerOption((o) => o.setName('minutes').setDescription(t(lang, 'How long, defaults to 10.', 'كم دقيقة، الافتراضي 10.')).setMinValue(1).setMaxValue(40320))
      .addStringOption((o) => o.setName('reason').setDescription(t(lang, 'Why.', 'السبب.'))),
    new SlashCommandBuilder()
      .setName('unmute')
      .setDescription(t(lang, 'Lift a timeout.', 'ارفع التايم أوت.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((o) => o.setName('user').setDescription(t(lang, 'Who.', 'من.')).setRequired(true)),
    new SlashCommandBuilder()
      .setName('purge')
      .setDescription(t(lang, 'Delete the last N messages here.', 'احذف آخر N رسالة هنا.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addIntegerOption((o) => o.setName('count').setDescription(t(lang, '1 to 100.', 'من 1 إلى 100.')).setMinValue(1).setMaxValue(100).setRequired(true))
      .addUserOption((o) => o.setName('user').setDescription(t(lang, 'Only that member messages.', 'رسائل هذا العضو فقط.'))),
    new SlashCommandBuilder()
      .setName('slowmode')
      .setDescription(t(lang, 'Set slowmode in seconds, 0 turns it off.', 'حدد التبريد بالثواني، 0 يطفيه.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addIntegerOption((o) => o.setName('seconds').setDescription(t(lang, '0 to 21600.', 'من 0 إلى 21600.')).setMinValue(0).setMaxValue(21600).setRequired(true)),
    new SlashCommandBuilder()
      .setName('lock')
      .setDescription(t(lang, 'Stop members from posting here.', 'امنع الأعضاء من الكتابة هنا.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addStringOption((o) => o.setName('reason').setDescription(t(lang, 'Why.', 'السبب.'))),
    new SlashCommandBuilder()
      .setName('unlock')
      .setDescription(t(lang, 'Let members post here again.', 'سمح للأعضاء بالكتابة هنا مرة ثانية.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
    new SlashCommandBuilder()
      .setName('hide')
      .setDescription(t(lang, 'Hide this channel from everyone.', 'خفي هذا الروم عن الكل.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
    new SlashCommandBuilder()
      .setName('unhide')
      .setDescription(t(lang, 'Show this channel again.', 'أظهر هذا الروم مرة ثانية.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
    new SlashCommandBuilder()
      .setName('nick')
      .setDescription(t(lang, 'Change a member nickname.', 'غيّر كنية عضو.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageNicknames)
      .addUserOption((o) => o.setName('user').setDescription(t(lang, 'Who.', 'من.')).setRequired(true))
      .addStringOption((o) => o.setName('name').setDescription(t(lang, 'New nickname, empty clears it.', 'الكنية الجديدة، فاضي يمسحها.'))),
    new SlashCommandBuilder()
      .setName('topic')
      .setDescription(t(lang, 'Set this channel topic.', 'حدد موضوع هذا الروم.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addStringOption((o) => o.setName('text').setDescription(t(lang, 'Up to 1024 characters.', 'إلى 1024 حرف.')).setRequired(true)),
    new SlashCommandBuilder()
      .setName('role')
      .setDescription(t(lang, 'Give or take a role.', 'اعطِ أو اسحب رتبة.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
      .addSubcommand((sub) =>
        sub
          .setName('add')
          .setDescription(t(lang, 'Add a role to a member.', 'أضف رتبة لعضو.'))
          .addUserOption((o) => o.setName('user').setDescription(t(lang, 'Who.', 'من.')).setRequired(true))
          .addRoleOption((o) => o.setName('role').setDescription(t(lang, 'Which role.', 'أي رتبة.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('remove')
          .setDescription(t(lang, 'Take a role from a member.', 'اسحب رتبة من عضو.'))
          .addUserOption((o) => o.setName('user').setDescription(t(lang, 'Who.', 'من.')).setRequired(true))
          .addRoleOption((o) => o.setName('role').setDescription(t(lang, 'Which role.', 'أي رتبة.')).setRequired(true)),
      ),
    new SlashCommandBuilder()
      .setName('cases')
      .setDescription(t(lang, 'Recent cases in this server.', 'آخر الحالات في هذا السيرفر.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addIntegerOption((o) => o.setName('count').setDescription(t(lang, 'How many, default 10.', 'كم، الافتراضي 10.')).setMinValue(1).setMaxValue(25)),
    new SlashCommandBuilder()
      .setName('case')
      .setDescription(t(lang, 'One case in full.', 'حالة واحدة كاملة.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addStringOption((o) => o.setName('id').setDescription(t(lang, 'Case id, like C-0007.', 'معرّف الحالة، مثل C-0007.')).setRequired(true)),
    new SlashCommandBuilder()
      .setName('caseclose')
      .setDescription(t(lang, 'Mark a case resolved.', 'حدد حالة كمحلولة.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addStringOption((o) => o.setName('id').setDescription(t(lang, 'Case id.', 'معرّف الحالة.')).setRequired(true)),
    new SlashCommandBuilder()
      .setName('antinuke')
      .setDescription(t(lang, 'Anti-nuke thresholds, read or set.', 'حدود مكافحة التخريب: اقرأ أو حدد.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addStringOption((o) =>
        o
          .setName('action')
          .setDescription(t(lang, 'Which counter.', 'أي عدّاد.'))
          .addChoices(
            { name: 'ban', value: 'ban' },
            { name: 'kick', value: 'kick' },
            { name: 'channel', value: 'channelCreate' },
            { name: 'role', value: 'roleCreate' },
            { name: 'webhook', value: 'webhookCreate' },
          ),
      )
      .addIntegerOption((o) => o.setName('count').setDescription(t(lang, 'How many before it fires.', 'كم قبل ما يشتغل.')).setMinValue(1).setMaxValue(50))
      .addIntegerOption((o) => o.setName('seconds').setDescription(t(lang, 'Inside this window.', 'داخل هذه المدة بالثواني.')).setMinValue(5).setMaxValue(600)),
    new SlashCommandBuilder()
      .setName('raidmode')
      .setDescription(t(lang, 'Freeze joins and posts right now, or lift it.', 'جمّد الدخول والكتابة الآن، أو فك التجميد.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addStringOption((o) =>
        o
          .setName('state')
          .setDescription(t(lang, 'On or off.', 'تشغيل أو إطفاء.'))
          .addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' }),
      ),
    new SlashCommandBuilder()
      .setName('joingate')
      .setDescription(t(lang, 'Minimum account age to join.', 'أقل عمر حساب مسموح له بالدخول.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addIntegerOption((o) => o.setName('days').setDescription(t(lang, '0 turns the gate off.', '0 يطفي البوابة.')).setMinValue(0).setMaxValue(90))
      .addBooleanOption((o) => o.setName('kick_new').setDescription(t(lang, 'Also kick accounts younger than the gate.', 'اطرد كمان الحسابات الأصغر من الحد.'))),
    new SlashCommandBuilder()
      .setName('verification')
      .setDescription(t(lang, 'The verify gate: role, channel, mode.', 'بوابة التحقق: الرتبة، الروم، الطريقة.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand((sub) =>
        sub
          .setName('set')
          .setDescription(t(lang, 'Point the gate at a role and a channel.', 'وجّه البوابة لرتبة وروم.'))
          .addRoleOption((o) => o.setName('role').setDescription(t(lang, 'Role handed out.', 'الرتبة اللي تنعطى.')).setRequired(true))
          .addChannelOption((o) => o.setName('channel').setDescription(t(lang, 'Where the panel is.', 'وين البانل.')).addChannelTypes(ChannelType.GuildText))
          .addStringOption((o) =>
            o
              .setName('mode')
              .setDescription(t(lang, 'Button or code.', 'زر أو كود.'))
              .addChoices({ name: 'button', value: 'button' }, { name: 'code', value: 'code' }),
          ),
      )
      .addSubcommand((sub) => sub.setName('off').setDescription(t(lang, 'Turn the gate off.', 'اطفِ البوابة.'))),
    new SlashCommandBuilder()
      .setName('autorole')
      .setDescription(t(lang, 'Roles given to new members.', 'رتب تنعطى للأعضاء الجدد.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
      .addSubcommand((sub) =>
        sub
          .setName('add')
          .setDescription(t(lang, 'Add one.', 'أضف واحدة.'))
          .addRoleOption((o) => o.setName('role').setDescription(t(lang, 'Which role.', 'أي رتبة.')).setRequired(true)),
      )
      .addSubcommand((sub) =>
        sub
          .setName('remove')
          .setDescription(t(lang, 'Remove one.', 'احذف واحدة.'))
          .addRoleOption((o) => o.setName('role').setDescription(t(lang, 'Which role.', 'أي رتبة.')).setRequired(true)),
      )
      .addSubcommand((sub) => sub.setName('list').setDescription(t(lang, 'What is set now.', 'اللي محدد حالياً.'))),
    new SlashCommandBuilder()
      .setName('starboard')
      .setDescription(t(lang, 'Pin the best messages to a starboard channel.', 'ثبّت أفضل الرسائل في روم ستار بورد.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand((sub) =>
        sub
          .setName('set')
          .setDescription(t(lang, 'Channel and star threshold.', 'الروم وعدد النجوم.'))
          .addChannelOption((o) => o.setName('channel').setDescription(t(lang, 'Where stars go.', 'وين تروح النجوم.')).addChannelTypes(ChannelType.GuildText).setRequired(true))
          .addIntegerOption((o) => o.setName('stars').setDescription(t(lang, 'Stars needed, default 3.', 'النجوم المطلوبة، الافتراضي 3.')).setMinValue(1).setMaxValue(20)),
      )
      .addSubcommand((sub) => sub.setName('off').setDescription(t(lang, 'Turn it off.', 'اطفيه.'))),
    new SlashCommandBuilder()
      .setName('goodbye')
      .setDescription(t(lang, 'The leave message.', 'رسالة الوداع.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addChannelOption((o) => o.setName('channel').setDescription(t(lang, 'Where it posts.', 'وين تنشر.')).addChannelTypes(ChannelType.GuildText))
      .addStringOption((o) => o.setName('message').setDescription(t(lang, 'Text with {user} and {server}.', 'نص فيه {user} و {server}.'))),
    new SlashCommandBuilder()
      .setName('stats')
      .setDescription(t(lang, 'This server at a glance.', 'هذا السيرفر بنظرة.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
    new SlashCommandBuilder().setName('uptime').setDescription(t(lang, 'How long the bot has been up.', 'من متى البوت شغال.')),
    new SlashCommandBuilder()
      .setName('rank')
      .setDescription(t(lang, 'Level and XP of a member.', 'مستوى عضو و XP.'))
      .addUserOption((o) => o.setName('user').setDescription(t(lang, 'Who, defaults to you.', 'من، الافتراضي أنت.'))),
    new SlashCommandBuilder()
      .setName('leaderboard')
      .setDescription(t(lang, 'Top members by level or balance.', 'أعلى الأعضاء بالمستوى أو الرصيد.'))
      .addStringOption((o) =>
        o
          .setName('by')
          .setDescription(t(lang, 'Level or money.', 'المستوى أو الفلوس.'))
          .addChoices({ name: 'level', value: 'level' }, { name: 'money', value: 'money' }),
      ),
    new SlashCommandBuilder()
      .setName('color')
      .setDescription(t(lang, 'Pick your name colour from the server colours.', 'اختر لون اسمك من ألوان السيرفر.'))
      .addSubcommand((sub) => sub.setName('list').setDescription(t(lang, 'Colours you can pick.', 'الألوان اللي تقدر تختارها.')))
      .addSubcommand((sub) =>
        sub
          .setName('set')
          .setDescription(t(lang, 'Take a colour role.', 'خذلك رتبة لون.'))
          .addRoleOption((o) => o.setName('role').setDescription(t(lang, 'A role that has a colour.', 'رتبة عندها لون.')).setRequired(true)),
      ),
    new SlashCommandBuilder()
      .setName('suggest')
      .setDescription(t(lang, 'Post a suggestion with voting.', 'انشر اقتراح مع تصويت.'))
      .addStringOption((o) => o.setName('text').setDescription(t(lang, 'Your idea.', 'فكرتك.')).setRequired(true)),
    new SlashCommandBuilder()
      .setName('reminder')
      .setDescription(t(lang, 'Ping me about something later.', 'ذكّرني بشي بعدين.'))
      .addSubcommand((sub) =>
        sub
          .setName('set')
          .setDescription(t(lang, 'In how many minutes, and about what.', 'بعد كم دقيقة، وعن شنو.'))
          .addIntegerOption((o) => o.setName('minutes').setDescription(t(lang, '1 to 10080.', 'من 1 إلى 10080.')).setMinValue(1).setMaxValue(10080).setRequired(true))
          .addStringOption((o) => o.setName('text').setDescription(t(lang, 'What to remind you about.', 'شنو تذكرك فيه.')).setRequired(true)),
      )
      .addSubcommand((sub) => sub.setName('list').setDescription(t(lang, 'Your running reminders.', 'تذكيراتك الشغالة.'))),
    new SlashCommandBuilder()
      .setName('invites')
      .setDescription(t(lang, 'Invite counts for this server.', 'عدد الدعوات في هذا السيرفر.'))
      .addSubcommand((sub) => sub.setName('top').setDescription(t(lang, 'Top inviters.', 'أكثر اللي دعوا.')))
      .addSubcommand((sub) =>
        sub
          .setName('me')
          .setDescription(t(lang, 'Your own invites.', 'دعواتك أنت.'))
          .addUserOption((o) => o.setName('user').setDescription(t(lang, 'Someone else.', 'شخص ثاني.'))),
      ),
    new SlashCommandBuilder()
      .setName('members')
      .setDescription(t(lang, 'Who holds a role, or the member counts.', 'مين عنده رتبة، أو أعداد الأعضاء.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addRoleOption((o) => o.setName('role').setDescription(t(lang, 'Count this role.', 'عدّ هذه الرتبة.'))),
    new SlashCommandBuilder()
      .setName('profile-room')
      .setDescription(t(lang, 'The room where plain-text triggers draw profile cards.', 'الروم اللي أوامره النصية ترسم كروت البروفايل.'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand((sub) =>
        sub
          .setName('set')
          .setDescription(t(lang, 'Pick the room and how it behaves.', 'حدد الروم وكيف يشتغل.'))
          .addChannelOption((o) =>
            o.setName('channel').setDescription(t(lang, 'The room.', 'الروم.')).addChannelTypes(ChannelType.GuildText).setRequired(true),
          )
          .addBooleanOption((o) => o.setName('delete_trigger').setDescription(t(lang, 'Delete the trigger message.', 'امسح رسالة الأمر.')))
          .addIntegerOption((o) =>
            o.setName('cooldown').setDescription(t(lang, 'Seconds between cards per member.', 'ثواني بين كل كارت لكل عضو.')).setMinValue(0).setMaxValue(600),
          ),
      )
      .addSubcommand((sub) => sub.setName('off').setDescription(t(lang, 'Turn it off.', 'اطفيه.')))
      .addSubcommand((sub) => sub.setName('status').setDescription(t(lang, 'Show the current setup.', 'اعرض الإعداد الحالي.'))),
    new SlashCommandBuilder()
      .setName('badge')
      .setDescription(t(lang, 'Your progress on one Discord badge, as a card.', 'تقدمك في شارة من شارات ديسكورد، على كارت.'))
      .addStringOption((o) =>
        o
          .setName('type')
          .setDescription(t(lang, 'Which badge.', 'أي شارة.'))
          .setRequired(true)
          .addChoices(
            { name: t(lang, 'Account age', 'عمر الحساب'), value: 'age' },
            { name: t(lang, 'Boost', 'البوست'), value: 'boost' },
            { name: t(lang, 'Streaming', 'البث'), value: 'stream' },
            { name: t(lang, 'Game time', 'وقت اللعب'), value: 'time' },
            { name: t(lang, 'Game variety', 'تنوع الألعاب'), value: 'variety' },
            { name: t(lang, 'Nitro', 'النيترو'), value: 'nitro' },
          ),
      )
      .addUserOption((o) => o.setName('user').setDescription(t(lang, 'Someone else, defaults to you.', 'شخص ثاني، الافتراضي أنت.'))),
  ];

  // keep the tiny helper referenced so the shape stays obvious for the next edit
  void reason;
  void user;
  return commands.map((command) => command.toJSON());
}

export async function handleSurface(interaction: ChatInputCommandInteraction, ctx: SystemsContext): Promise<void> {
  const guild = interaction.guild;
  if (!guild) {
    await interaction.reply({ content: 'This command works inside a server only.', flags: MessageFlags.Ephemeral });
    return;
  }
  const lang = langOf(ctx, guild.id);
  const name = interaction.commandName;
  const me = guild.members.me;

  switch (name) {
    case 'profile-room': {
      const sub = interaction.options.getSubcommand(true);
      const current = ctx.systems.getGuild(guild.id).profileRoom;
      if (sub === 'set') {
        const channel = interaction.options.getChannel('channel', true);
        const del = interaction.options.getBoolean('delete_trigger');
        const cooldown = interaction.options.getInteger('cooldown');
        const next = {
          enabled: true,
          channelId: channel.id,
          deleteTrigger: del ?? current.deleteTrigger,
          cooldownSeconds: cooldown ?? current.cooldownSeconds,
        };
        ctx.systems.patchGuild(guild.id, { profileRoom: next } as never);
        await say(
          interaction,
          ok(
            lang,
            t(lang, 'Profile room set', 'انضبط روم البروفايل'),
            [
              `${t(lang, 'Room', 'الروم')}: <#${channel.id}>`,
              `${t(lang, 'Triggers', 'الأوامر')}: ${TRIGGER_LIST.join(' · ')}`,
              `${t(lang, 'Delete trigger', 'مسح الأمر')}: ${next.deleteTrigger ? t(lang, 'yes', 'نعم') : t(lang, 'no', 'لا')}`,
              `${t(lang, 'Cooldown', 'التبريد')}: ${next.cooldownSeconds}s`,
            ].join('\n'),
          ),
        );
        return;
      }
      if (sub === 'off') {
        ctx.systems.patchGuild(guild.id, { profileRoom: { ...current, enabled: false } } as never);
        await say(interaction, ok(lang, t(lang, 'Profile room off', 'روم البروفايل مطفي'), t(lang, 'Plain-text triggers stop answering.', 'الأوامر النصية بطلت ترد.')));
        return;
      }
      await say(
        interaction,
        ok(
          lang,
          t(lang, 'Profile room', 'روم البروفايل'),
          [
            `${t(lang, 'State', 'الحالة')}: ${current.enabled ? t(lang, 'on', 'شغال') : t(lang, 'off', 'مطفي')}`,
            `${t(lang, 'Room', 'الروم')}: ${current.channelId ? `<#${current.channelId}>` : t(lang, 'not set', 'غير محدد')}`,
            `${t(lang, 'Triggers', 'الأوامر')}: ${TRIGGER_LIST.join(' · ')}`,
            `${t(lang, 'Delete trigger', 'مسح الأمر')}: ${current.deleteTrigger ? t(lang, 'yes', 'نعم') : t(lang, 'no', 'لا')}`,
            `${t(lang, 'Cooldown', 'التبريد')}: ${current.cooldownSeconds}s`,
          ].join('\n'),
        ),
      );
      return;
    }
    case 'badge': {
      const kind = interaction.options.getString('type', true) as BadgeKind;
      if (!BADGE_KINDS.includes(kind)) return void (await deny(interaction, lang, 'Unknown badge.', 'شارة غير معروفة.'));
      const wait = BADGE_COOLDOWN - (Date.now() - (badgeUsed.get(interaction.user.id) ?? 0));
      if (wait > 0) {
        await deny(interaction, lang, `Wait ${Math.ceil(wait / 1000)}s and try again.`, `استنى ${Math.ceil(wait / 1000)} ثانية وجرّب.`);
        return;
      }
      badgeUsed.set(interaction.user.id, Date.now());
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const target = interaction.options.getUser('user') ?? interaction.user;
      if (kind === 'nitro') {
        const info = await readNitro(interaction.client, target.id, guild, lang);
        if (!info) return void (await deny(interaction, lang, 'I could not read that account.', 'ما قدرت أقرأ هذا الحساب.'));
        const card = await renderNitroCard(info, lang);
        await interaction.editReply({ files: [{ attachment: card, name: 'nitro-status.png' }] });
        return;
      }
      const member = await guild.members.fetch(target.id).catch(() => null);
      if (!member) return void (await deny(interaction, lang, 'I could not read their member record.', 'ما قدرت أقرأ بيانات عضويتهم.'));
      const state = badgeState(kind, member, badgeStats(ctx, guild.id, member.id), lang);
      const png = await renderBadgeCard(member, state, lang);
      await interaction.editReply({ files: [{ attachment: png, name: `${kind}-badge.png` }] });
      return;
    }
    case 'ban': {
      const target = interaction.options.getUser('user', true);
      const reason = interaction.options.getString('reason') ?? MOD_REASON(lang);
      const days = interaction.options.getInteger('delete_days') ?? 0;
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        await guild.members.ban(target.id, { reason, deleteMessageSeconds: days * 86400 });
        record(ctx, interaction, 'ban', { id: target.id, tag: target.tag }, reason);
        await say(interaction, ok(lang, t(lang, 'Banned', 'انحظر'), `<@${target.id}> · ${reason}`));
      } catch (error) {
        await say(interaction, ok(lang, t(lang, 'Discord refused', 'ديسكورد رفض'), (error as Error).message));
      }
      return;
    }
    case 'unban': {
      const id = interaction.options.getString('user_id', true).trim();
      const reason = interaction.options.getString('reason') ?? MOD_REASON(lang);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        await guild.members.unban(id, reason);
        record(ctx, interaction, 'unban', { id, tag: id }, reason);
        await say(interaction, ok(lang, t(lang, 'Ban lifted', 'انرفع الحظر'), `<@${id}>`));
      } catch (error) {
        await say(interaction, ok(lang, t(lang, 'Discord refused', 'ديسكورد رفض'), (error as Error).message));
      }
      return;
    }
    case 'kick': {
      const target = interaction.options.getUser('user', true);
      const reason = interaction.options.getString('reason') ?? MOD_REASON(lang);
      const member = await guild.members.fetch(target.id).catch(() => null);
      if (!member) return void (await deny(interaction, lang, 'That member is not here.', 'هذا العضو مو موجود.'));
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        await member.kick(reason);
        record(ctx, interaction, 'kick', { id: target.id, tag: target.tag }, reason);
        await say(interaction, ok(lang, t(lang, 'Kicked', 'انطرد'), `<@${target.id}> · ${reason}`));
      } catch (error) {
        await say(interaction, ok(lang, t(lang, 'Discord refused', 'ديسكورد رفض'), (error as Error).message));
      }
      return;
    }
    case 'timeout':
    case 'mute': {
      const target = interaction.options.getUser('user', true);
      const minutes = interaction.options.getInteger('minutes') ?? 10;
      const reason = interaction.options.getString('reason') ?? MOD_REASON(lang);
      const member = await guild.members.fetch(target.id).catch(() => null);
      if (!member) return void (await deny(interaction, lang, 'That member is not here.', 'هذا العضو مو موجود.'));
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        await member.timeout(minutes * 60_000, reason);
        record(ctx, interaction, name === 'mute' ? 'mute' : 'timeout', { id: target.id, tag: target.tag }, `${minutes}m · ${reason}`);
        await say(interaction, ok(lang, t(lang, 'Timed out', 'انعطى تايم أوت'), `<@${target.id}> · **${minutes}** ${t(lang, 'minutes', 'دقيقة')} · ${reason}`));
      } catch (error) {
        await say(interaction, ok(lang, t(lang, 'Discord refused', 'ديسكورد رفض'), (error as Error).message));
      }
      return;
    }
    case 'unmute': {
      const target = interaction.options.getUser('user', true);
      const member = await guild.members.fetch(target.id).catch(() => null);
      if (!member) return void (await deny(interaction, lang, 'That member is not here.', 'هذا العضو مو موجود.'));
      await member.timeout(null, `by ${interaction.user.tag}`);
      record(ctx, interaction, 'unmute', { id: target.id, tag: target.tag }, 'timeout lifted');
      await say(interaction, ok(lang, t(lang, 'Timeout lifted', 'انرفع التايم أوت'), `<@${target.id}>`));
      return;
    }
    case 'warn': {
      const target = interaction.options.getUser('user', true);
      const reason = interaction.options.getString('reason', true);
      const warning = ctx.systems.addWarning(guild.id, target.id, { reason, byId: interaction.user.id, byTag: interaction.user.tag });
      record(ctx, interaction, 'warn', { id: target.id, tag: target.tag }, reason);
      const all = ctx.systems.listWarnings(guild.id, target.id);
      await say(
        interaction,
        ok(lang, t(lang, 'Warning added', 'انضاف تحذير'), `<@${target.id}> · ${reason}\n${t(lang, 'Warnings now', 'التحذيرات الآن')}: **${all.length}**\n\`${warning.id}\``),
      );
      return;
    }
    case 'warnings': {
      const target = interaction.options.getUser('user') ?? interaction.user;
      const all = ctx.systems.listWarnings(guild.id, target.id);
      await say(
        interaction,
        ok(
          lang,
          `${t(lang, 'Warnings', 'التحذيرات')} · ${target.username}`,
          all.length
            ? all
                .slice(-10)
                .reverse()
                .map((w) => `\`${w.id}\` · ${w.reason} · <@${w.byId}> · <t:${Math.floor(new Date(w.at).getTime() / 1000)}:R>`)
                .join('\n')
            : t(lang, 'No warnings on this member.', 'ما فيه تحذيرات على هذا العضو.'),
        ),
      );
      return;
    }
    case 'purge': {
      const count = interaction.options.getInteger('count', true);
      const user = interaction.options.getUser('user');
      const channel = interaction.channel as TextChannel;
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const fetched = await channel.messages.fetch({ limit: 100 });
      const list = [...fetched.values()].filter((m) => (user ? m.author.id === user.id : true)).slice(0, count);
      const deleted = await channel.bulkDelete(list, true).catch(() => null);
      record(ctx, interaction, 'purge', null, `${deleted?.size ?? 0} messages in #${channel.name}`);
      await say(interaction, ok(lang, t(lang, 'Purged', 'انحذف'), `${deleted?.size ?? 0} ${t(lang, 'messages', 'رسالة')}`));
      return;
    }
    case 'slowmode': {
      const seconds = interaction.options.getInteger('seconds', true);
      const channel = interaction.channel as TextChannel;
      await channel.setRateLimitPerUser(seconds, `by ${interaction.user.tag}`);
      record(ctx, interaction, 'slowmode', null, `${seconds}s in #${channel.name}`);
      await say(interaction, ok(lang, t(lang, 'Slowmode', 'التبريد'), seconds ? `${seconds}s` : t(lang, 'Off', 'مطفي')));
      return;
    }
    case 'lock':
    case 'unlock': {
      const channel = interaction.channel as TextChannel;
      const locked = name === 'lock';
      const everyone = guild.roles.everyone;
      await channel.permissionOverwrites.edit(everyone, { SendMessages: locked ? false : null }, { reason: `by ${interaction.user.tag}` });
      record(ctx, interaction, name, null, `#${channel.name}${interaction.options.getString('reason') ? ` · ${interaction.options.getString('reason')}` : ''}`);
      await say(interaction, ok(lang, locked ? t(lang, 'Locked', 'انقفل') : t(lang, 'Unlocked', 'انفتح'), `<#${channel.id}>`));
      return;
    }
    case 'hide':
    case 'unhide': {
      const channel = interaction.channel as TextChannel;
      const hidden = name === 'hide';
      await channel.permissionOverwrites.edit(guild.roles.everyone, { ViewChannel: hidden ? false : null }, { reason: `by ${interaction.user.tag}` });
      await say(interaction, ok(lang, hidden ? t(lang, 'Hidden', 'انخفى') : t(lang, 'Visible', 'بان'), `<#${channel.id}>`));
      return;
    }
    case 'nick': {
      const target = interaction.options.getUser('user', true);
      const nick = interaction.options.getString('name');
      const member = await guild.members.fetch(target.id).catch(() => null);
      if (!member) return void (await deny(interaction, lang, 'That member is not here.', 'هذا العضو مو موجود.'));
      await member.setNickname(nick ?? null, `by ${interaction.user.tag}`);
      record(ctx, interaction, 'nick', { id: target.id, tag: target.tag }, nick ?? 'cleared');
      await say(interaction, ok(lang, t(lang, 'Nickname set', 'انحددت الكنية'), `<@${target.id}> → ${nick ?? '—'}`));
      return;
    }
    case 'topic': {
      const text = interaction.options.getString('text', true).slice(0, 1024);
      const channel = interaction.channel as TextChannel;
      await channel.setTopic(text, `by ${interaction.user.tag}`);
      await say(interaction, ok(lang, t(lang, 'Topic set', 'انحدد الموضوع'), text));
      return;
    }
    case 'role': {
      const sub = interaction.options.getSubcommand();
      const target = interaction.options.getUser('user', true);
      const roleOpt = interaction.options.getRole('role', true);
      const role = guild.roles.resolve(roleOpt.id);
      if (!role) return void (await deny(interaction, lang, 'That role is not in this server.', 'هذه الرتبة مو في هذا السيرفر.'));
      const member = await guild.members.fetch(target.id).catch(() => null);
      if (!member) return void (await deny(interaction, lang, 'That member is not here.', 'هذا العضو مو موجود.'));
      const top = me?.roles.highest.position ?? 0;
      const rolePos = role.position;
      if (rolePos >= top) return void (await deny(interaction, lang, 'That role sits above mine, I cannot touch it.', 'هذه الرتبة فوق رتبتي، ما أقدر ألمسها.'));
      if (sub === 'add') await member.roles.add(role, `by ${interaction.user.tag}`);
      else await member.roles.remove(role, `by ${interaction.user.tag}`);
      record(ctx, interaction, `role ${sub}`, { id: target.id, tag: target.tag }, `${role.name}`);
      await say(interaction, ok(lang, t(lang, 'Role updated', 'انحدّثت الرتبة'), `<@${target.id}> · <@&${role.id}> · ${sub}`));
      return;
    }
    case 'cases': {
      const count = interaction.options.getInteger('count') ?? 10;
      const rows = ctx.store.listCases({ guildId: guild.id, limit: count }).rows;
      await say(
        interaction,
        ok(
          lang,
          t(lang, 'Recent cases', 'آخر الحالات'),
          rows.length
            ? rows.map((c) => `\`${c.id}\` · **${c.action}** · ${c.targetTag ?? c.title} · ${c.status}`).join('\n')
            : t(lang, 'No cases yet.', 'ما فيه حالات بعد.'),
        ),
      );
      return;
    }
    case 'case': {
      const id = interaction.options.getString('id', true).trim().toUpperCase();
      const recordRow = ctx.store.getCase(id);
      if (!recordRow) return void (await deny(interaction, lang, 'No case with that id.', 'ما فيه حالة بهذا المعرّف.'));
      await say(
        interaction,
        ok(
          lang,
          `${recordRow.id} · ${recordRow.action}`,
          `**${recordRow.title}**\n${recordRow.detail || '—'}\n${t(lang, 'Status', 'الحالة')}: **${recordRow.status}**\n${t(lang, 'By', 'بواسطة')}: <@${recordRow.actorId ?? '0'}>\n${stamp(new Date(recordRow.createdAt).getTime())}`,
        ),
      );
      return;
    }
    case 'caseclose': {
      const id = interaction.options.getString('id', true).trim().toUpperCase();
      const updated = ctx.store.updateCase(id, { status: 'resolved', resolvedAt: new Date().toISOString() });
      if (!updated) return void (await deny(interaction, lang, 'No case with that id.', 'ما فيه حالة بهذا المعرّف.'));
      await say(interaction, ok(lang, t(lang, 'Case closed', 'انقفلت الحالة'), `\`${updated.id}\``));
      return;
    }
    case 'antinuke': {
      const action = interaction.options.getString('action');
      const count = interaction.options.getInteger('count');
      const seconds = interaction.options.getInteger('seconds');
      const cfg = ctx.store.getGuild(guild.id);
      const thresholds = cfg?.modules?.antinuke?.thresholds as Record<string, { count: number; windowMs: number }> | undefined;
      if (!action || !count || !seconds) {
        const rows = Object.entries(thresholds ?? {})
          .map(([key, value]) => `**${key}**: ${value.count} / ${Math.round(value.windowMs / 1000)}s`)
          .join('\n');
        await say(interaction, ok(lang, t(lang, 'Anti-nuke thresholds', 'حدود مكافحة التخريب'), rows || '—'));
        return;
      }
      ctx.store.upsertGuild(guild.id, {
        modules: { antinuke: { thresholds: { [action]: { count, windowMs: seconds * 1000 } } } },
      } as never);
      record(ctx, interaction, 'antinuke', null, `${action}: ${count}/${seconds}s`);
      await say(interaction, ok(lang, t(lang, 'Threshold set', 'انحدّد الحد'), `**${action}**: ${count} / ${seconds}s`));
      return;
    }
    case 'raidmode': {
      const state = interaction.options.getString('state');
      const cfg = ctx.store.getGuild(guild.id);
      const current = Boolean(cfg?.lockdownSnapshot);
      if (!state) {
        await say(interaction, ok(lang, t(lang, 'Raid mode', 'وضع الهجوم'), current ? t(lang, 'On', 'شغال') : t(lang, 'Off', 'مطفي')));
        return;
      }
      const on = state === 'on';
      await ctx.executor.lockdown(guild, on);
      record(ctx, interaction, on ? 'raidmode on' : 'raidmode off', null, `by ${interaction.user.tag}`);
      await say(interaction, ok(lang, on ? t(lang, 'Raid mode on', 'وضع الهجوم شغال') : t(lang, 'Raid mode off', 'وضع الهجوم مطفي'), t(lang, 'Joins are watched closer while it is on.', 'الدخول ينراقب أكثر وهو شغال.')));
      return;
    }
    case 'joingate': {
      const days = interaction.options.getInteger('days');
      const kickNew = interaction.options.getBoolean('kick_new');
      const cfg = ctx.store.getGuild(guild.id);
      if (days === null) {
        const gate = cfg?.modules?.antiraid?.minAccountAgeDays ?? 0;
        await say(interaction, ok(lang, t(lang, 'Join gate', 'بوابة الدخول'), `${gate} ${t(lang, 'days', 'يوم')}`));
        return;
      }
      ctx.store.upsertGuild(guild.id, { modules: { antiraid: { minAccountAgeDays: days, strictNewAccounts: kickNew ?? false } } } as never);
      await say(interaction, ok(lang, t(lang, 'Join gate set', 'انحدّدت البوابة'), `${days} ${t(lang, 'days', 'يوم')}${kickNew ? ` · ${t(lang, 'kicks younger accounts', 'يطرد الحسابات الأصغر')}` : ''}`));
      return;
    }
    case 'verification': {
      const sub = interaction.options.getSubcommand();
      if (sub === 'off') {
        ctx.systems.patchGuild(guild.id, { activation: { enabled: false } } as never);
        await say(interaction, ok(lang, t(lang, 'Verification off', 'التحقق مطفي'), '—'));
        return;
      }
      const role = interaction.options.getRole('role', true);
      const channel = interaction.options.getChannel('channel');
      const mode = (interaction.options.getString('mode') ?? 'button') as 'button' | 'code';
      ctx.systems.patchGuild(guild.id, {
        activation: { enabled: true, roleId: role.id, ...(channel ? { channelId: channel.id } : {}), mode },
      } as never);
      await say(
        interaction,
        ok(lang, t(lang, 'Verification set', 'انحدد التحقق'), `<@&${role.id}>${channel ? ` · <#${channel.id}>` : ''} · **${mode}**`),
      );
      return;
    }
    case 'autorole': {
      const sub = interaction.options.getSubcommand();
      const cfg = ctx.store.getGuild(guild.id);
      const list = new Set<string>((cfg?.modules?.antiraid?.autoRoles as string[] | undefined) ?? []);
      if (sub === 'list') {
        await say(interaction, ok(lang, t(lang, 'Auto roles', 'الرتب التلقائية'), [...list].map((id) => `<@&${id}>`).join(' ') || '—'));
        return;
      }
      const role = interaction.options.getRole('role', true);
      if (sub === 'add') list.add(role.id);
      else list.delete(role.id);
      ctx.store.upsertGuild(guild.id, { modules: { antiraid: { autoRoles: [...list] } } } as never);
      await say(interaction, ok(lang, t(lang, 'Auto roles', 'الرتب التلقائية'), [...list].map((id) => `<@&${id}>`).join(' ') || '—'));
      return;
    }
    case 'starboard': {
      const sub = interaction.options.getSubcommand();
      if (sub === 'off') {
        ctx.systems.patchGuild(guild.id, { welcome: { starboardChannelId: null } } as never);
        await say(interaction, ok(lang, t(lang, 'Starboard off', 'الستار بورد مطفي'), '—'));
        return;
      }
      const channel = interaction.options.getChannel('channel', true);
      const stars = interaction.options.getInteger('stars') ?? 3;
      ctx.systems.patchGuild(guild.id, { welcome: { starboardChannelId: channel.id, starboardStars: stars } } as never);
      await say(interaction, ok(lang, t(lang, 'Starboard set', 'انحدد الستار بورد'), `<#${channel.id}> · ⭐ **${stars}**`));
      return;
    }
    case 'goodbye': {
      const channel = interaction.options.getChannel('channel');
      const message = interaction.options.getString('message');
      if (!channel && !message) {
        const cfg = ctx.systems.getGuild(guild.id).welcome;
        await say(interaction, ok(lang, t(lang, 'Goodbye', 'الوداع'), `**${t(lang, 'Channel', 'الروم')}**: ${cfg.goodbyeChannelId ? `<#${cfg.goodbyeChannelId}>` : '—'}\n**${t(lang, 'Message', 'الرسالة')}**: ${cfg.goodbyeMessage || '—'}`));
        return;
      }
      ctx.systems.patchGuild(guild.id, {
        welcome: { ...(channel ? { goodbyeChannelId: channel.id } : {}), ...(message ? { goodbyeMessage: message } : {}) },
      } as never);
      await say(interaction, ok(lang, t(lang, 'Goodbye saved', 'انحفظ الوداع'), `${channel ? `<#${channel.id}>` : ''} ${message ?? ''}`.trim() || '—'));
      return;
    }
    case 'stats': {
      const members = guild.memberCount;
      const online = guild.members.cache.filter((m) => m.presence && m.presence.status !== 'offline').size;
      const bots = guild.members.cache.filter((m) => m.user.bot).size;
      const cases = ctx.store.listCases({ guildId: guild.id, limit: 1 }).total;
      await say(
        interaction,
        ok(
          lang,
          `${guild.name}`,
          [
            `**${t(lang, 'Members', 'الأعضاء')}**: ${members} · ${t(lang, 'bots', 'بوتات')}: ${bots}`,
            `**${t(lang, 'Online now', 'متصلين الآن')}**: ${online}`,
            `**${t(lang, 'Channels', 'الرومات')}**: ${guild.channels.cache.size} · **${t(lang, 'Roles', 'الرتب')}**: ${guild.roles.cache.size}`,
            `**${t(lang, 'Cases', 'الحالات')}**: ${cases}`,
            `**${t(lang, 'Created', 'أُنشئ')}**: ${stamp(guild.createdTimestamp)}`,
          ].join('\n'),
        ),
      );
      return;
    }
    case 'uptime': {
      const ms = interaction.client.uptime ?? 0;
      const days = Math.floor(ms / 86400000);
      const hours = Math.floor((ms % 86400000) / 3600000);
      const minutes = Math.floor((ms % 3600000) / 60000);
      await say(interaction, ok(lang, t(lang, 'Uptime', 'مدة التشغيل'), `**${days}d ${hours}h ${minutes}m**\n${t(lang, 'Servers', 'السيرفرات')}: ${interaction.client.guilds.cache.size}`));
      return;
    }
    case 'rank':
    case 'leaderboard': {
      const rows = ctx.systems.top(guild.id, 10);
      if (name === 'leaderboard') {
        const by = interaction.options.getString('by') ?? 'level';
        const sorted = [...rows].sort((a, b) => (by === 'money' ? b.balance - a.balance : b.level - a.level || b.xp - a.xp));
        await say(
          interaction,
          ok(
            lang,
            t(lang, 'Leaderboard', 'المتصدرين'),
            sorted.map((p, i) => `**${i + 1}.** <@${p.userId}> · ${by === 'money' ? `${p.balance}` : `L${p.level} · ${p.xp} XP`}`).join('\n') || '—',
          ),
        );
        return;
      }
      const target = interaction.options.getUser('user') ?? interaction.user;
      const profile = ctx.systems.getProfile(guild.id, target.id);
      await say(
        interaction,
        ok(
          lang,
          `${t(lang, 'Rank', 'الرتبة')} · ${target.username}`,
          `**${t(lang, 'Level', 'المستوى')}**: ${profile?.level ?? 0}\n**XP**: ${profile?.xp ?? 0}\n**${t(lang, 'Messages', 'الرسائل')}**: ${profile?.messages ?? 0}\n**${t(lang, 'Balance', 'الرصيد')}**: ${profile?.balance ?? 0}`,
        ),
      );
      return;
    }
    case 'color': {
      const sub = interaction.options.getSubcommand();
      const colored = guild.roles.cache.filter((r) => r.color !== 0 && !r.managed && r.id !== guild.id);
      if (sub === 'list') {
        await say(interaction, ok(lang, t(lang, 'Colours', 'الألوان'), colored.map((r) => `<@&${r.id}>`).join(' ') || '—'));
        return;
      }
      const roleOpt = interaction.options.getRole('role', true);
      const role = guild.roles.resolve(roleOpt.id);
      if (!role) return void (await deny(interaction, lang, 'That role is not in this server.', 'هذه الرتبة مو في هذا السيرفر.'));
      const member = await guild.members.fetch(interaction.user.id);
      const others = member.roles.cache.filter((r) => colored.has(r.id));
      for (const other of others.values()) if (other.id !== role.id) await member.roles.remove(other, 'color switch').catch(() => null);
      await member.roles.add(role, 'color pick').catch(() => null);
      await say(interaction, ok(lang, t(lang, 'Colour set', 'انحدد اللون'), `<@&${role.id}>`));
      return;
    }
    case 'suggest': {
      const text = interaction.options.getString('text', true);
      const embed = panelEmbed({
        lang,
        title: t(lang, 'Suggestion', 'اقتراح'),
        description: text,
        footer: `${interaction.user.tag}`,
      });
      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('suggest:yes').setLabel(t(lang, 'Agree', 'موافق')).setEmoji('👍').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('suggest:no').setLabel(t(lang, 'Disagree', 'غير موافق')).setEmoji('👎').setStyle(ButtonStyle.Secondary),
      );
      await interaction.reply({ embeds: [embed], components: [row] });
      return;
    }
    case 'reminder': {
      const sub = interaction.options.getSubcommand();
      if (sub === 'list') {
        const cfg = ctx.systems.getGuild(guild.id);
        const list = ((cfg as unknown as { reminders?: Array<{ userId: string; text: string; dueAt: string }> }).reminders ?? []).filter(
          (r) => r.userId === interaction.user.id,
        );
        await say(
          interaction,
          ok(lang, t(lang, 'Your reminders', 'تذكيراتك'), list.map((r) => `· ${r.text} — <t:${Math.floor(new Date(r.dueAt).getTime() / 1000)}:R>`).join('\n') || t(lang, 'None running.', 'ما فيه ولا واحد.')),
        );
        return;
      }
      const minutes = interaction.options.getInteger('minutes', true);
      const text = interaction.options.getString('text', true);
      const dueAt = new Date(Date.now() + minutes * 60_000).toISOString();
      const cfg = ctx.systems.getGuild(guild.id) as unknown as { reminders?: Array<{ userId: string; text: string; dueAt: string; channelId: string }> };
      const reminders = [...(cfg.reminders ?? []), { userId: interaction.user.id, text, dueAt, channelId: interaction.channelId }].filter(
        (r) => new Date(r.dueAt).getTime() > Date.now() - 60_000,
      );
      ctx.systems.patchGuild(guild.id, { reminders } as never);
      setTimeout(async () => {
        const channel = await interaction.client.channels.fetch(interaction.channelId).catch(() => null);
        if (channel && 'send' in channel) {
          await (channel as TextChannel).send(`<@${interaction.user.id}> ⏰ ${text}`).catch(() => null);
        }
      }, minutes * 60_000);
      await say(interaction, ok(lang, t(lang, 'Reminder set', 'انحدد التذكير'), `<t:${Math.floor(new Date(dueAt).getTime() / 1000)}:R> · ${text}`));
      return;
    }
    case 'invites': {
      const invites = await guild.invites.fetch().catch(() => null);
      if (!invites) return void (await deny(interaction, lang, 'I need Manage Server to read invites.', 'أحتاج صلاحية إدارة السيرفر عشان أقرأ الدعوات.'));
      const byUser = new Map<string, number>();
      for (const invite of invites.values()) {
        if (!invite.inviter) continue;
        byUser.set(invite.inviter.id, (byUser.get(invite.inviter.id) ?? 0) + (invite.uses ?? 0));
      }
      const sub = interaction.options.getSubcommand();
      if (sub === 'me') {
        const target = interaction.options.getUser('user') ?? interaction.user;
        await say(interaction, ok(lang, t(lang, 'Invites', 'الدعوات'), `<@${target.id}> · **${byUser.get(target.id) ?? 0}** ${t(lang, 'uses', 'استخدام')}`));
        return;
      }
      const top = [...byUser.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
      await say(
        interaction,
        ok(lang, t(lang, 'Top inviters', 'أكثر اللي دعوا'), top.map(([id, uses], i) => `**${i + 1}.** <@${id}> · ${uses}`).join('\n') || '—'),
      );
      return;
    }
    case 'members': {
      const role = interaction.options.getRole('role');
      if (!role) {
        const humans = guild.members.cache.filter((m) => !m.user.bot).size;
        const bots = guild.members.cache.filter((m) => m.user.bot).size;
        await say(interaction, ok(lang, t(lang, 'Members', 'الأعضاء'), `${t(lang, 'People', 'أشخاص')}: **${humans}** · ${t(lang, 'Bots', 'بوتات')}: **${bots}**`));
        return;
      }
      const holders = guild.roles.cache.get(role.id)?.members.map((m) => `<@${m.id}>`) ?? [];
      await say(interaction, ok(lang, `${role.name}`, `${holders.length}\n${holders.slice(0, 40).join(' ')}`));
      return;
    }
    default:
      await deny(interaction, lang, 'That command is not wired yet.', 'هذا الأمر مو موصول بعد.');
  }
}

/* exported for the dashboard's command page so a count can never drift */
export const SURFACE_COUNT = SURFACE_COMMANDS.size;
void hex;
void ({} as GuildMember);
