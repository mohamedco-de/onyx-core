import { scoped } from '../logger';
import type { AiConfig } from './types';

const log = scoped('ai');

export const MODELS = ['gemini-2.0-flash', 'gemini-2.0-flash-lite', 'gemini-1.5-flash', 'gemini-1.5-pro'] as const;

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

export interface AiReply {
  ok: boolean;
  text: string;
  /** plain, human message when the key is missing, wrong or over quota */
  note?: string;
}

/** One call to the guild's own key. Nothing is shared and nothing is billed to us. */
export async function ask(ai: AiConfig, key: string, prompt: string, system?: string): Promise<AiReply> {
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    generationConfig: { temperature: 0.6, maxOutputTokens: 512 },
  };
  try {
    const res = await fetch(`${ENDPOINT}/${encodeURIComponent(ai.model)}:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (!responseOk(res.status)) return { ok: false, text: '', note: describe(res.status) };
    const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('').trim() ?? '';
    return text ? { ok: true, text } : { ok: false, text: '', note: 'The model returned an empty answer.' };
  } catch (error) {
    log.warn('gemini call failed', { error: String(error) });
    return { ok: false, text: '', note: 'Could not reach Gemini. Check the key and try again.' };
  }
}

/** Cheap validation used by the dashboard's Test button. */
export async function testKey(model: string, key: string): Promise<{ ok: boolean; note: string }> {
  try {
    const res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply with the single word: ok' }] }], generationConfig: { maxOutputTokens: 8 } }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!responseOk(res.status)) return { ok: false, note: describe(res.status) };
    return { ok: true, note: 'Key works.' };
  } catch (error) {
    return { ok: false, note: `Could not reach Gemini: ${String(error).slice(0, 90)}` };
  }
}

const responseOk = (status: number): boolean => status >= 200 && status < 300;

function describe(status: number): string {
  if (status === 400) return 'That key was rejected by Google. Check it was copied whole.';
  if (status === 403) return 'This key is not allowed to use the Gemini API. Enable the API on that key.';
  if (status === 429) return 'The key hit its free quota for now. Wait a bit or use another key.';
  if (status === 404) return 'That model is not available on this key. Pick another model.';
  return `Gemini answered with ${status}.`;
}

/** Daily counter so one server cannot burn the operator's quota in an hour. */
export function guard(ai: AiConfig, today: string): { allowed: boolean; remaining: number } {
  const used = ai.usedDay === today ? ai.used : 0;
  const remaining = Math.max(0, ai.dailyLimit - used);
  return { allowed: remaining > 0, remaining };
}
