import fs from 'node:fs';
import path from 'node:path';

import config from './config';
import { Store } from './db/store';
import { bootBot, type BotHandle } from './core/client';
import { createServer } from './web/server';
import { seed } from './web/demo';
import { scoped } from './logger';
import type { SessionUser } from './types';

const log = scoped('boot');

fs.mkdirSync(config.dataDir, { recursive: true });

const store = new Store(path.join(config.dataDir, config.demo ? 'demo.json' : 'onyx.json'));

let bot: BotHandle | null = null;
let demoUser: SessionUser | null = null;

if (config.demo) {
  demoUser = seed(store);
  log.info('demo mode: seeded local dataset, Discord gateway skipped');
} else {
  bot = bootBot({ store });
}

const app = createServer({ store, bot, demoUser });

const server = app.listen(config.port, () => {
  log.info(`dashboard on ${config.baseUrl}`);
  log.info(`mode: ${config.demo ? 'demo' : 'live'} · data: ${config.dataDir}`);
});

function shutdown(signal: string): void {
  log.info(`${signal} received, shutting down`);
  store.close();
  server.close(() => process.exit(0));
  bot?.client.destroy();
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
