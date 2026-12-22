import crypto from 'node:crypto';
import config from '../config';

/** Keys live encrypted at rest: the operator's Gemini key must never sit in a
 *  JSON file, a log line or a git diff in plain text. */
const derivedKey = (): Buffer => crypto.scryptSync(config.sessionSecret, 'onyx-ai-key', 32);

export function seal(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', derivedKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('base64'), tag.toString('base64'), encrypted.toString('base64')].join('.');
}

export function open(sealed: string): string | null {
  try {
    const [ivPart, tagPart, dataPart] = sealed.split('.');
    if (!ivPart || !tagPart || !dataPart) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', derivedKey(), Buffer.from(ivPart, 'base64'));
    decipher.setAuthTag(Buffer.from(tagPart, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export const hint = (plain: string): string => (plain.length <= 4 ? '••••' : `••••${plain.slice(-4)}`);
