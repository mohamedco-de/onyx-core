import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';

/** Response hardening, written for what this app actually loads: same-origin
 *  scripts/styles (a few inline bootstraps), Discord avatars, YouTube artwork. */
export function securityHeaders(https: boolean) {
  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self' https://discord.com",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://cdn.discordapp.com https://i.ytimg.com https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
  ].join('; ');

  return (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    if (https) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    if (req.path.startsWith('/app') || req.path.startsWith('/auth') || req.path.startsWith('/api')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  };
}

/** CSRF defence for state-changing requests: browsers send Origin on cross-site
 *  POSTs, so a mismatch means the request did not come from us. */
export function sameOriginGuard(baseUrl: string) {
  const allowed = new Set<string>();
  try {
    allowed.add(new URL(baseUrl).origin);
  } catch {
    /* relative baseUrl in dev: the Sec-Fetch-Site check still applies */
  }
  return (req: Request, res: Response, next: NextFunction): void => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const site = req.get('sec-fetch-site');
    if (site && site !== 'same-origin' && site !== 'none') {
      res.status(403).json({ error: 'cross-site request blocked' });
      return;
    }
    const origin = req.get('origin');
    if (origin) {
      let ok = allowed.has(origin);
      if (!ok) {
        try {
          ok = new URL(origin).host === req.get('host');
        } catch {
          ok = false;
        }
      }
      if (!ok) {
        res.status(403).json({ error: 'cross-site request blocked' });
        return;
      }
    }
    next();
  };
}

interface Bucket {
  count: number;
  reset: number;
}

/** Fixed-window limiter; one process, so no shared store needed. */
export function rateLimit(options: { windowMs: number; max: number; key?: (req: Request) => string }) {
  const buckets = new Map<string, Bucket>();
  const { windowMs, max } = options;
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) if (bucket.reset <= now) buckets.delete(key);
  }, Math.max(windowMs, 60_000));
  timer.unref?.();

  return (req: Request, res: Response, next: NextFunction): void => {
    const key = options.key ? options.key(req) : (req.session as { user?: { id: string } } | undefined)?.user?.id ?? req.ip ?? 'anon';
    const now = Date.now();
    const bucket = buckets.get(key) ?? { count: 0, reset: now + windowMs };
    if (bucket.reset <= now) {
      bucket.count = 0;
      bucket.reset = now + windowMs;
    }
    bucket.count += 1;
    buckets.set(key, bucket);
    if (bucket.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.reset - now) / 1000)));
      res.status(429).json({ error: 'too many requests, slow down' });
      return;
    }
    next();
  };
}

export const pkcePair = (): { verifier: string; challenge: string } => {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
};
