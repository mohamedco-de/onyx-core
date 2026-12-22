<div align="center">

<img src="src/web/public/img/lockup.png" alt="Onyx Core" width="380">

**Server protection for Discord.** Anti-nuke, anti-raid, anti-spam, a full AutoMod layer, and a dashboard that shows you what actually happened.

</div>

![Onyx Core dashboard](docs/img/dashboard.jpg)

## What it does

Onyx Core watches a server, decides whether what just happened is an attack, and answers it. Every decision becomes a case with the actor, the evidence, the thresholds it crossed and what the bot did about it.

| Module | Watches | Default action |
| --- | --- | --- |
| Anti-Nuke | Channel and role deletion or creation, bans, kicks, webhook creation, emoji deletion, from the audit log | Ban the actor, reverse the bans they issued |
| Anti-Raid | Join rate, account age, raid mode | Lockdown (verification raised, invites cleared), kick the wave |
| Anti-Spam | Message rate, duplicate floods, mention spam | Timeout, escalating to kick |
| AutoMod | Bad words, caps, emoji and line-break floods, invites, links, phishing, explicit content | Delete the message, optional timeout |
| Mass Delete | Audit-log deletions by one actor | Timeout |
| Webhook Guard | Webhooks created outside the whitelist | Delete the webhook |
| Bot Guard | Bots added outside the whitelist | Kick the bot |

AutoMod runs twice. Onyx Core's own engine reads every message for the instant verdict, and the same settings are pushed to Discord's native AutoMod rules (`/onyx automod`, or the Sync button in the dashboard), so filtering keeps working at Discord's scale, including its explicit-content presets.

The bot is deliberately least-privilege: the permissions it asks for are exactly the ones the modules use, with no Administrator.

## Systems

Protection is half the bot. The other half is the things a server runs on every day, each with its own dashboard page and its own commands.

| System | What it does |
| --- | --- |
| Activation | One verify panel, one click or a code, roles stripped until the member proves they are human |
| Economy | Its own currency with daily streaks, work, chat and voice pay, a leaderboard and a shop that grants roles |
| Moderation | Ban, kick, timeout, warn, purge, slowmode, lock and unlock, plus `/say` and `/announce` |
| Tickets | A panel that opens a private room per member, with claim, close, transcripts and a rating |
| Giveaways | Prize draws with entry buttons, a live countdown and a reroll |
| Voice | A hub channel that spawns a temporary room per member, with lock, rename, limit and a control panel |
| Music | Lavalink playback with queue, loop, skip and per-server volume |
| AI | Each server's own free Gemini key, encrypted at rest, with a daily cap and a plain answer when the key is missing |
| Utility | An auto-line for one channel, a summon with a cooldown and a per-call cap, and away messages |
| Broadcast | One message to every server the operator's own bot token can reach, with a skip list, a delay between sends and a run log |

Every key a server hands over (Gemini, a broadcast bot token) is sealed with AES-256-GCM before it touches disk. Nothing is sent anywhere except to the service that key belongs to.

## The card

Paste the dashboard link in a channel and it unfurls as a card: the banner, what the bot does, the dashboard and an add-to-server button. No bot needed for the card itself, it is a Discord component embed served by the site, so the banner and the buttons are built from the host the site is actually served on.

<img src="docs/img/discord-card.png" alt="The link preview" width="420">

Inside Discord, `/onyx panel` posts the same thing as a Components V2 card with live numbers: modules armed, protection score, threats blocked in the last 24 hours and open cases.

## Dashboard

Discord OAuth2 login, limited to accounts with Manage Server, plus the operator IDs in `OWNER_IDS`.

![Modules](docs/img/modules.jpg)

- **Overview**: 24h threat count, protection score, live activity stream over SSE, attack surface, recent cases
- **Systems**: one page each for Activation, Economy, Moderation, Tickets, Giveaways, Voice, Music, AI, Utility and Broadcast, in the same layout
- **Modules**: thresholds and punishments per module, dry run lab to fire a scripted attack at the live engine
- **AutoMod**: every content filter, the bad-word list, phishing domains, allowlist
- **Cases**: filters, search, case drawer, resolve
- **Whitelist**: accounts exempt from punishment (the owner always is)
- **Settings**: log channel, default punishment, escalation, language
- **Admin**: every server the bot is in, protection score, kill switch per server, runtime health, operator log

![AutoMod](docs/img/automod.jpg)

Arabic and English are both first class: the whole dashboard mirrors to RTL, and the bot's cards and command descriptions follow the server's language.

<img src="docs/img/mobile.png" alt="Mobile" width="300">

## Stack

- Node 20+, TypeScript 5.7 in strict mode, discord.js 14, Express 4, EJS
- Storage: one JSON file in `DATA_DIR`, written atomically. No database to run
- Frontend: server-rendered EJS and one small TypeScript module. Animations are transform and opacity only, and respect `prefers-reduced-motion`
- Sessions: `express-session` with a small file store

## Run it locally

```bash
npm install
cp .env.example .env      # fill in DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, OWNER_IDS
npm run build
npm start
```

The dashboard is on `http://localhost:4020` (`PORT` and `BASE_URL` in `.env`).

To look around without a Discord application, run the demo dataset:

```bash
npm run demo
```

## Discord setup

1. Create the application in the [Developer Portal](https://discord.com/developers/applications), add a bot, copy its token.
2. OAuth2, redirect URL: `${BASE_URL}/auth/callback`.
3. Invite the bot with: Manage Server, Manage Roles, Manage Channels, Manage Webhooks, Manage Messages, Kick Members, Ban Members, Moderate Members, View Audit Log, View Channels, Read Message History, Send Messages, Embed Links.
4. Enable the **Server Members** and **Message Content** privileged intents. Without them anti-raid and AutoMod are blind, and the dashboard says so.
5. In the server: `/onyx setup log_channel:#mod-log`, then `/onyx whitelist add` for the staff you trust.

## Commands

| Command | What it does |
| --- | --- |
| `/onyx panel` | Post the live protection card |
| `/onyx status` | Modules armed, score, recent activity |
| `/onyx module` | Turn a module on or off, set its punishment |
| `/onyx automod` | Sync the AutoMod settings to Discord's native rules |
| `/onyx whitelist add\|remove\|list` | Accounts the bot never punishes |
| `/onyx cases`, `/onyx case` | Recent cases, or one case in full |
| `/onyx lockdown` | Raise verification and clear invites |
| `/onyx setlang` | Switch the server's language |
| `/onyx setup` | Log channel and first-run steps |
| `/activation` | Post the verify panel |
| `/economy` | Balance, daily, work, top, shop |
| `/profile`, `/top` | One member's card, or the leaderboard |
| `/ticket` | Support rooms |
| `/giveaway` | Prize draws |
| `/voice` | Control your temporary room |
| `/music` | Playback |
| `/afk [reason]` | Mark yourself away; the same command takes it off |
| `/summon users:@name` | Pull up to three members into your voice channel |
| `/say`, `/announce` | Speak as the bot, plain or as a card |

## Environment

| Variable | Default | What it is |
| --- | --- | --- |
| `DISCORD_TOKEN` | - | Bot token |
| `DISCORD_CLIENT_ID` | - | Application ID, also used for the invite link |
| `DISCORD_CLIENT_SECRET` | - | OAuth2 secret |
| `OWNER_IDS` | - | Comma-separated user IDs that get the admin panel |
| `PORT` | `4020` | Dashboard port |
| `BASE_URL` | `http://localhost:4020` | Public URL, used for OAuth redirects and the card |
| `SESSION_SECRET` | - | Signs the session cookie |
| `DATA_DIR` | `./data` | Where the JSON store lives |
| `DEFAULT_LANG` | `en` | Language for new servers: `en` or `ar` |
| `ONYX_DEMO` | `0` | `1` runs the seeded demo dataset, no gateway |
| `LAVALINK_NODES` | - | Music nodes: `name\|host:port\|password\|secure`, comma-separated. Empty means music stays offline and nothing else changes |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error` |

## Music

Music is the one part that needs a service of its own. `deploy/lavalink/` installs Lavalink 4.3.0 with one command, either way you prefer:

```bash
cd deploy/lavalink && docker compose up -d          # Docker
sudo bash deploy/lavalink/install.sh                # or systemd, no Docker
```

Then put the node it prints into `.env`:

```
LAVALINK_NODES=local|127.0.0.1:2333|youshallnotpass|false
```

The Music page shows the node as soon as it connects. A node that connects but never advances playback is a node problem, not a bot problem; keep a second node in the list if you want a fallback. See [deploy/lavalink/README.md](deploy/lavalink/README.md).

## Deploy

`deploy/` has a one-shot installer for Debian or Ubuntu with nginx, systemd and a Let's Encrypt certificate, plus the unit file and the nginx block it uses. See [deploy/README.md](deploy/README.md).

```bash
DOMAIN=onyx.example.com bash deploy/install.sh
```

## Development

```bash
npm run dev        # tsx watch
npm run typecheck  # both TypeScript projects, no emit
npm test           # engine and store tests
npm run shots      # dashboard screenshots against a running instance
```

```
src/
  core/
    protection/    engine, scenarios, native AutoMod
    commands/      slash commands and panel buttons
    ui/            cards and embeds
    client.ts      gateway wiring
    executor.ts    punishments, rollbacks, logging
  db/store.ts      JSON store: guilds, cases, activity, operator log
  web/
    server.ts      Express app, OAuth, dashboard routes, API, SSE
    banner.ts      the card banner, drawn per request
    views/         EJS pages and partials
    client/        dashboard TypeScript, compiled to public/js
test/
```

## Limits, stated plainly

- Channel and role deletions cannot be restored without a backup. Onyx Core reverses bans issued by a punished account and records everything else.
- Native AutoMod rules need Manage Server. The sync reports exactly what Discord rejected when a permission is missing.
- One JSON file is right for one server or a handful. Past that, the store wants a real database.
- The bot cannot act on anyone above its own highest role, or on the server owner.
- Music depends on the node's voice path. Some public nodes accept a connection and then never advance a track; the bot reports that instead of pretending to play.
- A broadcast cannot be recalled once a server has it. The delay between sends keeps the token under Discord's rate limits, which is why a long list takes minutes.

## License

MIT, see [LICENSE](LICENSE).

© 2026 Mohamed — Onyx Core
