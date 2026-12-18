import type { LogLevel } from './types';

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[(process.env.LOG_LEVEL as LogLevel) ?? 'info'] ?? LEVELS.info;

export interface LogEntry {
  ts: string;
  level: LogLevel;
  scope: string;
  message: string;
  meta: unknown;
}

const ring: LogEntry[] = [];
const RING_MAX = 400;

const stamp = (): string => new Date().toISOString().slice(11, 19);

function push(level: LogLevel, scope: string, message: string, meta?: unknown): void {
  const entry: LogEntry = { ts: new Date().toISOString(), level, scope, message, meta: meta ?? null };
  ring.push(entry);
  if (ring.length > RING_MAX) ring.shift();
  if (LEVELS[level] < threshold) return;
  const line = `${stamp()} ${level.toUpperCase().padEnd(5)} [${scope}] ${message}`;
  if (level === 'error') console.error(line, meta ?? '');
  else if (level === 'warn') console.warn(line, meta ?? '');
  else console.log(line, meta ?? '');
}

export interface ScopedLogger {
  debug(message: string, meta?: unknown): void;
  info(message: string, meta?: unknown): void;
  warn(message: string, meta?: unknown): void;
  error(message: string, meta?: unknown): void;
}

export function scoped(scope: string): ScopedLogger {
  return {
    debug: (message, meta) => push('debug', scope, message, meta),
    info: (message, meta) => push('info', scope, message, meta),
    warn: (message, meta) => push('warn', scope, message, meta),
    error: (message, meta) => push('error', scope, message, meta),
  };
}

export const recent = (): LogEntry[] => ring.slice(-120);
