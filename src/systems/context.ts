import type { Client } from 'discord.js';
import type { Store } from '../db/store';
import type { SystemsStore } from '../db/systems';
import type { Executor } from '../core/executor';

export interface SystemsContext {
  client: Client;
  store: Store;
  systems: SystemsStore;
  executor: Executor;
}
