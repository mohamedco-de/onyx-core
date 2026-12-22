# Onyx Core systems build — state

Phases 1-4 are coded, typechecked and rendering in the dashboard (demo mode).
Not deployed. Live Discord behaviour is unproven until it runs in a guild.

## What exists
- src/systems/*: activation, economy (+profile/top), moderation, utility (say/announce),
  info, fun, tickets, giveaways, voice, music, lang (bilingual strings), cards (UI), commands (surface + dispatch).
- src/db/systems.ts: separate store (data/systems.json) for activation/economy/tickets/giveaways/voice/music,
  member profiles, warnings. Protection store untouched.
- src/core/client.ts: routes chat input / buttons / modals to the systems layer; join gate, chat rewards,
  voice rewards tick, giveaway loop, music start.
- Dashboard: /app/:guild/{activation,economy,moderation,tickets,giveaways,voice,music} + settings API
  POST /api/guilds/:id/systems and /systems/action. Demo seed in src/web/demo.ts (seedSystems).
- scripts/screens-run.ts boots the demo server and screenshots every page (SHOT_DIR).

## Verify
cd /workspace/onyx-core && npx tsc -p tsconfig.json --noEmit && npm run build && npm test
SHOT_DIR=/downloads/onyx-shots npx tsx scripts/screens-run.ts

## Open
- Deploy: no usable SSH route (vault secret not readable). Needs the owner's go + access.
- Music: LAVALINK_NODES env (name|host:port|password); otherwise /music says engine offline.
- Tickets log channel shows a raw id on the moderation page; cosmetic.
