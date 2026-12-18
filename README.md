# Onyx Core

<img src="src/web/public/img/lockup.png" alt="Onyx Core" width="360">

Server protection for Discord: anti-nuke, anti-raid, anti-spam, a full AutoMod layer, a web dashboard and an operator panel. Written in TypeScript, strict mode, no plain JavaScript in the source tree.

## What it does

| Module | Watches | Default action |
| --- | --- | --- |
| Anti-Nuke | Channel/role deletion and creation, bans, kicks, webhook creation, emoji deletion from the audit log | Ban the actor, reverse the bans they issued |
| Anti-Raid | Join rate, account age, raid mode | Lockdown (verification raised, invites cleared), kick the wave |
| Anti-Spam | Message rate, duplicate floods, mention spam | Timeout, escalating to kick |
| AutoMod | Bad words, caps, emoji and line-break floods, invites, links, phishing, explicit content | Delete the message, optional timeout |
| Mass Delete | Audit-log deletions by one actor | Timeout |
| Webhook Guard | Webhooks created outside the whitelist | Delete the webhook |
| Bot Guard | Bots added outside the whitelist | Kick the bot |

Every decision becomes a case with the actor, the evidence, the thresholds it crossed and what the bot actually did. Cases are readable in Discord (`/onyx case C-1042`), in the dashboard, and over the API.

AutoMod runs twice: Onyx Core's own engine reads every message for the instant verdict, and the same settings are pushed to Discord's native AutoMod rules (`/onyx automod` or the Sync button) so filtering keeps working at scale, including Discord's explicit-content presets.

## Dashboard

Discord OAuth2 login, limited to accounts with Manage Server (plus the operator IDs in `OWNER_IDS`). Pages:

- **Overview** — 24h threat count, protection score, live activity stream (SSE), attack surface, recent cases
- **Modules** — thresholds and punishments per module
- **AutoMod** — every content filter, the bad-word list, phishing domains, allowlist
- **Cases** — filters, search, case drawer, resolve
- **Whitelist** — accounts exempt from punishment (the owner always is)
- **Dry run lab** — six scripted attacks fed to the real engine with your live thresholds, recorded as `DRY` cases
- **Settings** — log channel, default punishment, escalation, locale
- **Admin** — every server, protection score, kill switch per server, runtime health, operator log

## Stack

- Node 20+, TypeScript 5.7 (strict), discord.js 14, Express 4, EJS, `express-session` with a small file store
- Storage: a single JSON file (`DATA_DIR`), atomic writes, no database to run
- Frontend: server-rendered EJS + one TypeScript module; animations are transform/opacity only and respect `prefers-reduced-motion`

## Run it

```bash
npm install
cp .env.example .env          # fill DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, OWNER_IDS
npm run build
npm start
```

Dashboard: `http://localhost:4020` (`BASE_URL` and `PORT` in `.env`).

Demo mode runs the dashboard on a seeded local dataset without a Discord gateway:

```bash
npm run build && ONYX_DEMO=1 node dist/index.js
```

## Discord setup

1. Create the application, add a bot, copy the token.
2. OAuth2 → redirect: `${BASE_URL}/auth/callback`.
3. Invite the bot with: Manage Server, Ban Members, Kick Members, Moderate Members, Manage Channels, Manage Roles, Manage Webhooks, View Audit Log, Send Messages, Embed Links.
4. Privileged intents: **Server Members** and **Message Content** must be enabled for anti-raid and AutoMod to read joins and messages.
5. Run `/onyx setup log_channel:#mod-log`, then `/onyx whitelist add` for staff you trust.

## Commands

`/onyx panel`, `setup`, `module`, `whitelist add|remove|list`, `lockdown`, `case`, `cases`, `automod`, `status`

## Scripts

```bash
npm run build       # server + client + assets into dist/
npm run typecheck   # tsc --noEmit on both projects
npm test            # node:test suite (17 tests) against the built engine
npm run shots       # dashboard screenshots via the local Chrome
```

## Layout

```
src/
  core/
    protection/    engine.ts, scenarios.ts, native-automod.ts
    commands/      slash commands and panel buttons
    ui/embeds.ts   Discord embeds
    client.ts      gateway wiring
    executor.ts    punishments, rollbacks, logging
    insights.ts    module metadata and protection score
  db/store.ts      JSON store: guilds, cases, activity, admin log
  web/
    server.ts      Express app, OAuth, dashboard routes, API, SSE
    views/         EJS pages and partials
    client/        dashboard TypeScript (compiled to public/js)
  types.ts         shared domain types
test/              engine and store tests
```

## Notes

- The bot needs Server Members + Message Content intents; without them anti-raid and AutoMod stay blind and the dashboard says so.
- Native AutoMod rules require the bot to have Manage Server; the sync button reports exactly what Discord rejected if a permission is missing.
- Channel and role deletion cannot be restored without a backup system; Onyx Core reverses bans issued by a punished account and records everything else. Snapshots are the next piece.

© 2026 Mohamed — Onyx Core
