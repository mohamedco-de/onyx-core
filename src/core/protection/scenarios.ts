import type { CaseRecord, EngineEventMeta, EngineEventType } from '../../types';
import type { Store } from '../../db/store';
import { ProtectionEngine } from './engine';

export interface ScenarioStep {
  type: EngineEventType;
  actor: keyof typeof ACTORS;
  target: string;
  meta?: EngineEventMeta;
}

export interface Scenario {
  label: string;
  description: string;
  steps: ScenarioStep[];
}

export interface ScenarioResult {
  scenario: string;
  label: string;
  steps: number;
  decisions: ReturnType<ProtectionEngine['evaluate']>;
  cases: CaseRecord[];
}

export const ACTORS = {
  nuker: { id: '312905774418231296', tag: 'vex.control' },
  raider: { id: '984510221183746051', tag: 'join_wave_04' },
  spammer: { id: '771204559308177410', tag: 'promo.nexus' },
  insider: { id: '440918237751328801', tag: 'mod.alex' },
} as const;

export const SCENARIOS: Record<string, Scenario> = {
  nuke: {
    label: 'Compromised admin nukes channels',
    description: 'A staff account deletes channels in a loop. Anti-nuke should ban on the 4th deletion and flag the burst pattern.',
    steps: [
      { type: 'channelDelete', actor: 'nuker', target: 'general' },
      { type: 'channelDelete', actor: 'nuker', target: 'announcements' },
      { type: 'channelDelete', actor: 'nuker', target: 'support' },
      { type: 'channelDelete', actor: 'nuker', target: 'media' },
      { type: 'roleDelete', actor: 'nuker', target: 'Member' },
    ],
  },
  raid: {
    label: 'Join wave with fresh accounts',
    description: 'Twelve accounts created days ago join within seconds. Anti-raid should engage lockdown and remove the wave.',
    steps: Array.from({ length: 12 }, (_, i) => ({
      type: 'memberJoin' as EngineEventType,
      actor: 'raider' as const,
      target: `raider_${i + 1}`,
      meta: { accountAgeDays: 1 + (i % 3) },
    })),
  },
  spam: {
    label: 'Invite spam burst',
    description: 'One account posts the same invite and pings a dozen members. Anti-spam should time it out.',
    steps: Array.from({ length: 7 }, () => ({
      type: 'message' as EngineEventType,
      actor: 'spammer' as const,
      target: 'channel:general',
      meta: { content: 'free nitro discord.gg/claim-fast @everyone @here', mentions: 7 },
    })),
  },
  webhook: {
    label: 'Rogue webhook creation',
    description: 'A member without the whitelist creates a webhook to push scam links. Webhook guard should delete it.',
    steps: [
      {
        type: 'webhookCreate',
        actor: 'insider',
        target: 'hook_9921',
        meta: { webhookId: 'hook_9921', name: 'alerts', channelName: 'general' },
      },
    ],
  },
  content: {
    label: 'Phishing and content filter',
    description: 'A scam link and a caps blast hit #general. AutoMod should delete both and time out the sender.',
    steps: [
      {
        type: 'message',
        actor: 'spammer',
        target: 'channel:general',
        meta: { content: 'FREE NITRO https://discord-gift.ru/claim limited time', mentions: 0 },
      },
      {
        type: 'message',
        actor: 'insider',
        target: 'channel:general',
        meta: { content: 'THIS SERVER IS OFFICIALLY DEAD AND NOBODY IS DOING ANYTHING ABOUT IT', mentions: 0 },
      },
    ],
  },
  massdelete: {
    label: 'Channel purge by a member',
    description: 'Nine audit-log deletions from one account in under twenty seconds. Mass-delete should intervene.',
    steps: Array.from({ length: 9 }, (_, i) => ({
      type: 'messageDelete' as EngineEventType,
      actor: 'insider' as const,
      target: `msg_${i}`,
      meta: { channelId: 'general' },
    })),
  },
};

export function runScenario(
  store: Store,
  guildId: string,
  key: string,
  options: { now?: () => number } = {},
): ScenarioResult {
  const scenario = SCENARIOS[key];
  if (!scenario) throw new Error(`unknown scenario: ${key}`);
  const engine = new ProtectionEngine({ store, now: options.now });
  const decisions: ScenarioResult['decisions'] = [];
  const cases: CaseRecord[] = [];

  for (const step of scenario.steps) {
    const actor = ACTORS[step.actor];
    const results = engine.evaluate({
      guildId,
      type: step.type,
      actorId: actor.id,
      actorTag: actor.tag,
      targetId: step.target,
      selfId: 'onyx-self',
      meta: step.meta ?? {},
    });
    for (const decision of results) {
      decision.meta = { ...decision.meta, actorId: actor.id, targetId: step.target };
      const record = store.addCase({
        guildId,
        module: decision.module,
        severity: decision.severity,
        title: decision.title,
        detail: decision.detail,
        actorId: actor.id,
        actorTag: actor.tag,
        targetId: step.target,
        action: decision.action,
        status: 'open',
        dryRun: true,
        evidence: [...decision.evidence, { label: 'Mode', value: 'dry run' }],
      });
      decisions.push(decision);
      cases.push(record);
      store.addEvent({
        guildId,
        level: decision.severity === 'critical' ? 'critical' : 'warn',
        module: decision.module,
        message: `Dry run — ${decision.title}: ${decision.detail}`,
        meta: { caseId: record.id, dryRun: true },
      });
    }
  }

  return { scenario: key, label: scenario.label, steps: scenario.steps.length, decisions, cases };
}
