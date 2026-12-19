import './setup-env';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { Store } from '../src/db/store';
import { ProtectionEngine, isPhishing } from '../src/core/protection/engine';
import { runScenario } from '../src/core/protection/scenarios';
import type { EngineEvent, EngineEventType } from '../src/types';

const tmpFile = (name: string): string => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'onyx-test-')), name);

const GUILD = '100000000000000001';
const OWNER = '100000000000000002';
const BAD = '100000000000000003';

function makeStore(): Store {
  const store = new Store(tmpFile('store.json'));
  store.ensureGuild(GUILD, { name: 'Test', ownerId: OWNER, memberCount: 100, locale: 'en' });
  return store;
}

function event(type: EngineEventType, overrides: Partial<EngineEvent> = {}): EngineEvent {
  return { guildId: GUILD, type, actorId: BAD, actorTag: 'bad.actor', selfId: 'bot', ...overrides };
}

describe('anti-nuke', () => {
  it('bans on the fourth channel deletion inside the window', () => {
    const store = makeStore();
    const engine = new ProtectionEngine({ store });
    const decisions = [1, 2, 3, 4].map(() => engine.evaluate(event('channelDelete')));
    assert.equal(decisions[0]?.length, 0);
    assert.equal(decisions[2]?.length, 0);
    assert.equal(decisions[3]?.length, 1);
    assert.equal(decisions[3]?.[0]?.module, 'antinuke');
    assert.equal(decisions[3]?.[0]?.action, 'ban');
  });

  it('never punishes the owner or a whitelisted account', () => {
    const store = makeStore();
    const engine = new ProtectionEngine({ store });
    store.addWhitelist(GUILD, { userId: '100000000000000004', tag: 'trusted', addedBy: 'test' });
    const punished = [];
    for (let i = 0; i < 6; i += 1) {
      punished.push(...engine.evaluate(event('roleDelete', { actorId: OWNER, actorTag: 'owner' })));
      punished.push(...engine.evaluate(event('roleDelete', { actorId: '100000000000000004', actorTag: 'trusted' })));
    }
    assert.ok(punished.every((decision) => decision.action === 'alert'), 'whitelisted actors must never be punished');
  });

  it('logs a whitelisted spike without punishing', () => {
    const store = makeStore();
    const engine = new ProtectionEngine({ store });
    let last = engine.evaluate(event('channelDelete', { actorId: OWNER }));
    for (let i = 0; i < 3; i += 1) last = engine.evaluate(event('channelDelete', { actorId: OWNER }));
    assert.equal(last[0]?.action, 'alert');
    assert.equal(last[0]?.severity, 'low');
  });
});

describe('anti-raid', () => {
  it('engages lockdown once a join wave crosses the threshold', () => {
    const store = makeStore();
    const engine = new ProtectionEngine({ store });
    const decisions = [];
    for (let i = 0; i < 12; i += 1) {
      decisions.push(...engine.evaluate(event('memberJoin', { actorId: `1000000000000000${10 + i}`, meta: { accountAgeDays: 30 } })));
    }
    const lockdowns = decisions.filter((decision) => decision.action === 'lockdown');
    assert.equal(lockdowns.length, 1);
    assert.equal(lockdowns[0]?.severity, 'critical');
    assert.ok(decisions.every((decision) => ['lockdown', 'kick'].includes(decision.action)));
  });

  it('removes joins that arrive during the raid window', () => {
    const store = makeStore();
    const engine = new ProtectionEngine({ store });
    for (let i = 0; i < 10; i += 1) {
      engine.evaluate(event('memberJoin', { actorId: `1000000000000001${i}`, meta: { accountAgeDays: 30 } }));
    }
    const next = engine.evaluate(event('memberJoin', { actorId: '100000000000000199', meta: { accountAgeDays: 30 } }));
    assert.equal(next[0]?.action, 'kick');
    assert.equal(next[0]?.title, 'Raid join removed');
  });
});

describe('anti-spam', () => {
  it('times out a member past the message rate', () => {
    const store = makeStore();
    const engine = new ProtectionEngine({ store });
    const decisions = [];
    for (let i = 0; i < 8; i += 1) {
      decisions.push(...engine.evaluate(event('message', { meta: { content: `message ${i}`, mentions: 0 } })));
    }
    assert.equal(decisions.length, 1);
    assert.equal(decisions[0]?.module, 'antispam');
    assert.equal(decisions[0]?.action, 'timeout');
  });

  it('only punishes once per minute per module', () => {
    const store = makeStore();
    const engine = new ProtectionEngine({ store });
    const first = engine.evaluate(event('message', { meta: { content: 'a', mentions: 9 } }));
    const second = engine.evaluate(event('message', { meta: { content: 'b', mentions: 9 } }));
    assert.equal(first.length, 1);
    assert.equal(second.length, 0);
  });
});

describe('automod', () => {
  it('blocks phishing links with a critical verdict', () => {
    const store = makeStore();
    store.upsertGuild(GUILD, { modules: { automod: { filters: { phishing: { enabled: true, action: 'timeout', domains: [] } } } } });
    const engine = new ProtectionEngine({ store });
    const decisions = engine.evaluate(event('message', { meta: { content: 'free nitro discord-gift.ru/claim', mentions: 0 } }));
    assert.equal(decisions[0]?.module, 'automod');
    assert.equal(decisions[0]?.severity, 'critical');
    assert.equal(decisions[0]?.action, 'timeout');
  });

  it('deletes all-caps messages above the configured length', () => {
    const store = makeStore();
    const engine = new ProtectionEngine({ store });
    const decisions = engine.evaluate(event('message', { meta: { content: 'THIS IS A VERY LOUD MESSAGE', mentions: 0 } }));
    assert.equal(decisions[0]?.action, 'delete-message');
    assert.match(decisions[0]?.detail ?? '', /caps/);
  });

  it('deletes emoji floods and leaves normal messages alone', () => {
    const store = makeStore();
    const engine = new ProtectionEngine({ store });
    assert.equal(engine.evaluate(event('message', { meta: { content: '😀😀😀😀😀😀😀😀😀😀', mentions: 0 } })).length, 1);
    assert.deepEqual(engine.evaluate(event('message', { meta: { content: 'shipping the build now', mentions: 0 } })), []);
  });

  it('matches bad words as whole words only', () => {
    const store = makeStore();
    store.upsertGuild(GUILD, { modules: { automod: { filters: { badwords: { enabled: true, words: ['spam'], action: 'delete' } } } } });
    const engine = new ProtectionEngine({ store });
    assert.equal(engine.evaluate(event('message', { meta: { content: 'this is spam', mentions: 0 } })).length, 1);
    assert.deepEqual(engine.evaluate(event('message', { meta: { content: 'spammer tools', mentions: 0 } })), []);
  });

  it('flags known phishing hosts', () => {
    assert.equal(isPhishing('discord-gift.ru'), true);
    assert.equal(isPhishing('bit.ly'), true);
    assert.equal(isPhishing('github.com'), false);
    assert.equal(isPhishing('discord.com'), false);
  });
});

describe('mass delete and guards', () => {
  it('intervenes when one actor purges a channel', () => {
    const store = makeStore();
    const engine = new ProtectionEngine({ store });
    let last = engine.evaluate(event('messageDelete'));
    for (let i = 0; i < 8; i += 1) last = engine.evaluate(event('messageDelete'));
    assert.equal(last[0]?.module, 'massdelete');
    assert.equal(last[0]?.action, 'timeout');
  });

  it('removes webhooks and bots added outside the whitelist', () => {
    const store = makeStore();
    const engine = new ProtectionEngine({ store });
    const hook = engine.evaluate(event('webhookCreate', { meta: { webhookId: 'w1', name: 'alerts' } }));
    assert.equal(hook[0]?.action, 'delete-webhook');
    const bot = engine.evaluate(event('memberJoin', { actorId: '100000000000000777', meta: { isBot: true, botTag: 'helper' } }));
    assert.ok(bot.some((decision) => decision.module === 'botguard'));
  });
});

describe('store', () => {
  it('keeps dry-run cases out of the 24h stats', () => {
    const store = makeStore();
    store.addCase({ guildId: GUILD, module: 'antinuke', title: 'real', action: 'ban' });
    store.addCase({ guildId: GUILD, module: 'antinuke', title: 'dry', action: 'ban', dryRun: true });
    const stats = store.stats(GUILD);
    assert.equal(stats.total, 1);
    assert.equal(stats.byModule.antinuke, 1);
  });

  it('resolves cases and removes whitelist entries', () => {
    const store = makeStore();
    const record = store.addCase({ guildId: GUILD, module: 'antispam', title: 'spam' });
    assert.equal(store.updateCase(record.id, { status: 'resolved' })?.status, 'resolved');
    store.addWhitelist(GUILD, { userId: '100000000000000005', tag: 'x' });
    assert.equal(store.removeWhitelist(GUILD, '100000000000000005').ok, true);
    assert.equal(store.isWhitelisted(GUILD, '100000000000000005'), false);
  });
});

describe('dry run scenarios', () => {
  it('produces a verdict for every shipped scenario', () => {
    const store = makeStore();
    const expected: Record<string, string> = {
      nuke: 'antinuke',
      raid: 'antiraid',
      spam: 'antispam',
      webhook: 'webhookguard',
      content: 'automod',
      massdelete: 'massdelete',
    };
    for (const [key, module] of Object.entries(expected)) {
      const result = runScenario(store, GUILD, key);
      assert.ok(result.decisions.length > 0, `${key} produced no verdict`);
      assert.ok(
        result.decisions.some((decision) => decision.module === module),
        `${key} did not hit ${module}`,
      );
      assert.ok(result.cases.every((record) => record.dryRun));
    }
  });
});
