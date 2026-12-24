import {
  MessageFlags,
  type Channel,
  type ChatInputCommandInteraction,
  type GuildBasedChannel,
  type Message,
  type Role,
  type User,
} from 'discord.js';
import type { CommandContext } from '../core/commands';
import { buildCommands, handleCommand } from '../core/commands';
import type { Lang } from '../i18n';
import { normalizeLang } from '../i18n';
import { handleSystemCommand, SYSTEM_COMMANDS } from './commands';
import type { SystemsContext } from './context';
import type { MusicService } from './music';
import { scoped } from '../logger';

/* Text commands. Every slash command answers here too, with the same options,
   the same permission checks and the same handlers. The message is wrapped in a
   small object that behaves like the interaction the handlers already expect, so
   a command is written once and works on both surfaces. */

const log = scoped('prefix');

const EPHEMERAL = MessageFlags.Ephemeral;

interface OptSpec {
  name: string;
  type: number;
  required?: boolean;
  choices?: Array<{ name: string; value: string | number }>;
  options?: OptSpec[];
}

interface CmdSpec {
  name: string;
  options: OptSpec[];
}

const INDEXES = new Map<Lang, Map<string, CmdSpec>>();

function commandIndex(lang: Lang): Map<string, CmdSpec> {
  const cached = INDEXES.get(lang);
  if (cached) return cached;
  const index = new Map<string, CmdSpec>();
  for (const command of buildCommands(lang) as unknown as CmdSpec[]) {
    index.set(command.name.toLowerCase(), { name: command.name, options: command.options ?? [] });
  }
  INDEXES.set(lang, index);
  return index;
}

/** Rebuild the index when the command surface changes, so a new command answers
 *  as text the same day it is registered. */
export function invalidatePrefixIndex(): void {
  INDEXES.clear();
}

const TOKEN = /"[^"]*"|'[^']*'|\S+/g;

function tokenize(input: string): string[] {
  return (input.match(TOKEN) ?? []).map((token) => token.replace(/^["']|["']$/g, ''));
}

const idOf = (token: string): string => token.replace(/[<@#!&>]/g, '');

const isSnowflake = (value: string): boolean => /^\d{15,25}$/.test(value);

async function resolveUser(message: Message, token: string): Promise<User | null> {
  const id = idOf(token);
  if (isSnowflake(id)) {
    const mentioned = message.mentions.users.get(id);
    if (mentioned) return mentioned;
    return message.client.users.fetch(id).catch(() => null);
  }
  const name = token.replace(/^@/, '').toLowerCase();
  if (!message.guild) return null;
  const members = await message.guild.members.fetch({ query: name, limit: 5 }).catch(() => null);
  const hit =
    members?.find((m) => m.user.username.toLowerCase() === name || m.displayName.toLowerCase() === name) ??
    members?.first() ??
    null;
  return hit?.user ?? null;
}

async function resolveMember(message: Message, token: string) {
  const user = await resolveUser(message, token);
  if (!user || !message.guild) return null;
  return message.guild.members.fetch(user.id).catch(() => null);
}

function resolveRole(message: Message, token: string): Role | null {
  const id = idOf(token);
  if (!message.guild) return null;
  if (isSnowflake(id)) return message.guild.roles.cache.get(id) ?? null;
  const name = token.replace(/^@/, '').toLowerCase();
  return message.guild.roles.cache.find((role) => role.name.toLowerCase() === name) ?? null;
}

function resolveChannel(message: Message, token: string): GuildBasedChannel | Channel | null {
  const id = idOf(token);
  if (!message.guild) return null;
  if (isSnowflake(id)) return message.guild.channels.cache.get(id) ?? null;
  const name = token.replace(/^#/, '').toLowerCase();
  return message.guild.channels.cache.find((channel) => channel.name.toLowerCase() === name) ?? null;
}

const truthy = (value: string): boolean => /^(true|yes|on|1|y)$/i.test(value);
const falsy = (value: string): boolean => /^(false|no|off|0|n)$/i.test(value);

class ArgReader {
  constructor(
    private readonly values: Map<string, unknown>,
    private readonly sub: string | null,
    private readonly group: string | null,
  ) {}

  getSubcommand(required = true): string {
    if (!this.sub && required) throw new Error('missing subcommand');
    return this.sub ?? '';
  }

  getSubcommandGroup(required = false): string | null {
    if (!this.group && required) throw new Error('missing subcommand group');
    return this.group;
  }

  private raw(name: string, required: boolean): unknown {
    const value = this.values.get(name);
    if (value === undefined || value === null) {
      if (required) throw new Error(`missing option "${name}"`);
      return null;
    }
    return value;
  }

  getString(name: string, required = false): string | null {
    const value = this.raw(name, required);
    return value === null ? null : String(value);
  }

  getInteger(name: string, required = false): number | null {
    const value = this.raw(name, required);
    if (value === null) return null;
    const number = Math.trunc(Number(value));
    if (Number.isNaN(number)) throw new Error(`option "${name}" is not a number`);
    return number;
  }

  getNumber(name: string, required = false): number | null {
    const value = this.raw(name, required);
    if (value === null) return null;
    const number = Number(value);
    if (Number.isNaN(number)) throw new Error(`option "${name}" is not a number`);
    return number;
  }

  getBoolean(name: string, required = false): boolean | null {
    const value = this.raw(name, required);
    if (value === null) return null;
    return Boolean(value);
  }

  getUser(name: string, required = false): User | null {
    return this.raw(name, required) as User | null;
  }

  getMember(name: string, required = false): unknown {
    return this.raw(name, required);
  }

  getChannel(name: string, required = false): GuildBasedChannel | Channel | null {
    return this.raw(name, required) as GuildBasedChannel | null;
  }

  getRole(name: string, required = false): Role | null {
    return this.raw(name, required) as Role | null;
  }

  getMentionable(name: string, required = false): User | Role | null {
    return this.raw(name, required) as User | Role | null;
  }

  getAttachment(name: string, required = false): unknown {
    return this.raw(name, required);
  }

  getFocused(): never {
    throw new Error('no autocomplete on a text command');
  }
}

type Payload = Record<string, unknown>;

const wantsEphemeral = (payload?: Payload): boolean =>
  Boolean(payload && typeof payload.flags === 'number' && (payload.flags & EPHEMERAL) === EPHEMERAL);

function bodyOf(payload: Payload): Payload {
  /* keep every flag except Ephemeral: a Components V2 reply is only valid with
     its own flag still set */
  const { flags, ephemeral: _ephemeral, ...rest } = payload;
  const kept = typeof flags === 'number' ? flags & ~EPHEMERAL : 0;
  return kept ? { ...rest, flags: kept } : rest;
}

/** The message dressed as the interaction a command handler expects. */
class TextInteraction {
  readonly client;
  readonly guild;
  readonly guildId;
  readonly channel;
  readonly channelId;
  readonly member;
  readonly memberPermissions;
  readonly user;
  readonly commandName;
  readonly options: ArgReader;
  readonly message: Message;
  replied = false;
  deferred = false;

  constructor(message: Message, commandName: string, options: ArgReader) {
    this.message = message;
    this.client = message.client;
    this.guild = message.guild;
    this.guildId = message.guildId;
    this.channel = message.channel;
    this.channelId = message.channelId;
    this.member = message.member;
    this.memberPermissions = message.member?.permissions ?? null;
    this.user = message.author;
    this.commandName = commandName;
    this.options = options;
  }

  isChatInputCommand(): boolean {
    return true;
  }

  isRepliable(): boolean {
    return true;
  }

  inGuild(): boolean {
    return true;
  }

  private async deliver(payload: Payload): Promise<Message | null> {
    const body = bodyOf(payload);
    const carriesFile = Boolean(body.files || body.attachments);
    if (wantsEphemeral(payload) && carriesFile) {
      /* a text command has no private reply: a file that was meant to be private
         goes to the member's DMs; when those are closed the room only gets the notice */
      const dm = await this.user.send(body as never).catch(() => null);
      if (dm) return dm;
      return this.message
        .reply({ content: 'هذا الأمر يرد عليك في الخاص — افتح الخاص ثم جرّبه مرة ثانية.', allowedMentions: { parse: [] } })
        .catch(() => null);
    }
    return this.message
      .reply({ ...(body as Record<string, unknown>), allowedMentions: payload.allowedMentions ?? { repliedUser: true } } as never)
      .catch(() => null);
  }

  async reply(payload: Payload): Promise<Message | null> {
    if (this.replied || this.deferred) return this.followUp(payload);
    this.replied = true;
    return this.deliver(payload);
  }

  async deferReply(payload?: Payload): Promise<void> {
    this.deferred = true;
    this.replied = true;
  }

  async editReply(payload: Payload): Promise<Message | null> {
    return this.deliver(payload);
  }

  async followUp(payload: Payload): Promise<Message | null> {
    return this.deliver(payload);
  }

  async showModal(): Promise<void> {
    await this.deliver({ content: 'هذا الأمر يحتاج نموذجاً — استخدم نسخة السلاش.' });
  }

  async update(): Promise<void> {
    /* nothing to update: a text command has no component to redraw */
  }

  async deferUpdate(): Promise<void> {
    /* see update */
  }
}

interface Parsed {
  group: string | null;
  sub: string | null;
  specs: OptSpec[];
}

function pickSubcommand(spec: CmdSpec, tokens: string[]): Parsed {
  const groups = spec.options.filter((option) => option.type === 2);
  const subs = spec.options.filter((option) => option.type === 1);
  if (groups.length) {
    const group = groups.find((entry) => entry.name.toLowerCase() === (tokens[0] ?? '').toLowerCase());
    if (group) {
      tokens.shift();
      const inner = (group.options ?? []).filter((option) => option.type === 1);
      const sub = inner.find((entry) => entry.name.toLowerCase() === (tokens[0] ?? '').toLowerCase());
      if (sub) tokens.shift();
      return { group: group.name, sub: sub?.name ?? null, specs: sub?.options ?? [] };
    }
  }
  if (subs.length) {
    const sub = subs.find((entry) => entry.name.toLowerCase() === (tokens[0] ?? '').toLowerCase());
    if (sub) {
      tokens.shift();
      return { group: null, sub: sub.name, specs: sub.options ?? [] };
    }
    return { group: null, sub: null, specs: [] };
  }
  return { group: null, sub: null, specs: spec.options };
}

async function readValues(message: Message, specs: OptSpec[], tokens: string[]): Promise<Map<string, unknown>> {
  const values = new Map<string, unknown>();
  let cursor = 0;

  const nextToken = (): string | null => (cursor < tokens.length ? tokens[cursor++] : null);

  const coerce = async (spec: OptSpec, token: string): Promise<unknown> => {
    switch (spec.type) {
      case 3: {
        if (spec.choices?.length) {
          const hit = spec.choices.find(
            (choice) =>
              String(choice.value).toLowerCase() === token.toLowerCase() || choice.name.toLowerCase() === token.toLowerCase(),
          );
          if (hit) return String(hit.value);
        }
        return token;
      }
      case 4:
      case 10:
        return token;
      case 5:
        if (truthy(token)) return true;
        if (falsy(token)) return false;
        throw new Error(`"${token}" is not yes or no`);
      case 6:
        return resolveUser(message, token);
      case 7:
        return resolveChannel(message, token);
      case 8:
        return resolveRole(message, token);
      case 9:
        return (await resolveUser(message, token)) ?? resolveRole(message, token);
      case 11:
        return message.attachments.first() ?? null;
      default:
        return token;
    }
  };

  /* --name value first, so an option can be given out of order */
  const rest: string[] = [];
  while (cursor < tokens.length) {
    const token = tokens[cursor];
    const flag = token.startsWith('--') ? specs.find((spec) => spec.name === token.slice(2)) : undefined;
    if (flag && cursor + 1 < tokens.length) {
      values.set(flag.name, await coerce(flag, tokens[cursor + 1]));
      cursor += 2;
      continue;
    }
    rest.push(token);
    cursor += 1;
  }

  let position = 0;
  for (const spec of specs) {
    if (values.has(spec.name)) continue;
    if (position >= rest.length) break;
    values.set(spec.name, await coerce(spec, rest[position++]));
  }
  for (const spec of specs) {
    const value = values.get(spec.name);
    if (spec.required && (value === undefined || value === null)) {
      throw new Error(`missing "${spec.name}"`);
    }
  }
  return values;
}

export interface PrefixRuntime {
  systems: SystemsContext;
  core: CommandContext;
  music?: MusicService;
}

/** Handles one message. Returns true when the message was a command. */
export async function handlePrefixCommand(message: Message, runtime: PrefixRuntime): Promise<boolean> {
  if (!message.inGuild() || message.author.bot) return false;
  const guild = message.guild;
  if (!guild) return false;
  const cfg = runtime.systems.systems.getGuild(guild.id);
  const prefix = cfg.prefix.value;
  if (!prefix || !message.content.startsWith(prefix)) return false;
  const raw = message.content.slice(prefix.length).trim();
  if (!raw) return false;
  const tokens = tokenize(raw);
  const name = (tokens.shift() ?? '').toLowerCase();
  if (!name) return false;
  const lang: Lang = normalizeLang(runtime.core.store.getGuild(guild.id)?.locale ?? 'en');
  const index = commandIndex(lang);
  const spec = index.get(name);
  if (!spec) {
    /* a word after the prefix that is not a command: say so once instead of
       staying silent, and keep the list of commands one step away */
    const suggestion = [...index.keys()].filter((key) => key.startsWith(name)).slice(0, 3);
    await message
      .reply({
        content: suggestion.length
          ? `الأمر \`${prefix}${name}\` غير موجود. هل تقصد: ${suggestion.map((key) => `\`${prefix}${key}\``).join(' ')}؟`
          : `الأمر \`${prefix}${name}\` غير موجود — \`${prefix}help\` يعرض القائمة.`,
        allowedMentions: { parse: [] },
      })
      .catch(() => undefined);
    return true;
  }

  try {
    const parsed = pickSubcommand(spec, tokens);
    const values = await readValues(message, parsed.specs, tokens);
    const options = new ArgReader(values, parsed.sub, parsed.group);
    const shim = new TextInteraction(message, spec.name, options);
    const asInteraction = shim as unknown as ChatInputCommandInteraction;
    if (SYSTEM_COMMANDS.has(spec.name)) {
      await handleSystemCommand(asInteraction, runtime.systems, runtime.music as MusicService);
    } else {
      await handleCommand(asInteraction, runtime.core);
    }
    return true;
  } catch (err) {
    const text = (err as Error).message;
    log.warn('prefix command failed', { guild: guild.id, command: name, error: text });
    await message
      .reply({ content: `\`${prefix}${name}\` · ${text}`, allowedMentions: { parse: [] } })
      .catch(() => undefined);
    return true;
  }
}
