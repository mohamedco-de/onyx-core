import fs from 'node:fs';
import path from 'node:path';
import session from 'express-session';

interface StoredSession {
  data: session.SessionData;
  touched: number;
}

/** Small JSON-backed session store: survives restarts, no native deps. */
export class FileStore extends session.Store {
  private readonly file: string;
  private readonly ttlMs: number;
  private sessions: Record<string, StoredSession>;

  constructor(file: string, options: { ttlMs?: number } = {}) {
    super();
    this.file = file;
    this.ttlMs = options.ttlMs ?? 7 * 24 * 60 * 60 * 1000;
    this.sessions = {};
    fs.mkdirSync(path.dirname(file), { recursive: true });
    try {
      this.sessions = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, StoredSession>;
    } catch {
      this.sessions = {};
    }
    const timer = setInterval(() => this.prune(), 60 * 60 * 1000);
    timer.unref?.();
  }

  private persist(): void {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.sessions));
    fs.renameSync(tmp, this.file);
  }

  prune(): void {
    const now = Date.now();
    let changed = false;
    for (const [sid, entry] of Object.entries(this.sessions)) {
      if (!entry || now - entry.touched > this.ttlMs) {
        delete this.sessions[sid];
        changed = true;
      }
    }
    if (changed) this.persist();
  }

  override get(sid: string, callback: (err: unknown, session?: session.SessionData | null) => void): void {
    const entry = this.sessions[sid];
    if (!entry) return callback(null, null);
    if (Date.now() - entry.touched > this.ttlMs) {
      delete this.sessions[sid];
      this.persist();
      return callback(null, null);
    }
    return callback(null, entry.data);
  }

  override set(sid: string, data: session.SessionData, callback?: (err?: unknown) => void): void {
    this.sessions[sid] = { data, touched: Date.now() };
    this.persist();
    callback?.();
  }

  override destroy(sid: string, callback?: (err?: unknown) => void): void {
    delete this.sessions[sid];
    this.persist();
    callback?.();
  }

  override touch(sid: string, data: session.SessionData, callback?: (err?: unknown) => void): void {
    const entry = this.sessions[sid];
    if (entry) {
      entry.touched = Date.now();
      entry.data = data;
      this.persist();
    }
    callback?.();
  }
}
