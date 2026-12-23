import './setup-env';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { Store } from '../src/db/store';
import { SystemsStore } from '../src/db/systems';
import { handleVerifyModal } from '../src/systems/activation';
import type { SystemsContext } from '../src/systems/context';

const tmpFile = (name: string): string => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'onyx-verify-')), name);

const GUILD = '200000000000000001';
const MEMBER = '200000000000000002';
const ROLE = '200000000000000003';

/* A tiny Discord stand-in: one guild, one member, one role, and a recorder of
   whatever the bot answered. Enough to prove the gate's decisions without a
   gateway connection. */
function harness(options: { botTopRole: number; rolePosition: number; alreadyHasRole?: boolean }) {
  const store = new Store(tmpFile('store.json'));
  store.ensureGuild(GUILD, { name: 'Verify Test', ownerId: '1', memberCount: 2, locale: 'en' });
  const systems = new SystemsStore(tmpFile('systems.json'));
  systems.patchGuild(GUILD, {
    activation: { enabled: true, mode: 'code', code: 'ONYX-42', roleId: ROLE, channelId: '200000000000000009', maxAttempts: 3 },
  });

  const replies: string[] = [];
  const roles = new Set<string>(options.alreadyHasRole ? [ROLE] : []);
  const added: string[] = [];

  const member = {
    id: MEMBER,
    user: { id: MEMBER, tag: 'tester#0001' },
    roles: {
      cache: {
        has: (id: string) => roles.has(id),
        filter: () => ({ size: 0 }),
      },
      add: async (role: { id: string }) => {
        added.push(role.id);
        roles.add(role.id);
      },
      remove: async () => undefined,
      highest: { position: 1 },
    },
  };

  const guild = {
    id: GUILD,
    name: 'Verify Test',
    roles: { cache: { get: (id: string) => (id === ROLE ? { id: ROLE, position: options.rolePosition } : undefined) } },
    members: { me: { roles: { highest: { position: options.botTopRole } } }, fetch: async () => member },
    channels: { cache: { get: () => undefined } },
  };

  const ctx = { client: {}, store, systems, executor: {} } as unknown as SystemsContext;

  const submit = async (code: string): Promise<void> => {
    const interaction = {
      guild,
      user: member.user,
      fields: { getTextInputValue: () => code },
      deferred: false,
      replied: false,
      deferReply: async () => {
        (interaction as unknown as { deferred: boolean }).deferred = true;
      },
      reply: async (payload: { content?: string }) => {
        replies.push(String(payload?.content ?? ''));
      },
      editReply: async (payload: { content?: string }) => {
        replies.push(String(payload?.content ?? ''));
      },
      showModal: async () => undefined,
    };
    await handleVerifyModal(interaction as never, ctx);
  };

  return { store, systems, submit, replies, added, roles };
}

describe('verification gate', () => {
  it('grants the role on the right code', async () => {
    const h = harness({ botTopRole: 10, rolePosition: 5 });
    await h.submit('onyx-42');
    assert.deepEqual(h.added, [ROLE], 'the role is handed out once');
    assert.equal(h.systems.getProfile(GUILD, MEMBER)?.verified, true);
    const cases = h.store.listCases({ guildId: GUILD, limit: 10 }).rows;
    assert.equal(cases.length, 1, 'one case recorded');
    assert.equal(cases[0].action, 'verify');
  });

  it('counts a wrong code and locks after the limit', async () => {
    const h = harness({ botTopRole: 10, rolePosition: 5 });
    await h.submit('nope');
    await h.submit('nope');
    await h.submit('nope');
    assert.equal(h.systems.getProfile(GUILD, MEMBER)?.verifyFails, 3);
    assert.deepEqual(h.added, [], 'nothing granted');
    assert.match(h.replies[h.replies.length - 1], /too many|محاولات/i, 'the third wrong code hits the limit');

    await h.submit('ONYX-42');
    assert.deepEqual(h.added, [ROLE], 'the right code still works after the window message');
  });

  it('never hands out the role twice', async () => {
    const h = harness({ botTopRole: 10, rolePosition: 5, alreadyHasRole: true });
    await h.submit('ONYX-42');
    assert.deepEqual(h.added, [], 'no second add');
    assert.match(h.replies[h.replies.length - 1], /already/i);
  });

  it('refuses a role that sits above the bot', async () => {
    const h = harness({ botTopRole: 4, rolePosition: 9 });
    await h.submit('ONYX-42');
    assert.deepEqual(h.added, [], 'the bot cannot assign a higher role');
    assert.match(h.replies[h.replies.length - 1], /above/i);
  });
});
