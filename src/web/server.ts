import fs from 'node:fs';
import path from 'node:path';
import { MODELS, testKey } from '../systems/ai';
import { seal, open, hint } from '../systems/secret';
import { identify, listGuilds, runBroadcast } from '../systems/broadcast';
import { securityHeaders, sameOriginGuard, rateLimit, pkcePair } from './security';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { PermissionFlagsBits, type Client } from 'discord.js';
import session from 'express-session';

import config from '../config';
import { normalizeLang, textDir, translator, type Lang } from '../i18n';
import enKeys from '../i18n/en.json';
import { icon } from './icons';
import { componentEmbed } from './og';
import { DEMO_CHANNELS, DEMO_ROLES } from './demo';
import { inviteUrl } from '../core/invite';
import { renderBanner, fallbackBanner, safeHost } from './banner';
import { FileStore } from './session-store';
import * as auth from './auth';
import { applyPreset, PRESETS, PRESET_KEYS, type PresetKey } from '../systems/presets';
import { MODULE_KEYS, MODULE_META, moduleList, moduleMeta, postureKey, protectionScore, scoreGaps } from '../core/insights';
import { GUILD_TABS, MODULE_TABS } from './config-schema';
import { SCENARIOS, runScenario } from '../core/protection/scenarios';
import { groupedCommands, totalCommands } from '../systems/registry';
import { buildCommands } from '../core/commands/index';
import { panelEmbed } from '../systems/cards';
import { st } from '../systems/lang';
import { WELCOME_VARS, renderWelcome, welcomeDir } from '../systems/welcome';
import { caseEmbed } from '../core/ui/embeds';
import { deployNativeRules, rulesFor } from '../core/protection/native-automod';
import { scoped } from '../logger';
import type { GuildConfig, GuildStats, ModuleKey, SessionUser } from '../types';
import type { Store } from '../db/store';
import type { SystemsStore } from '../db/systems';
import type { ModuleView } from '../core/insights';
import type { BotHandle } from '../core/client';

const log = scoped('web');

const initials = (name = ''): string =>
  name
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

const caseTitleFor = (
  t: (key: string, vars?: Array<string | number | null | undefined>) => string,
  record: { title: string; titleKey?: string; titleVars?: Array<string | number> },
): string => {
  if (record.titleKey) return t(record.titleKey, record.titleVars);
  const key = `bot.case.en.${slugOf(record.title)}`;
  const out = t(key);
  return out === key ? record.title : out;
};

const slugOf = (value: string): string =>
  String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

function agoIn(lang: 'en' | 'ar', iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60000);
  const t = translator(lang);
  if (mins < 1) return t('time.just-now');
  if (mins < 60) return t('time.minutes', [mins]);
  const hours = Math.round(mins / 60);
  if (hours < 24) return t('time.hours', [hours]);
  return t('time.days', [Math.round(hours / 24)]);
}

const ago = (iso: string): string => agoIn('en', iso);

const clock = (iso: string): string => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** The address this request actually came in on, behind the proxy or not. */
function requestBase(req: Request): string {
  const proto = ((req.get('x-forwarded-proto') ?? '').split(',')[0] || req.protocol || 'http').trim();
  const raw = ((req.get('x-forwarded-host') ?? '').split(',')[0] || req.get('host') || '').trim();
  const host = raw.toLowerCase();
  const clean = /^[a-z0-9.\-:[\]]{1,80}$/.test(host) ? host : new URL(config.baseUrl).host;
  // drop the default port so the address reads the way people type it
  const trimmed = clean.replace(proto === 'https' ? /:443$/ : /:80$/, '');
  return `${proto}://${trimmed}`;
}

interface GuildRequest extends Request {
  guildCfg?: GuildConfig;
}

interface GuildView {
  cfg: GuildConfig;
  stats: GuildStats;
  modules: ModuleView[];
}

export interface ServerDeps {
  store: Store;
  systems: SystemsStore;
  bot: BotHandle | null;
  demoUser: SessionUser | null;
}

export function createServer(deps: ServerDeps): express.Express {
  const { store, systems, bot, demoUser } = deps;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));

  app.use(
    '/static',
    express.static(path.join(__dirname, 'public'), {
      maxAge: '7d',
      etag: true,
      setHeaders: (res, filePath) => {
        // A URL carrying ?v=<build> may be cached for a week; a bare one must
        // revalidate every time. Without this a phone keeps an old bundle for
        // days and a shipped fix never reaches it.
        const versioned = (res.req?.url ?? '').includes('v=');
        if (!versioned && /\.(js|css)$/.test(filePath)) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }),
  );
  // dashboard pages themselves are never cached: a stale HTML shell is the
  // other half of the same problem
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/static')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });
  // link-preview banner, drawn for whichever host asked for it; no session needed
  app.get('/og/banner.png', (req, res) => {
    const host = safeHost(((req.get('x-forwarded-host') ?? '').split(',')[0] || req.get('host') || '').trim());
    try {
      const png = renderBanner(host);
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.send(png);
    } catch (error) {
      console.error('banner render failed, serving the plain one', error);
      res.setHeader('Content-Type', 'image/png');
      return res.send(fallbackBanner());
    }
  });

  // background uploads arrive as data URLs, so this route gets its own larger parser
  app.use('/api/guilds/:guildId/welcome/background', express.json({ limit: '12mb' }));
  // bot avatar and banner uploads arrive the same way
  app.use('/api/guilds/:guildId/bot', express.json({ limit: '25mb' }));
  app.use(express.json({ limit: '128kb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use(
    session({
      name: 'onyx.sid',
      secret: config.sessionSecret,
      resave: false,
      saveUninitialized: false,
      store: new FileStore(path.join(config.dataDir, 'sessions.json')),
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000,
        secure: config.baseUrl.startsWith('https'),
      },
    }),
  );

  app.use(securityHeaders(config.baseUrl.startsWith('https')));
  app.use(sameOriginGuard(config.baseUrl));
  app.use('/auth', rateLimit({ windowMs: 60_000, max: 20, key: (req) => `auth:${req.ip ?? 'anon'}` }));
  app.use('/api', rateLimit({ windowMs: 60_000, max: 120 }));

  // changes on every restart, so a deploy busts the browser's 7-day css cache
  app.locals.assetVersion = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  app.locals.icon = icon;
  app.locals.brand = config.brand;
  app.locals.ago = ago;
  app.locals.clock = clock;
  app.locals.initials = initials;
  app.locals.demo = config.demo;

  app.use((req, res, next) => {
    if (config.demo && demoUser && !req.session.user) req.session.user = demoUser;
    const lang = normalizeLang(req.session.lang ?? config.defaultLang);
    res.locals.lang = lang;
    res.locals.dir = textDir(lang);
    const t = translator(lang);
    res.locals.t = t;
    const strings: Record<string, string> = {};
    for (const key of Object.keys(enKeys)) {
      if (key.startsWith('client.') || key.startsWith('api.') || key.startsWith('status.')) strings[key] = t(key);
    }
    res.locals.ago = (iso: string) => agoIn(lang, iso);
    res.locals.clientStrings = strings;
    res.locals.moduleMeta = moduleMeta(lang);
    res.locals.caseTitle = (record: { title: string; titleKey?: string; titleVars?: Array<string | number> }) =>
      caseTitleFor(t, record);
    res.locals.caseValue = (group: string, value: string): string => {
      const slug = slugOf(value);
      for (const key of [`${group}.${slug}`, `${group}.${slug}.label`]) {
        const out = t(key);
        if (out !== key) return out;
      }
      return value;
    };
    res.locals.user = req.session.user ?? null;
    // link previews: Discord and friends read these without a session, and every
    // address in them is built from the host this request arrived on
    const base = requestBase(req);
    res.locals.og = {
      site: t('og.site'),
      title: t('og.title'),
      description: t('og.description'),
      image: `${base}/og/banner.png`,
      imageWidth: 1200,
      imageHeight: 630,
      url: `${base}${req.path}`,
      locale: lang === 'ar' ? 'ar_SA' : 'en_US',
      alternate: lang === 'ar' ? 'en_US' : 'ar_SA',
    };
    // Discord renders this instead of the plain unfurl; og tags above are the fallback
    res.locals.ogComponent = componentEmbed(lang, base, inviteUrl());
    res.locals.path = req.path;
    res.locals.title = 'Onyx Core';
    next();
  });

  /* ------------------------------------------------------------------ auth */

  app.get('/', (req, res) => {
    if (req.session.user) return res.redirect('/app');
    res.render('login', {
      error: typeof req.query.error === 'string' ? req.query.error : null,
      configured: Boolean(config.clientId && config.clientSecret),
    });
  });

  app.get('/auth/login', (req, res) => {
    if (!config.clientId || !config.clientSecret) {
      return res.redirect('/?error=Discord+OAuth+is+not+configured.+Set+DISCORD_CLIENT_ID+and+DISCORD_CLIENT_SECRET.');
    }
    const state = auth.newState();
    const { verifier, challenge } = pkcePair();
    req.session.oauthState = state;
    req.session.oauthVerifier = verifier;
    res.redirect(auth.loginUrl(state, challenge));
  });

  // Discord sends the install result here. The bot was added (or not) on Discord's
  // side; there is no user token to exchange, so just come back to the picker.
  app.get('/auth/install-callback', (req, res) => {
    delete req.session.oauthState;
    if (!req.session.user) return res.redirect('/');
    // Discord returns a code only when the install went through; a cancel comes back
    // with an error (or nothing), so do not claim success in that case.
    const installed = !req.query.error && typeof req.query.code === 'string';
    res.redirect(installed ? '/app?installed=1' : '/app');
  });

  app.get('/auth/callback', async (req, res) => {
    try {
      const { code, state } = req.query;
      if (typeof code !== 'string' || state !== req.session.oauthState) {
        throw new Error('State mismatch. Start the sign-in again.');
      }
      const token = await auth.exchangeCode(code, req.session.oauthVerifier);
      const me = await auth.fetchMe(token.access_token);
      const guilds = await auth.fetchGuilds(token.access_token);
      const avatar = auth.avatarUrl(me.id, me.avatar);
      const { user, firstLogin } = store.upsertUser({
        id: me.id,
        username: me.global_name ?? me.username,
        handle: me.username,
        avatar,
      });
      const sessionUser = {
        id: me.id,
        username: user.username,
        handle: user.handle,
        avatar: user.avatar,
        isAdmin: config.ownerIds.includes(me.id),
        guilds,
      };
      // rotate the session id on login so a pre-auth cookie cannot be reused
      req.session.regenerate((regenerateError) => {
        if (regenerateError) {
          log.warn('session rotation failed', { error: regenerateError.message });
          res.redirect('/?error=Sign-in+failed.+Try+again.');
          return;
        }
        req.session.user = sessionUser;
        req.session.firstLogin = firstLogin;
        req.session.save(() => res.redirect('/app'));
      });
    } catch (err) {
      log.warn('oauth callback failed', { error: (err as Error).message });
      res.redirect(`/?error=${encodeURIComponent((err as Error).message)}`);
    }
  });

  app.post('/auth/logout', (req, res) => {
    req.session.destroy(() => res.redirect('/'));
  });

  /* ------------------------------------------------------------- middleware */

  const tt = (res: Response, key: string, vars?: Array<string | number | null | undefined>): string =>
    (res.locals.t as (k: string, v?: Array<string | number | null | undefined>) => string)(key, vars);

  const requireAuth = (req: Request, res: Response, next: NextFunction): void => {
    if (!req.session.user) {
      res.redirect('/');
      return;
    }
    next();
  };

  const loadGuild = (req: GuildRequest, res: Response, next: NextFunction): void => {
    const cfg = store.getGuild(req.params.guildId as string);
    const user = req.session.user;
    if (!cfg) {
      res.status(404).render('error', {
        title: 'Server not found',
        message: 'Onyx Core is not in that server yet. Invite the bot, then reload.',
        back: '/app',
      });
      return;
    }
    if (!auth.canManage(user, cfg.id, cfg)) {
      res.status(403).render('error', {
        title: 'No access',
        message: 'You need Manage Server on this server to open its dashboard.',
        back: '/app',
      });
      return;
    }
    req.guildCfg = cfg;
    res.locals.guild = cfg;
    // the guild's language is the default; an explicit choice in the toggle wins
    const lang = normalizeLang(req.session.lang ?? cfg.locale);
    res.locals.lang = lang;
    res.locals.dir = textDir(lang);
    res.locals.t = translator(lang);
    res.locals.ago = (iso: string) => agoIn(lang, iso);
    res.locals.moduleMeta = moduleMeta(lang);
    res.locals.caseTitle = (record: { title: string; titleKey?: string; titleVars?: Array<string | number> }) =>
      caseTitleFor(translator(lang), record);
    next();
  };

  const requireAdmin = (req: Request, res: Response, next: NextFunction): void => {
    if (!req.session.user?.isAdmin) {
      res.status(403).render('error', {
        title: 'Admins only',
        message: 'This panel is limited to the Onyx Core operators.',
        back: '/app',
      });
      return;
    }
    next();
  };

  const previewMember = (guild: unknown, name: string): unknown => ({
    id: '0',
    displayName: name,
    joinedTimestamp: Date.now(),
    user: { id: '0', username: name, tag: `${name}#0000`, createdTimestamp: Date.now() - 86400000 * 200 },
    guild: { name: (guild as { name?: string })?.name ?? 'Onyx Core', memberCount: (guild as { memberCount?: number })?.memberCount ?? 1 },
    displayAvatarURL: () => `${config.baseUrl}/static/img/mark-512.png`,
  });

  const modulesArmed = (guild: GuildConfig): number => MODULE_KEYS.filter((key) => guild.modules[key]?.enabled).length;

  const guildView = (guildId: string, lang?: Lang): GuildView => {
    const cfg = store.getGuild(guildId) as GuildConfig;
    const stats = store.stats(guildId, 24 * 60 * 60 * 1000);
    stats.score = protectionScore(cfg, stats);
    stats.posture = postureKey(stats.score);
    // labels follow the reader's language, not the server's stored locale
    return { cfg, stats, modules: moduleList(cfg, lang ?? cfg.locale) };
  };

  // language switch: /language/ar?next=/app/123&guild=123
  app.get('/language/:lang', (req, res) => {
    const lang = normalizeLang(req.params.lang);
    req.session.lang = lang;
    const guildId = typeof req.query.guild === 'string' ? req.query.guild : '';
    if (guildId && store.getGuild(guildId)) store.upsertGuild(guildId, { locale: lang } as never);
    const next = typeof req.query.next === 'string' && req.query.next.startsWith('/') ? req.query.next : '/app';
    res.redirect(next);
  });

  /* -------------------------------------------------------------- dashboard */

  app.get('/app', requireAuth, (req, res) => {
    const user = req.session.user as SessionUser;
    // one install link per row, all sharing a state that survives the Discord round trip
    const state = auth.newState();
    req.session.oauthState = state;

    const rows = user.guilds.map((guild) => {
      const cfg = store.getGuild(guild.id);
      const live = Boolean(bot?.client.guilds.cache.has(guild.id));
      let perms = 0n;
      try {
        perms = BigInt(guild.permissions);
      } catch {
        perms = 0n;
      }
      const isOwner = Boolean(guild.owner);
      const isAdministrator = (perms & 0x8n) === 0x8n;
      const canManageServer = (perms & 0x20n) === 0x20n;
      // Discord only lets a user add a bot where they own the server, are an
      // administrator, or hold Manage Server. Anything else would dead-end.
      // Discord decides: being an app operator does not grant Manage Server on his servers.
      const canAdd = isOwner || isAdministrator || canManageServer;
      const accessKey = isOwner
        ? 'owner'
        : isAdministrator
          ? 'administrator'
          : canManageServer
            ? 'manage-server'
            : 'member';
      return {
        id: guild.id,
        name: guild.name,
        icon: guild.icon ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=64` : null,
        deployed: live || Boolean(cfg),
        live,
        members: cfg?.memberCount ?? (live ? bot?.client.guilds.cache.get(guild.id)?.memberCount ?? 0 : 0),
        score: cfg ? protectionScore(cfg, store.stats(guild.id)) : null,
        installUrl: inviteUrl(guild.id, state),
        owner: isOwner,
        access: accessKey,
        canAdd,
        canManage: canAdd,
      };
    });

    const addable = rows
      .filter((row) => row.canAdd)
      .sort(
        (a, b) =>
          Number(b.deployed) - Number(a.deployed) ||
          Number(b.owner) - Number(a.owner) ||
          a.name.localeCompare(b.name),
      );
    const blocked = rows.filter((row) => !row.canAdd).sort((a, b) => a.name.localeCompare(b.name));

    // single-server install: /app goes straight to the one server, no picker
    const primary =
      config.primaryGuildId ||
      addable.find((row) => row.deployed)?.id ||
      bot?.client.guilds.cache
        .filter((guild) => user.guilds.some((entry) => entry.id === guild.id))
        .sort((a, b) => b.memberCount - a.memberCount)
        .first()?.id ||
      addable[0]?.id;
    if (primary && addable.some((row) => row.id === primary && row.deployed)) {
      return res.redirect(`/app/${primary}`);
    }
    if (addable.length === 1 && addable[0]?.deployed && !blocked.length) {
      return res.redirect(`/app/${addable[0]?.id ?? ''}`);
    }
    res.render('picker', {
      title: 'Choose a server',
      guilds: addable,
      blocked,
      inviteUrl: inviteUrl(),
      installed: req.query.installed === '1',
    });
  });

  app.get('/app/:guildId/welcome', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const guild = bot?.client.guilds.cache.get(cfg.id);
    const channels = guild
      ? guild.channels.cache
          .filter((channel) => channel.isTextBased() && !channel.isDMBased())
          .map((channel) => ({ id: channel.id, name: channel.name }))
          .sort((a, b) => a.name.localeCompare(b.name))
      : [];
    res.render('welcome', {
      title: 'Set up Onyx Core',
      active: 'setup',
      stats,
      cfg,
      channels,
      botOnline: Boolean(guild),
      inviteUrl: inviteUrl(cfg.id),
    });
  });

  app.get('/app/:guildId/command', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats, modules } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const { rows: cases, total } = store.listCases({ guildId: cfg.id, limit: 10 });
    const liveGuild = bot?.client.guilds.cache.get(cfg.id);
    const info = liveGuild
      ? {
          members: liveGuild.memberCount,
          text: liveGuild.channels.cache.filter((channel) => channel.isTextBased() && !channel.isDMBased()).size,
          voice: liveGuild.channels.cache.filter((channel) => channel.type === 2 || channel.type === 13).size,
          roles: Math.max(0, liveGuild.roles.cache.size - 1),
        }
      : { members: 0, text: 0, voice: 0, roles: 0 };
    res.render('command', {
      title: cfg.name,
      cfg,
      stats,
      modules,
      cases,
      total,
      info,
      botOnline: Boolean(bot?.client.isReady()),
    });
  });

  app.get('/app/:guildId', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats, modules } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const events = store.listEvents({ guildId: cfg.id, limit: 12 });
    const { rows: cases, total } = store.listCases({ guildId: cfg.id, limit: 7 });
    const attack = modules
      .map((module) => ({ name: module.label, count: stats.byModule[module.key] ?? 0 }))
      .sort((a, b) => b.count - a.count);
    const liveGuild = bot?.client.guilds.cache.get(cfg.id);
    const counts = liveGuild
      ? {
          members: liveGuild.memberCount,
          categories: liveGuild.channels.cache.filter((channel) => channel.type === 4).size,
          text: liveGuild.channels.cache.filter((channel) => channel.isTextBased() && !channel.isDMBased()).size,
          voice: liveGuild.channels.cache.filter((channel) => channel.type === 2 || channel.type === 13).size,
          roles: Math.max(0, liveGuild.roles.cache.size - 1),
        }
      : {
          members: 4820,
          categories: DEMO_CHANNELS.filter((channel) => channel.type === 4).length,
          text: DEMO_CHANNELS.filter((channel) => channel.type === 0).length,
          voice: DEMO_CHANNELS.filter((channel) => channel.type === 2).length,
          roles: DEMO_ROLES.length,
        };
    res.render('command', {
      title: cfg.name,
      cfg,
      stats,
      modules,
      cases,
      total,
      info: counts,
      gaps: scoreGaps(cfg, stats, normalizeLang(req.session.lang ?? config.defaultLang)),
      botOnline: Boolean(bot?.client.isReady()),
    });
  });

  app.get('/app/:guildId/cards', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const lang = normalizeLang(req.session.lang ?? config.defaultLang);
    const { cfg, stats } = guildView(req.params.guildId as string, lang);
    const latest = store.listCases({ guildId: cfg.id, limit: 1 }).rows[0];
    const t = res.locals.t as (key: string, vars?: Array<string | number>) => string;
    const embeds = {
      panel: panelEmbed({
        lang,
        title: cfg.name,
        description: t('cards.panel-body'),
        fields: [
          { name: t('cards.field-status'), value: t('cards.value-status'), inline: true },
          { name: t('cards.field-cases'), value: String(stats.open), inline: true },
          { name: t('cards.field-modules'), value: String(modulesArmed(cfg)), inline: true },
        ],
        footer: `${cfg.name} · ${t('cards.panel-foot')}`,
      }).toJSON(),
      incident: latest
        ? caseEmbed(latest, { guildName: cfg.name, lang }).toJSON()
        : panelEmbed({ lang, title: t('cards.case'), description: t('cards.no-case') }).toJSON(),
      announce: panelEmbed({
        lang,
        title: t('cards.announce-title'),
        description: t('cards.announce-body'),
        footer: cfg.name,
        color: config.brand.color,
      }).toJSON(),
      verify: panelEmbed({
        lang,
        title: st(lang, 'act.title'),
        description: st(lang, 'act.body-norole'),
        footer: `${cfg.name} · ${t('cards.verify-foot')}`,
      }).toJSON(),
      welcome: panelEmbed({
        lang,
        title: t('cards.welcome-title', [cfg.name]),
        description: t('cards.welcome-body'),
        fields: [
          { name: t('cards.field-members'), value: String(cfg.memberCount), inline: true },
          { name: t('cards.field-owner'), value: cfg.ownerId ? `<@${cfg.ownerId}>` : '—', inline: true },
        ],
      }).toJSON(),
    };
    res.render('cards', { title: res.locals.t('cards.title'), active: 'cards', cfg, stats, embeds });
  });

  app.get('/app/:guildId/commands', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const lang = normalizeLang(req.session.lang ?? config.defaultLang);
    const { cfg, stats } = guildView(req.params.guildId as string, lang);
    const groups = groupedCommands(lang);
    const rows = groups.flatMap((group) => group.rows);
    res.render('commands', { title: res.locals.t('cmd.title'), active: 'commands', cfg, stats, groups, rows });
  });

  app.get('/app/:guildId/modules', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats, modules } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const presetRows = PRESET_KEYS.map((key) => ({
      key,
      label: tt(res, `presets.${key}`),
      blurb: PRESETS[key].blurb[(res.locals.lang as 'en' | 'ar') ?? 'en'],
      active: (cfg.preset ?? 'balanced') === key,
    }));
    res.render('modules', { title: 'Protection', active: 'modules', stats, modules, cfg, presets: presetRows });
  });

  app.get('/app/:guildId/m/:key', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const key = req.params.key as ModuleKey;
    const tabs = MODULE_TABS[key];
    if (!tabs) {
      res.status(404).render('error', { title: 'Not found', active: 'modules', message: 'Unknown module.', back: `/app/${req.params.guildId}` });
      return;
    }
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    res.render('module-page', {
      title: MODULE_META[key].label,
      active: key,
      stats,
      cfg,
      key,
      tabs,
      channels: channelList(cfg.id, ['text', 'voice', 'category']),
      roles: roleList(cfg.id),
      emojis: emojiList(),
      locale: normalizeLang(req.session.lang ?? config.defaultLang),
      MODULE_LABEL: MODULE_META[key].label,
    });
  });

  app.get('/app/:guildId/automod', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats, modules } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const nativeRules = rulesFor(cfg, cfg.logChannelId).map((rule) => rule.name);
    res.render('automod', { title: 'AutoMod', active: 'automod', stats, modules, cfg, nativeRules });
  });

  app.get('/app/:guildId/whitelist', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    res.render('whitelist', { title: 'Whitelist', active: 'whitelist', stats, cfg });
  });

  app.get('/app/:guildId/cases', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const query = req.query as Record<string, string | undefined>;
    const { rows, total } = store.listCases({
      guildId: cfg.id,
      module: query.module,
      severity: query.severity,
      status: query.status,
      q: query.q,
      limit: 60,
    });
    res.render('cases', { title: 'Cases', active: 'cases', stats, cfg, cases: rows, total, query });
  });

  app.get('/app/:guildId/lab', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const results = store
      .listCases({ guildId: cfg.id, limit: 12 })
      .rows.filter((record) => record.dryRun);
    res.render('lab', { title: 'Dry run lab', active: 'lab', stats, cfg, scenarios: SCENARIOS, results });
  });

  app.get('/app/:guildId/settings', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    res.render('settings', { title: 'Settings', active: 'settings', stats, cfg, tabs: GUILD_TABS, locale: normalizeLang(req.session.lang ?? config.defaultLang) });
  });

  /* ------------------------------------------------------- design previews */

  const renderDirection = (req: GuildRequest, res: Response, design: 'a' | 'b'): void => {
    const lang = normalizeLang(req.session.lang ?? config.defaultLang);
    const { cfg, stats, modules } = guildView(req.params.guildId as string, lang);
    const cases = store.listCases({ guildId: cfg.id, limit: 6 }).rows;
    const total = store.listCases({ guildId: cfg.id, limit: 1 }).total;
    res.render(`design-${design}`, { cfg, stats, modules, cases, total });
  };

  app.get('/app/:guildId/design-a', requireAuth, loadGuild, (req: GuildRequest, res) => renderDirection(req, res, 'a'));
  app.get('/app/:guildId/design-b', requireAuth, loadGuild, (req: GuildRequest, res) => renderDirection(req, res, 'b'));

  app.get('/preview/:design/economy', requireAuth, (req, res) => {
    const design = String(req.params.design);
    if (!['a', 'b', 'c'].includes(design)) {
      res.status(404).end();
      return;
    }
    const guildId = String(req.query.guild ?? store.listGuilds()[0]?.id ?? '');
    const cfg = store.getGuild(guildId) ?? store.guildDefaults(guildId, { name: 'Onyx Labs' });
    const sys = systems.getGuild(guildId);
    const economy = systems.economyTotals(guildId);
    const profiles = systems
      .listProfiles(guildId)
      .sort((a, b) => b.balance + b.bank - (a.balance + a.bank))
      .slice(0, 10);
    res.render(`preview/${design}`, {
      title: 'Economy',
      guild: cfg,
      sys,
      eco: sys.economy,
      economy,
      profiles,
      path: req.path,
    });
  });

  /* ---------------------------------------------------------------- systems */

  const sysView = (guildId: string): { sys: ReturnType<SystemsStore['getGuild']>; economy: ReturnType<SystemsStore['economyTotals']> } => ({
    sys: systems.getGuild(guildId),
    economy: systems.economyTotals(guildId),
  });

  const liveChannels = (guildId: string, kinds: Array<'text' | 'voice' | 'category'> = ['text']) => {
    const guild = bot?.client.guilds.cache.get(guildId);
    if (!guild) return [];
    return guild.channels.cache
      .filter((channel) =>
        kinds.includes('category') && channel.type === 4
          ? true
          : kinds.includes('voice') && (channel.type === 2 || channel.type === 13)
            ? true
            : kinds.includes('text') && channel.isTextBased() && !channel.isDMBased(),
      )
      .map((channel) => ({ id: channel.id, name: channel.name, type: channel.type }))
      .sort((a, b) => a.name.localeCompare(b.name));
  };

  const channelList = (guildId: string, kinds: Array<'text' | 'voice' | 'category'> = ['text']) => {
    const live = liveChannels(guildId, kinds);
    if (live.length || !config.demo) return live;
    return DEMO_CHANNELS.filter((channel) =>
      kinds.includes('category') && channel.type === 4
        ? true
        : kinds.includes('voice') && (channel.type === 2 || channel.type === 13)
          ? true
          : kinds.includes('text') && channel.type === 0,
    );
  };

  const livePing = async (client: Client | null): Promise<number | null> => {
    if (!client) return null;
    const ws = client.ws.ping;
    if (typeof ws === 'number' && ws >= 0) return ws;
    try {
      const started = Date.now();
      await client.rest.get('/gateway');
      return Date.now() - started;
    } catch {
      return null;
    }
  };

  const memberList = (guildId: string) => {
    const guild = bot?.client.guilds.cache.get(guildId);
    if (!guild) return [];
    return guild.members.cache
      .filter((member) => !member.user.bot)
      .map((member) => ({ id: member.id, name: member.displayName || member.user.username }))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 500);
  };

  const roleList = (guildId: string) => {
    const live = bot?.client.guilds.cache.get(guildId)?.roles.cache
      .filter((role) => !role.managed && role.id !== guildId)
      .sort((a, b) => b.position - a.position)
      .map((role) => ({ id: role.id, name: role.name })) ?? [];
    return live.length || !config.demo ? live : DEMO_ROLES;
  };

  const emojiList = () =>
    bot?.client.application
      ? [...bot.client.application.emojis.cache.values()].map((emoji) => ({ id: emoji.id, name: emoji.name, animated: emoji.animated }))
      : [];

  app.get('/app/:guildId/activation', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const { sys } = sysView(cfg.id);
    res.render('activation', {
      title: 'Activation',
      active: 'activation',
      stats,
      cfg,
      sys,
      channels: channelList(cfg.id),
      roles: roleList(cfg.id),
      botOnline: Boolean(bot?.client.isReady()),
      verified: systems.getGuild(cfg.id).activation.verified,
      me: {
        verified: Boolean(systems.getProfile(cfg.id, req.session.user?.id ?? '')?.verified),
      },
    });
  });

  app.get('/app/:guildId/transcripts/:file', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const guildId = req.params.guildId as string;
    const file = String(req.params.file ?? '');
    if (!/^T-\d+-\d{4}-\d{2}-\d{2}\.html$/.test(file)) {
      res.status(404).render('error', { title: 'Not found', message: 'Transcript not found.', back: `/app/${guildId}/tickets` });
      return;
    }
    const id = file.slice(0, file.indexOf('-', 2));
    const ticket = systems.getTicket(guildId, id);
    if (!ticket) {
      res.status(404).render('error', { title: 'Not found', message: 'Transcript not found.', back: `/app/${guildId}/tickets` });
      return;
    }
    const target = path.join(config.dataDir, 'transcripts', file);
    if (!fs.existsSync(target)) {
      res.status(404).render('error', { title: 'Not found', message: 'Transcript not found.', back: `/app/${guildId}/tickets` });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(fs.readFileSync(target));
  });

  app.get('/app/:guildId/backup', requireAuth, loadGuild, async (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const { backups } = await import('../systems/backup.js');
    const rows = backups.list(cfg.id).map((row) => ({
      id: row.id,
      label: row.label,
      at: new Date(row.at).toISOString(),
      roles: row.snap.roles.length,
      channels: row.snap.channels.length,
      size: Math.round(Buffer.byteLength(JSON.stringify(row.snap)) / 1024),
    }));
    const backupCfg = systems.getGuild(cfg.id).backup;
    res.render('backup', { title: 'Backup', active: 'backup', stats, guild: cfg, rows, backupCfg });
  });

  app.get('/app/:guildId/counters', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    // the counters section is read straight from the store: sysView carries the
    // other systems, and an empty view here would wipe the templates on save
    const counters = systems.getGuild(cfg.id).counters;
    res.render('counters', {
      title: 'Counters',
      active: 'counters',
      stats,
      guild: cfg,
      counters,
      channels: channelList(cfg.id, ['text', 'voice', 'category']),
    });
  });

  app.get('/app/:guildId/shortcuts', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const lang = normalizeLang(req.session.lang ?? config.defaultLang);
    const { cfg, stats } = guildView(req.params.guildId as string, lang);
    const sys = systems.getGuild(req.params.guildId as string);
    const commandList = groupedCommands(lang)
      .flatMap((group) => group.rows.map((row) => row.name))
      .filter((name, index, all) => all.indexOf(name) === index)
      .sort();
    res.render('shortcuts', {
      title: 'Shortcuts',
      active: 'shortcuts',
      guild: cfg,
      stats,
      sys,
      commandList,
      channels: channelList(cfg.id, ['text']),
    });
  });

  app.get('/app/:guildId/economy', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const { sys, economy } = sysView(cfg.id);
    const profiles = systems
      .listProfiles(cfg.id)
      .sort((a, b) => b.balance + b.bank - (a.balance + a.bank))
      .slice(0, 10);
    res.render('economy', {
      title: 'Economy',
      active: 'economy',
      stats,
      cfg,
      sys,
      economy,
      profiles,
      roles: roleList(cfg.id),
      activity: systems.listProfiles(cfg.id).sort((a, b) => b.messages - a.messages).slice(0, 5),
    });
  });

  app.get('/app/:guildId/moderation', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const { rows } = store.listCases({ guildId: cfg.id, limit: 25 });
    const modCases = rows.filter((record) => record.module === 'system');
    res.render('moderation', {
      title: 'Moderation',
      active: 'moderation',
      stats,
      cfg,
      modCases,
      logChannel: cfg.logChannelId,
    });
  });

  app.get('/app/:guildId/tickets', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const { sys } = sysView(cfg.id);
    res.render('tickets', {
      title: 'Tickets',
      active: 'tickets',
      stats,
      cfg,
      sys,
      open: systems.listTickets(cfg.id, 'open').concat(systems.listTickets(cfg.id, 'claimed')),
      closed: systems.listTickets(cfg.id, 'closed').slice(0, 15),
      logPublic: (() => {
        const logId = sys.tickets.logChannelId;
        const live = logId ? bot?.client.guilds.cache.get(cfg.id) : null;
        const room = live && logId ? live.channels.cache.get(logId) : null;
        const view = room && live ? room.permissionsFor(live.roles.everyone) : null;
        return Boolean(view?.has(PermissionFlagsBits.ViewChannel));
      })(),
      channels: channelList(cfg.id, ['text', 'category']),
      roles: roleList(cfg.id),
      botOnline: Boolean(bot?.client.isReady()),
    });
  });

  app.get('/app/:guildId/giveaways', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const { sys } = sysView(cfg.id);
    res.render('giveaways', {
      title: 'Giveaways',
      active: 'giveaways',
      stats,
      cfg,
      sys,
      rows: systems.listGiveaways(cfg.id),
      channels: channelList(cfg.id),
      emojis: emojiList(),
      botOnline: Boolean(bot?.client.isReady()),
    });
  });

  app.get('/app/:guildId/voice', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const { sys } = sysView(cfg.id);
    res.render('voice', {
      title: 'Voice',
      active: 'voice',
      stats,
      cfg,
      sys,
      rooms: systems.listRooms(cfg.id),
      channels: channelList(cfg.id, ['voice', 'category', 'text']),
      botOnline: Boolean(bot?.client.isReady()),
    });
  });

  app.get('/app/:guildId/music', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const { sys } = sysView(cfg.id);
    res.render('music', {
      title: 'Music',
      active: 'music',
      stats,
      cfg,
      sys,
      engine: {
        online: Boolean(bot?.music.online),
        nodes: (process.env.LAVALINK_NODES ?? '').split(',').filter(Boolean).length,
      },
      now: bot?.music.snapshot(cfg.id) ?? { current: null, tracks: [], loop: 'off', volume: 0 },
      roles: roleList(cfg.id),
    });
  });

  app.get('/app/:guildId/deck', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats, modules } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const { sys } = sysView(cfg.id);
    const counts = systems.stats(cfg.id);
    res.render('deck', {
      title: 'Overview',
      active: 'overview',
      stats,
      cfg,
      sys,
      guild: cfg,
      armed: modules.filter((module) => module.enabled).length,
      deck: counts,
      events: store.listEvents({ guildId: cfg.id, limit: 12 }),
      music: { online: Boolean(bot?.music.online) },
    });
  });

  app.get('/app/:guildId/ai', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const { sys } = sysView(cfg.id);
    const today = new Date().toISOString().slice(0, 10);
    res.render('ai', {
      title: 'AI',
      active: 'ai',
      stats,
      cfg,
      sys,
      models: MODELS,
      today,
      keySet: Boolean(sys.ai.keyCipher),
      keyHint: sys.ai.keyHint,
      usedToday: sys.ai.usedDay === today ? sys.ai.used : 0,
    });
  });

  app.get('/app/:guildId/utility', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const { sys } = sysView(cfg.id);
    res.render('utility', {
      title: 'Utility',
      active: 'utility',
      stats,
      cfg,
      sys,
      away: systems.afkList(cfg.id),
      channels: channelList(cfg.id, ['text']),
      members: memberList(cfg.id),
      botOnline: Boolean(bot?.client.isReady()),
    });
  });

  app.get('/app/:guildId/broadcast', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const { cfg, stats } = guildView(req.params.guildId as string, normalizeLang(req.session.lang ?? config.defaultLang));
    const { sys } = sysView(cfg.id);
    res.render('broadcast', {
      title: 'Broadcast',
      active: 'broadcast',
      stats,
      cfg,
      sys,
      history: systems.listBroadcasts(8),
      botOnline: Boolean(bot?.client.isReady()),
    });
  });

  /* ------------------------------------------------------------------ admin */

  app.get('/admin', requireAuth, requireAdmin, async (_req, res) => {
    const guilds = await Promise.all(store.listGuilds().map(async (guild) => {
      const stats = store.stats(guild.id);
      return {
        id: guild.id,
        name: guild.name,
        icon: guild.icon,
        memberCount: guild.memberCount,
        enabled: guild.enabled,
        score: protectionScore(guild, stats),
        cases: stats.total,
        open: stats.open,
        whitelist: guild.whitelist.length,
        updatedAt: guild.updatedAt,
        invite: await guildInvite(guild.id),
      };
    }));
    const health = {
      online: Boolean(bot?.client.isReady()),
      tag: bot?.client.user?.tag ?? null,
      guilds: bot?.client.guilds.cache.size ?? 0,
      ping: bot?.client.ws.ping ?? null,
      uptime: process.uptime(),
      memory: process.memoryUsage().rss,
      node: process.version,
      demo: config.demo,
    };
    res.render('admin', {
      title: 'Admin',
      active: 'admin',
      guilds,
      health,
      actions: store.listAdminActions(40),
      users: store.listUsers().length,
      totals: {
        guilds: guilds.length,
        cases: guilds.reduce((sum, guild) => sum + guild.cases, 0),
        open: guilds.reduce((sum, guild) => sum + guild.open, 0),
        armed: guilds.filter((guild) => guild.enabled).length,
      },
    });
  });

  /* -------------------------------------------------------------------- api */

  const api = express.Router();
  api.use((req: Request, res: Response, next: NextFunction) => {
    if (!req.session.user) {
      res.status(401).json({ error: tt(res, 'api.not-signed-in') });
      return;
    }
    next();
  });

  const apiGuild = (req: GuildRequest, res: Response, next: NextFunction): void => {
    const cfg = store.getGuild(req.params.guildId as string);
    if (!cfg) {
      res.status(404).json({ error: tt(res, 'api.unknown-guild') });
      return;
    }
    if (!auth.canManage(req.session.user, cfg.id, cfg)) {
      res.status(403).json({ error: tt(res, 'api.no-access') });
      return;
    }
    req.guildCfg = cfg;
    next();
  };

  api.get('/guilds/:guildId/shortcuts/schema', apiGuild, async (req: GuildRequest, res) => {
    const lang = normalizeLang(req.session.lang ?? config.defaultLang);
    const guild = bot?.client.guilds.cache.get(req.params.guildId as string);
    if (guild) {
      if (guild.roles.cache.size <= 1) await guild.roles.fetch().catch(() => undefined);
      if (guild.members.cache.size <= 2) await guild.members.fetch({ limit: 200 }).catch(() => undefined);
    }
    type LooseOption = { name?: string; description?: string; type?: number; required?: boolean; choices?: unknown; options?: LooseOption[] };
    const defs = buildCommands(lang) as unknown as Array<{ name: string; description: string; options?: LooseOption[] }>;
    const commands = defs.map((command) => ({
      name: command.name,
      description: command.description,
      options: (command.options ?? []).map((option) => ({
        name: option.name ?? '',
        description: option.description ?? '',
        type: option.type ?? 3,
        required: Boolean(option.required),
        choices: option.choices ?? null,
        options: (option.options ?? []).map((sub) => ({
          name: sub.name ?? '',
          description: sub.description ?? '',
          type: sub.type ?? 3,
          required: Boolean(sub.required),
          choices: sub.choices ?? null,
        })),
      })),
    }));
    const channels = guild
      ? guild.channels.cache
          .filter((channel) => channel.isTextBased() || channel.isVoiceBased())
          .map((channel) => ({ id: channel.id, name: channel.name }))
          .slice(0, 300)
      : [];
    const roles = guild
      ? guild.roles.cache
          .filter((role) => role.id !== guild.id && !role.managed)
          .map((role) => ({ id: role.id, name: role.name }))
          .slice(0, 300)
      : [];
    const members = guild
      ? guild.members.cache
          .filter((member) => !member.user.bot)
          .map((member) => ({ id: member.id, name: member.user.username }))
          .slice(0, 300)
      : [];
    res.json({ commands, channels, roles, members });
  });

  api.post('/guilds/:guildId/modules', apiGuild, (req: GuildRequest, res) => {
    const { key, enabled, patch, preset } = (req.body ?? {}) as {
      key?: ModuleKey;
      enabled?: boolean;
      patch?: Record<string, unknown>;
      preset?: PresetKey;
    };
    if (preset) {
      if (!PRESET_KEYS.includes(preset)) {
        res.status(400).json({ error: 'unknown preset' });
        return;
      }
      const applied = applyPreset(store, req.params.guildId as string, preset);
      res.json({ ok: true, preset: applied.preset, modules: applied.modules });
      return;
    }
    if (!key || !MODULE_META[key]) {
      res.status(400).json({ error: tt(res, 'api.unknown-module') });
      return;
    }
    const update: Record<string, unknown> = { ...(patch ?? {}) };
    if (typeof enabled === 'boolean') update.enabled = enabled;
    const cfg = store.upsertGuild(req.params.guildId as string, {
      modules: { [key]: update } as never,
    });
    store.addEvent({
      guildId: cfg.id,
      level: 'info',
      module: key,
      message: `${MODULE_META[key].label} ${update.enabled === false ? 'disarmed' : update.enabled === true ? 'armed' : 'updated'} by ${req.session.user?.username ?? 'operator'}`,
    });
    res.json({ ok: true, module: cfg.modules[key] });
  });

  api.post('/guilds/:guildId/whitelist', apiGuild, (req: GuildRequest, res) => {
    const { userId, tag, note } = (req.body ?? {}) as { userId?: string; tag?: string; note?: string };
    if (!/^\d{5,25}$/.test(String(userId ?? ''))) {
      res.status(400).json({ error: tt(res, 'api.bad-user-id') });
      return;
    }
    const result = store.addWhitelist(req.params.guildId as string, {
      userId: String(userId),
      tag: tag ?? null,
      note: note ?? '',
      addedBy: req.session.user?.username ?? null,
    });
    if (!result.ok) {
      res.status(409).json({ error: tt(res, 'api.already-whitelisted') });
      return;
    }
    store.addEvent({
      guildId: req.params.guildId as string,
      level: 'info',
      module: 'whitelist',
      message: `${tag ?? userId} whitelisted by ${req.session.user?.username ?? 'operator'}`,
    });
    res.json({ ok: true, entry: result.entry });
  });

  api.delete('/guilds/:guildId/whitelist/:userId', apiGuild, (req: GuildRequest, res) => {
    const result = store.removeWhitelist(req.params.guildId as string, req.params.userId as string);
    if (!result.ok) {
      res.status(404).json({ error: tt(res, 'api.not-whitelisted') });
      return;
    }
    store.addEvent({
      guildId: req.params.guildId as string,
      level: 'info',
      module: 'whitelist',
      message: `${req.params.userId} removed from whitelist by ${req.session.user?.username ?? 'operator'}`,
    });
    res.json({ ok: true });
  });

  api.post('/guilds/:guildId/lockdown', apiGuild, async (req: GuildRequest, res) => {
    const on = Boolean((req.body as { on?: boolean } | undefined)?.on);
    const guild = bot?.client.guilds.cache.get(req.params.guildId as string);
    if (guild && bot) {
      await bot.executor.lockdown(guild, on);
    } else {
      const cfg = store.getGuild(req.params.guildId as string);
      if (cfg) {
        cfg.raidMode = { active: on, since: on ? new Date().toISOString() : null };
        store.save();
      }
    }
    store.addCase({
      guildId: req.params.guildId as string,
      module: 'antiraid',
      severity: on ? 'critical' : 'low',
      title: on ? 'Lockdown engaged manually' : 'Lockdown lifted',
      detail: `Requested from the dashboard by ${req.session.user?.username ?? 'operator'}.`,
      actorId: req.session.user?.id ?? null,
      actorTag: req.session.user?.username ?? null,
      action: on ? 'lockdown' : 'alert',
      status: 'resolved',
    });
    res.json({ ok: true, active: on });
  });

  app.get('/app/:guildId/welcome-card', requireAuth, loadGuild, (req: GuildRequest, res) => {
    const lang = normalizeLang(req.session.lang ?? config.defaultLang);
    const { cfg, stats } = guildView(req.params.guildId as string, lang);
    const guild = bot?.client.guilds.cache.get(cfg.id);
    const channels = guild
      ? guild.channels.cache
          .filter((channel) => channel.isTextBased() && !channel.isDMBased())
          .map((channel) => ({ id: channel.id, name: channel.name }))
          .sort((a, b) => a.name.localeCompare(b.name))
      : channelList(cfg.id, ['text']);
    res.render('welcome-card', {
      title: res.locals.t('wc.title'),
      active: 'welcome-card',
      cfg,
      stats,
      channels,
      settings: systems.getGuild(cfg.id).welcome,
      vars: WELCOME_VARS,
    });
  });

  app.get('/app/:guildId/welcome-card/preview.png', requireAuth, loadGuild, async (req: GuildRequest, res) => {
    const settings = systems.getGuild(req.params.guildId as string).welcome;
    const guild = bot?.client.guilds.cache.get(req.params.guildId as string);
    const uid = req.session.user?.id;
    let viewer = uid ? guild?.members.cache.get(uid) ?? null : null;
    if (!viewer && guild && uid) {
      try { viewer = await guild.members.fetch(uid); } catch { viewer = null; }
    }
    const member = viewer ?? guild?.members.me ?? previewMember(guild, req.session.user?.username ?? 'member');
    const started = Date.now();
    const png = await renderWelcome(member as never, settings);
    log.info('welcome preview', { ms: Date.now() - started, bytes: png.length });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-store');
    res.send(png);
  });

  api.post('/guilds/:guildId/welcome/background', apiGuild, (req: GuildRequest, res) => {
    const body = (req.body ?? {}) as { dataUrl?: string; url?: string };
    const guildId = req.params.guildId as string;
    if (body.url) {
      systems.patchGuild(guildId, { welcome: { background: body.url } } as never);
      res.json({ ok: true, background: body.url });
      return;
    }
    const match = /^data:image\/(png|jpe?g|webp);base64,(.+)$/i.exec(String(body.dataUrl ?? ''));
    if (!match) {
      res.status(400).json({ error: 'send a png, jpeg or webp image' });
      return;
    }
    const name = `${guildId}.${match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase()}`;
    fs.mkdirSync(welcomeDir(), { recursive: true });
    fs.writeFileSync(path.join(welcomeDir(), name), Buffer.from(match[2], 'base64'));
    systems.patchGuild(guildId, { welcome: { background: name } } as never);
    res.json({ ok: true, background: name });
  });

  /* ------------------------------------------------------------- bot identity */
  const botInfo = () => {
    const client = bot?.client ?? null;
    const me = client?.user ?? null;
    const presence = me?.presence ?? null;
    const activity = presence?.activities.find((entry) => entry.type !== 4) ?? null;
    const kinds: Record<number, string> = {
      0: 'Playing',
      1: 'Streaming',
      2: 'Listening',
      3: 'Watching',
      5: 'Competing',
    };
    return {
      online: Boolean(client?.isReady()),
      id: me?.id ?? '',
      name: me?.username ?? 'Onyx Core',
      tag: me && me.discriminator && me.discriminator !== '0' ? `#${me.discriminator}` : '',
      avatar: me?.displayAvatarURL({ extension: 'png', size: 256 }) ?? '',
      banner: me?.bannerURL({ extension: 'png', size: 1024 }) ?? null,
      status: (presence?.status as string) ?? 'offline',
      activityText: activity?.name ?? '',
      activityType: activity ? kinds[activity.type as number] ?? 'Watching' : 'Watching',
      guilds: client?.guilds.cache.size ?? 0,
      commands: totalCommands().commands,
    };
  };

  /** A permanent invite for a server: its vanity URL, or one the bot creates once. */
  const inviteCache = new Map<string, { url: string; at: number }>();
  const guildInvite = async (guildId: string): Promise<string | null> => {
    const client = bot?.client;
    if (!client?.isReady()) return null;
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return null;
    if (guild.vanityURLCode) return `https://discord.gg/${guild.vanityURLCode}`;
    const hit = inviteCache.get(guildId);
    if (hit && Date.now() - hit.at < 6 * 60 * 60 * 1000) return hit.url;
    const me = guild.members.me;
    const channel = guild.channels.cache.find((candidate) => {
      if (!candidate.isTextBased() || candidate.isThread()) return false;
      const perms = me ? candidate.permissionsFor(me) : null;
      return Boolean(perms?.has('CreateInstantInvite'));
    }) as unknown as { createInvite: (o: Record<string, unknown>) => Promise<{ code: string } | null> } | undefined;
    if (!channel) return null;
    const invite = await channel
      .createInvite({ maxAge: 0, maxUses: 0, unique: false, reason: 'Onyx dashboard: server link' })
      .catch(() => null);
    if (!invite) return null;
    const url = `https://discord.gg/${invite.code}`;
    inviteCache.set(guildId, { url, at: Date.now() });
    return url;
  };

  const readImage = async (src: string): Promise<Buffer> => {
    const match = /^data:image\/(png|jpe?g|webp);base64,(.+)$/i.exec(src);
    if (match) {
      const buf = Buffer.from(match[2] as string, 'base64');
      if (buf.byteLength > 10 * 1024 * 1024) throw new Error('image over 10 MB');
      return buf;
    }
    if (!/^https?:\/\//i.test(src)) throw new Error('send an https image link or upload the file');
    const res = await fetch(src);
    if (!res.ok) throw new Error(`image ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > 10 * 1024 * 1024) throw new Error('image over 10 MB');
    return buf;
  };

  app.get('/app/:guildId/bot', requireAuth, loadGuild, async (req: GuildRequest, res) => {
    if (!req.session.user?.isAdmin) {
      res.status(403).render('error', {
        title: 'Owner only',
        message: 'Bot identity is limited to the bot owner.',
        back: '/app',
      });
      return;
    }
    const lang = normalizeLang(req.session.lang ?? config.defaultLang);
    const { cfg, stats } = guildView(req.params.guildId as string, lang);
    const { watch } = await import('../systems/watchdog.js');
    res.render('bot', {
      title: res.locals.t('bot.title'),
      active: 'bot',
      cfg,
      stats,
      info: botInfo(),
      health: {
        online: Boolean(bot?.client.isReady()),
        ping: await livePing(bot?.client ?? null),
        uptimeSec: Math.round(process.uptime()),
        bootedAt: watch.data.bootedAt ?? null,
        lastBeat: watch.data.lastSeen,
        enabled: systems.getGuild(cfg.id).watchdog?.enabled !== false,
        guilds: bot?.client.guilds.cache.size ?? 0,
      },
    });
  });

  api.post('/guilds/:guildId/bot', apiGuild, async (req: GuildRequest, res) => {
    if (!req.session.user?.isAdmin) {
      res.status(403).json({ error: tt(res, 'bot.owner-only') });
      return;
    }
    const client = bot?.client ?? null;
    const me = client?.user ?? null;
    if (!client || !me) {
      res.status(503).json({ error: tt(res, 'bot.offline-error') });
      return;
    }
    const body = (req.body ?? {}) as {
      name?: string;
      status?: { text?: string; type?: string; presence?: string };
      avatar?: { dataUrl?: string; url?: string };
      banner?: { dataUrl?: string; url?: string };
    };
    const applied: string[] = [];
    const errors: Record<string, string> = {};

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name && name !== me.username) {
      if (name.length < 2 || name.length > 32) {
        errors.name = tt(res, 'bot.name-rule');
      } else {
        try {
          await me.setUsername(name);
          applied.push('name');
        } catch (error) {
          errors.name = (error as Error).message;
        }
      }
    }

    for (const key of ['avatar', 'banner'] as const) {
      const src = body[key]?.dataUrl ?? body[key]?.url ?? '';
      if (!src) continue;
      try {
        const buf = await readImage(src);
        if (key === 'avatar') await me.setAvatar(buf);
        else await me.setBanner(buf);
        applied.push(key);
      } catch (error) {
        errors[key] = (error as Error).message;
      }
    }

    if (body.status) {
      const types: Record<string, number> = { Playing: 0, Streaming: 1, Listening: 2, Watching: 3, Competing: 5 };
      const presence = ['online', 'idle', 'dnd', 'invisible'].includes(String(body.status.presence))
        ? (body.status.presence as 'online' | 'idle' | 'dnd' | 'invisible')
        : 'online';
      const text = String(body.status.text ?? '').trim().slice(0, 128);
      const type = types[String(body.status.type)] ?? 3;
      client.user?.setPresence({
        status: presence,
        activities: text ? [{ name: text, type: type as never }] : [],
      });
      applied.push('status');
    }

    if (applied.length) {
      store.addEvent({
        guildId: req.params.guildId as string,
        level: 'info',
        module: 'tools',
        message: `bot identity updated (${applied.join(', ')}) by ${req.session.user?.username ?? 'owner'}`,
      });
    }
    res.json({ ok: true, applied, errors, info: botInfo() });
  });

  api.post('/guilds/:guildId/systems', apiGuild, (req: GuildRequest, res) => {
    const { section, patch } = (req.body ?? {}) as { section?: string; patch?: Record<string, unknown> };
    if (!section || !patch) {
      res.status(400).json({ error: 'section and patch are required' });
      return;
    }
    const cfg = systems.patchGuild(req.params.guildId as string, { [section]: patch } as never);
    store.addEvent({
      guildId: req.params.guildId as string,
      level: 'info',
      module: section,
      message: `${section} settings updated by ${req.session.user?.username ?? 'operator'}`,
    });
    res.json({ ok: true, systems: cfg });
  });

  api.get('/guilds/:guildId/activation/me', apiGuild, (req: GuildRequest, res) => {
    const guildId = req.params.guildId as string;
    const profile = systems.getProfile(guildId, req.session.user?.id ?? '');
    res.json({
      verified: Boolean(profile?.verified),
      pending: Boolean(profile?.verifyCode),
      expiresAt: profile?.verifyCodeExpiresAt ?? null,
    });
  });

  api.post('/guilds/:guildId/systems/action', apiGuild, async (req: GuildRequest, res) => {
    const guildId = req.params.guildId as string;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const section = String(body.section ?? '');
    const action = String(body.action ?? '');
    const guild = bot?.client.guilds.cache.get(guildId);
    const cfg = systems.getGuild(guildId);

    if (section === 'backup') {
      const { backups, createBackup, previewRestore, restoreBackup } = await import('../systems/backup.js');
      if (!guild) {
        res.status(409).json({ error: 'The bot is offline, so the backup was not touched.' });
        return;
      }
      if (action === 'create') {
        const made = await createBackup(guild, String(body.label ?? ''));
        res.json({ ok: true, id: made.id });
        return;
      }
      const row = backups.get(guildId, String(body.id ?? ''));
      if (!row) {
        res.status(404).json({ error: 'That backup no longer exists.' });
        return;
      }
      if (action === 'preview') {
        res.json({ ok: true, preview: previewRestore(guild, row) });
        return;
      }
      if (action === 'restore') {
        const made = await restoreBackup(guild, row);
        store.addEvent({
          guildId,
          level: 'warn',
          module: 'backup',
          message: `Restore ${row.id}: +${made.roles.length} roles, +${made.channels.length} channels`,
          meta: { by: req.session.user?.username ?? 'operator' },
        });
        res.json({ ok: true, made });
        return;
      }
      if (action === 'delete') {
        backups.remove(guildId, row.id);
        res.json({ ok: true });
        return;
      }
      res.status(400).json({ error: 'Unknown backup action.' });
      return;
    }

    if (section === 'counters' && action === 'refresh') {
      if (!guild) {
        res.status(409).json({ error: 'The bot is offline, so the counters were not touched.' });
        return;
      }
      const { updateGuildCounters } = await import('../systems/counters.js');
      const changed = await updateGuildCounters(bot!.client, systems, guildId, true);
      res.json({ ok: true, changed });
      return;
    }

    if (section === 'activation' && action === 'dm-code') {
      const userId = req.session.user?.id ?? '';
      if (!guild || !userId) {
        res.status(409).json({ error: 'The bot is offline, so no code could be sent.' });
        return;
      }
      const member = await guild.members.fetch(userId).catch(() => null);
      if (!member) {
        res.status(409).json({ error: 'You are not in this server, so there is nowhere to send the code.' });
        return;
      }
      const { sendDmCode } = await import('../systems/activation.js');
      const sent = await sendDmCode(guild, member, { client: bot!.client, store, systems, executor: bot!.executor });
      if (!sent.ok) {
        res.status(409).json({
          error:
            sent.reason === 'disabled'
              ? 'Turn the activation gate on first.'
              : 'The direct message did not go through. Allow DMs from this server and try again.',
        });
        return;
      }
      res.json({ ok: true });
      return;
    }

    if (section === 'activation' && action === 'panel') {
      if (!guild) {
        res.status(409).json({ error: 'The bot is offline, so nothing was posted.' });
        return;
      }
      const channelId = String(body.channelId ?? cfg.activation.channelId ?? '');
      const channel = guild.channels.cache.get(channelId);
      if (!channel || !channel.isTextBased()) {
        res.status(400).json({ error: 'Pick a text channel first.' });
        return;
      }
      const { postPanel } = await import('../systems/activation.js');
      await postPanel(channel as never, { client: bot!.client, store, systems, executor: bot!.executor }, store.getGuild(guildId)?.locale ?? 'en');
      res.json({ ok: true });
      return;
    }

    if (section === 'tickets' && action === 'panel') {
      if (!guild) {
        res.status(409).json({ error: 'The bot is offline, so nothing was posted.' });
        return;
      }
      const channelId = String(body.panelChannelId ?? cfg.tickets.panelChannelId ?? '');
      const channel = guild.channels.cache.get(channelId);
      if (!channel || !channel.isTextBased()) {
        res.status(400).json({ error: 'Pick a text channel first.' });
        return;
      }
      const { postTicketPanel } = await import('../systems/tickets.js');
      await postTicketPanel(
        channel as never,
        { client: bot!.client, store, systems, executor: bot!.executor },
        store.getGuild(guildId)?.locale ?? 'en',
      );
      res.json({ ok: true });
      return;
    }

    if (section === 'ai') {
      const today = new Date().toISOString().slice(0, 10);
      if (action === 'set-key') {
        const raw = String(body.key ?? '').trim();
        if (!/^AIza[0-9A-Za-z_-]{20,}$/.test(raw)) {
          res.status(400).json({ error: 'That does not look like a Gemini API key. It starts with AIza.' });
          return;
        }
        const check = await testKey(cfg.ai.model, raw);
        systems.patchGuild(guildId, {
          ai: {
            keyCipher: seal(raw),
            keyHint: hint(raw),
            enabled: true,
            lastCheck: { at: new Date().toISOString(), ok: check.ok, note: check.note },
          },
        } as never);
        store.addEvent({ guildId, level: 'info', module: 'ai', message: `AI key ${check.ok ? 'saved and verified' : 'saved but not verified'} by ${req.session.user?.username ?? 'operator'}` });
        res.json({ ok: true, verified: check.ok, note: check.note });
        return;
      }
      if (action === 'test') {
        const sealed = cfg.ai.keyCipher;
        const key = sealed ? open(sealed) : null;
        if (!key) {
          res.status(409).json({ error: 'No key saved yet. Add one first.' });
          return;
        }
        const check = await testKey(cfg.ai.model, key);
        systems.patchGuild(guildId, { ai: { lastCheck: { at: new Date().toISOString(), ok: check.ok, note: check.note } } } as never);
        res.json({ ok: true, verified: check.ok, note: check.note });
        return;
      }
      if (action === 'clear-key') {
        systems.patchGuild(guildId, { ai: { keyCipher: null, keyHint: null, enabled: false, used: 0, usedDay: today } } as never);
        store.addEvent({ guildId, level: 'warn', module: 'ai', message: `AI key removed by ${req.session.user?.username ?? 'operator'}` });
        res.json({ ok: true });
        return;
      }
    }

    if (section === 'tickets' && action === 'panel') {
      if (!guild) {
        res.status(409).json({ error: 'The bot is offline, so nothing was posted.' });
        return;
      }
      const channelId = String(body.channelId ?? cfg.tickets.panelChannelId ?? '');
      const channel = guild.channels.cache.get(channelId);
      if (!channel || !channel.isTextBased()) {
        res.status(400).json({ error: 'Pick a text channel first.' });
        return;
      }
      const { postTicketPanel } = await import('../systems/tickets.js');
      await postTicketPanel(channel as never, { client: bot!.client, store, systems, executor: bot!.executor }, store.getGuild(guildId)?.locale ?? 'en');
      res.json({ ok: true });
      return;
    }

    if (section === 'voice' && action === 'panel') {
      if (!guild) {
        res.status(409).json({ error: 'The bot is offline, so nothing was posted.' });
        return;
      }
      const channelId = String(body.channelId ?? cfg.voice.panelChannelId ?? '');
      const channel = guild.channels.cache.get(channelId);
      if (!channel || !channel.isTextBased()) {
        res.status(400).json({ error: 'Pick a text channel first.' });
        return;
      }
      const { postVoicePanel } = await import('../systems/voice.js');
      await postVoicePanel(channel as never, { client: bot!.client, store, systems, executor: bot!.executor }, store.getGuild(guildId)?.locale ?? 'en');
      res.json({ ok: true });
      return;
    }

    if (section === 'economy' && (action === 'shop-add' || action === 'shop-remove')) {
      if (action === 'shop-add') {
        const name = String(body.name ?? '').trim();
        const price = Number(body.price ?? 0);
        if (!name || !(price > 0)) {
          res.status(400).json({ error: 'A name and a price above zero are required.' });
          return;
        }
        const item = {
          id: `item${cfg.economy.shop.length + 1}`,
          name,
          nameAr: name,
          description: String(body.description ?? ''),
          price: Math.round(price),
          roleId: body.roleId ? String(body.roleId) : null,
          stock: body.stock === undefined || body.stock === '' ? null : Math.max(0, Number(body.stock)),
          sold: 0,
        };
        systems.patchGuild(guildId, { economy: { shop: [...cfg.economy.shop, item] } });
        res.json({ ok: true, item });
        return;
      }
      const id = String(body.id ?? '');
      systems.patchGuild(guildId, { economy: { shop: cfg.economy.shop.filter((item) => item.id !== id) } });
      res.json({ ok: true });
      return;
    }

    if (section === 'economy' && action === 'adjust') {
      const userId = String(body.userId ?? '').replace(/\D/g, '');
      const amount = Math.round(Number(body.amount ?? 0));
      if (!userId || !amount) {
        res.status(400).json({ error: 'A member id and a non-zero amount are required.' });
        return;
      }
      const profile = systems.profile(guildId, userId, '');
      if (amount < 0 && profile.balance + amount < 0) {
        res.status(409).json({ error: 'That would take the balance below zero.' });
        return;
      }
      systems.adjust(guildId, userId, profile.tag, amount);
      res.json({ ok: true, balance: systems.getProfile(guildId, userId)?.balance ?? 0 });
      return;
    }

    if (section === 'tickets' && action === 'close') {
      if (!guild) {
        res.status(409).json({ error: 'The bot is offline, so the channel was left alone.' });
        return;
      }
      const id = String(body.id ?? '');
      const { closeTicket } = await import('../systems/tickets.js');
      await closeTicket(guild, id, { client: bot!.client, store, systems, executor: bot!.executor }, store.getGuild(guildId)?.locale ?? 'en', req.session.user?.username ?? 'dashboard');
      res.json({ ok: true });
      return;
    }

    if (section === 'giveaways' && (action === 'end' || action === 'reroll')) {
      const id = String(body.id ?? '');
      const record = systems.getGiveaway(guildId, id);
      if (!record) {
        res.status(404).json({ error: 'No giveaway with that id.' });
        return;
      }
      if (action === 'end') {
        if (!bot || !guild) {
          systems.updateGiveaway(guildId, id, { status: 'ended', endedAt: new Date().toISOString() });
          res.json({ ok: true });
          return;
        }
        const { finishGiveaway } = await import('../systems/giveaways.js');
        await finishGiveaway(guildId, id, { client: bot.client, store, systems, executor: bot.executor }, store.getGuild(guildId)?.locale ?? 'en', bot.client as never);
        res.json({ ok: true });
        return;
      }
      const pool = record.entries.filter((entry) => !record.winnerIds.includes(entry));
      if (!pool.length) {
        res.status(409).json({ error: 'Nobody left to draw from.' });
        return;
      }
      const winner = pool[Math.floor(Math.random() * pool.length)];
      systems.updateGiveaway(guildId, id, { winnerIds: [winner] });
      res.json({ ok: true, winner });
      return;
    }

    if (section === 'broadcast') {
      if (action === 'set-token') {
        const raw = String(body.token ?? '').trim();
        if (raw.length < 40 || raw.split('.').length < 3) {
          res.status(400).json({ error: 'That does not look like a bot token. Copy the whole token from the Bot tab.' });
          return;
        }
        const me = await identify(raw);
        if (!me) {
          res.status(400).json({ error: 'Discord rejected that token. Check it is a bot token and has not been reset.' });
          return;
        }
        systems.patchGuild(guildId, { broadcast: { tokenCipher: seal(raw), tokenHint: hint(raw), enabled: true } } as never);
        store.addEvent({ guildId, level: 'info', module: 'broadcast', message: `broadcast token saved for ${me.username} by ${req.session.user?.username ?? 'operator'}` });
        res.json({ ok: true, bot: `${me.username}#${me.discriminator}` });
        return;
      }
      if (action === 'clear-token') {
        systems.patchGuild(guildId, { broadcast: { tokenCipher: null, tokenHint: null, enabled: false } } as never);
        store.addEvent({ guildId, level: 'warn', module: 'broadcast', message: `broadcast token removed by ${req.session.user?.username ?? 'operator'}` });
        res.json({ ok: true });
        return;
      }
      if (action === 'inspect') {
        const token = cfg.broadcast.tokenCipher ? open(cfg.broadcast.tokenCipher) : null;
        if (!token) {
          res.status(409).json({ error: 'Save a bot token first.' });
          return;
        }
        const me = await identify(token);
        if (!me) {
          res.status(409).json({ error: 'The saved token no longer works. Save a fresh one.' });
          return;
        }
        const guilds = await listGuilds(token);
        res.json({ ok: true, bot: `${me.username}#${me.discriminator}`, guilds });
        return;
      }
      if (action === 'send') {
        const token = cfg.broadcast.tokenCipher ? open(cfg.broadcast.tokenCipher) : null;
        if (!token) {
          res.status(409).json({ error: 'Save a bot token first.' });
          return;
        }
        const message = String(body.message ?? '').trim();
        if (!message) {
          res.status(400).json({ error: 'Write the message first.' });
          return;
        }
        if (message.length > 2000) {
          res.status(400).json({ error: 'Discord caps one message at 2000 characters.' });
          return;
        }
        if (body.confirm !== true) {
          res.status(400).json({ error: 'The send has to be confirmed.' });
          return;
        }
        const skip = Array.isArray(body.skip) ? (body.skip as unknown[]).map((id) => String(id)).filter((id) => /^\d{5,25}$/.test(id)) : cfg.broadcast.skipGuildIds;
        systems.patchGuild(guildId, { broadcast: { skipGuildIds: skip } } as never);
        const result = await runBroadcast({
          token,
          message,
          skip,
          throttleSeconds: cfg.broadcast.throttleSeconds,
        });
        systems.patchGuild(guildId, { broadcast: { lastRun: { at: new Date().toISOString(), sent: result.sent, failed: result.failed, skipped: result.skipped } } } as never);
        systems.addBroadcast({
          id: `bc-${Date.now().toString(36)}`,
          at: new Date().toISOString(),
          by: req.session.user?.username ?? 'operator',
          message: message.slice(0, 240),
          sent: result.sent,
          failed: result.failed,
          skipped: result.skipped,
          lines: result.lines.slice(0, 60),
        });
        store.addEvent({ guildId, level: 'warn', module: 'broadcast', message: `broadcast sent to ${result.sent} servers (${result.failed} failed, ${result.skipped} skipped) by ${req.session.user?.username ?? 'operator'}` });
        res.json({ ok: true, ...result });
        return;
      }
    }

    res.status(400).json({ error: 'Unknown action.' });
  });

  api.post('/guilds/:guildId/onboarded', apiGuild, (req: GuildRequest, res) => {
    const user = req.session.user;
    if (user) store.markOnboarded(user.id, req.params.guildId as string);
    res.json({ ok: true });
  });

  api.post('/guilds/:guildId/settings', apiGuild, (req: GuildRequest, res) => {
    const body = (req.body ?? {}) as {
      logChannelId?: string;
      quarantineRoleId?: string;
      locale?: 'en' | 'ar';
      enabled?: boolean;
      punishment?: { default?: 'ban' | 'kick' | 'timeout'; escalate?: boolean; notifyMember?: boolean };
      punishmentDefault?: 'ban' | 'kick' | 'timeout';
      escalate?: boolean;
    };
    const patch: Record<string, unknown> = {};
    if (body.logChannelId !== undefined) patch.logChannelId = body.logChannelId || null;
    if (body.quarantineRoleId !== undefined) patch.quarantineRoleId = body.quarantineRoleId || null;
    if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
    if (body.locale) patch.locale = body.locale;
    const punishment: Record<string, unknown> = {};
    if (body.punishment?.default) punishment.default = body.punishment.default;
    if (body.punishmentDefault) punishment.default = body.punishmentDefault;
    if (typeof body.punishment?.escalate === 'boolean') punishment.escalate = body.punishment.escalate;
    if (typeof body.escalate === 'boolean') punishment.escalate = body.escalate;
    if (typeof body.punishment?.notifyMember === 'boolean') punishment.notifyMember = body.punishment.notifyMember;
    if (Object.keys(punishment).length) patch.punishment = punishment;
    const cfg = store.upsertGuild(req.params.guildId as string, patch as never);
    res.json({ ok: true, guild: cfg });
  });

  api.post('/guilds/:guildId/reset', apiGuild, (req: GuildRequest, res) => {
    const disarm = Boolean((req.body as { disarm?: boolean } | undefined)?.disarm);
    const cfg = req.guildCfg as GuildConfig;
    const defaults = store.guildDefaults(cfg.id, { name: cfg.name, ownerId: cfg.ownerId });
    if (disarm) {
      for (const key of Object.keys(defaults.modules) as ModuleKey[]) {
        defaults.modules[key].enabled = false;
      }
    }
    cfg.modules = defaults.modules;
    cfg.updatedAt = new Date().toISOString();
    store.save();
    store.addAdminAction({
      actorId: req.session.user?.id ?? 'unknown',
      actorTag: req.session.user?.username ?? null,
      action: disarm ? 'disarm-all' : 'restore-defaults',
      scope: cfg.id,
    });
    res.json({ ok: true, modules: cfg.modules });
  });

  api.post('/guilds/:guildId/automod/native', apiGuild, async (req: GuildRequest, res) => {
    const cfg = req.guildCfg as GuildConfig;
    const guild = bot?.client.guilds.cache.get(cfg.id);
    const desired = rulesFor(cfg, cfg.logChannelId).map((rule) => rule.name);
    if (!guild) {
      res.json({
        ok: false,
        simulated: true,
        desired,
        error: 'The bot is offline, so nothing was pushed to Discord. Start the bot and run this again.',
      });
      return;
    }
    try {
      const result = await deployNativeRules(guild, cfg);
      store.addAdminAction({
        actorId: req.session.user?.id ?? 'unknown',
        actorTag: req.session.user?.username ?? null,
        action: 'automod-sync',
        scope: cfg.id,
        detail: `${result.created.length} created, ${result.updated.length} updated`,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: `Discord rejected the rule sync: ${(err as Error).message}` });
    }
  });

  api.post('/admin/guilds/:guildId/enabled', (req: Request, res) => {
    if (!req.session.user?.isAdmin) {
      res.status(403).json({ error: tt(res, 'api.admins-only') });
      return;
    }
    const cfg = store.getGuild(req.params.guildId as string);
    if (!cfg) {
      res.status(404).json({ error: tt(res, 'api.unknown-guild') });
      return;
    }
    const enabled = Boolean((req.body as { enabled?: boolean } | undefined)?.enabled);
    store.upsertGuild(cfg.id, { enabled });
    store.addAdminAction({
      actorId: req.session.user.id,
      actorTag: req.session.user.username,
      action: enabled ? 'enable-protection' : 'disable-protection',
      scope: `${cfg.name} (${cfg.id})`,
    });
    res.json({ ok: true, enabled });
  });

  api.post('/cases/:caseId/resolve', (req: Request, res) => {
    const record = store.getCase(req.params.caseId as string);
    if (!record) {
      res.status(404).json({ error: tt(res, 'api.unknown-case') });
      return;
    }
    if (!auth.canManage(req.session.user, record.guildId, store.getGuild(record.guildId))) {
      res.status(403).json({ error: tt(res, 'api.no-access') });
      return;
    }
    res.json({ ok: true, case: store.updateCase(record.id, { status: 'resolved' }) });
  });

  api.post('/guilds/:guildId/simulate', apiGuild, (req: GuildRequest, res) => {
    const key = (req.body as { scenario?: string } | undefined)?.scenario;
    if (!key || !SCENARIOS[key]) {
      res.status(400).json({ error: tt(res, 'api.unknown-scenario') });
      return;
    }
    const result = runScenario(store, req.params.guildId as string, key);
    store.addEvent({
      guildId: req.params.guildId as string,
      level: 'info',
      module: 'lab',
      message: `Dry run "${result.label}" by ${req.session.user?.username ?? 'operator'}: ${result.decisions.length} verdict(s)`,
    });
    res.json({
      ok: true,
      scenario: key,
      label: result.label,
      steps: result.steps,
      verdicts: result.decisions.map((decision, index) => ({
        caseId: result.cases[index]?.id ?? null,
        module: decision.module,
        action: decision.action,
        severity: decision.severity,
        title: decision.title,
        detail: decision.detail,
      })),
    });
  });

  api.get('/stream/:guildId', apiGuild, (req: GuildRequest, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('event: ready\ndata: {"ok":true}\n\n');

    const guildId = req.params.guildId as string;
    const onEvent = (event: { guildId: string }): void => {
      if (event.guildId !== guildId) return;
      res.write(`event: activity\ndata: ${JSON.stringify(event)}\n\n`);
    };
    const onCase = (record: { guildId: string }): void => {
      if (record.guildId !== guildId) return;
      res.write(`event: case\ndata: ${JSON.stringify(record)}\n\n`);
    };
    store.on('event:new', onEvent);
    store.on('case:new', onCase);

    const keepAlive = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => {
      clearInterval(keepAlive);
      store.off('event:new', onEvent);
      store.off('case:new', onCase);
    });
  });

  app.use('/api', api);

  /* ---------------------------------------------------------------- errors */

  app.use((_req: Request, res: Response) => {
    res.status(404).render('error', { title: 'Not found', message: 'That page does not exist.', back: '/app' });
  });

  app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    log.error('request failed', { path: req.path, error: err.message });
    if (req.path.startsWith('/api')) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.status(500).render('error', { title: 'Something broke', message: err.message, back: '/app' });
  });

  return app;
}
