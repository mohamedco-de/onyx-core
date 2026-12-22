import fs from 'node:fs';
import path from 'node:path';

import config from './config';
import { Store } from './db/store';
import { SystemsStore } from './db/systems';
import { bootBot, type BotHandle } from './core/client';
import { createServer } from './web/server';
import { seed, seedSystems } from './web/demo';
import { scoped } from './logger';
import type { SessionUser } from './types';

const log = scoped('boot');

fs.mkdirSync(config.dataDir, { recursive: true });

const store = new Store(path.join(config.dataDir, config.demo ? 'demo.json' : 'onyx.json'));
const systems = new SystemsStore(path.join(config.dataDir, config.demo ? 'demo-systems.json' : 'systems.json'));

let bot: BotHandle | null = null;
let demoUser: SessionUser | null = null;

if (config.demo) {
  demoUser = seed(store);
  seedSystems(systems);
  log.info('demo mode: seeded local dataset, Discord gateway skipped');
} else {
  bot = bootBot({ store, systems });
}

const app = createServer({ store, systems, bot, demoUser });

const server = app.listen(config.port, () => {
  log.info(`dashboard on ${config.baseUrl}`);
  log.info(`mode: ${config.demo ? 'demo' : 'live'} · data: ${config.dataDir}`);
});

function shutdown(signal: string): void {
  log.info(`${signal} received, shutting down`);
  store.close();
  systems.close();
  server.close(() => process.exit(0));
  bot?.client.destroy();
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
