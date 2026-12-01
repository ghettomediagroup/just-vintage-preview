/**
 * Fixed-window rate limits stored in D1 (`rate_limits` table).
 * checkout: 10 per IP per 10 minutes. lookup: 10 per IP per 10 minutes.
 * login: 5 failed sign-ins per IP per 15 minutes.
 */
import type { Env } from './env';

export const LIMITS = {
  checkout: { limit: 10, windowSec: 600, message: 'Too many orders from this connection. Please wait a few minutes and try again.' },
  lookup: { limit: 10, windowSec: 600, message: 'Too many lookups from this connection. Please wait a few minutes and try again.' },
  login: { limit: 5, windowSec: 900, message: 'Too many sign-in attempts. Please wait 15 minutes and try again.' },
} as const;

export type LimitKind = keyof typeof LIMITS;

export function clientIp(request: Request): string {
  const ip = (request.headers.get('cf-connecting-ip') ?? '').trim();
  return ip ? ip.slice(0, 64) : 'unknown';
}

function bucketFor(kind: LimitKind, ip: string, nowSec: number): { bucket: string; expiresAt: number } {
  const { windowSec } = LIMITS[kind];
  const window = Math.floor(nowSec / windowSec);
  return { bucket: `${kind}:${ip}:${window}`, expiresAt: (window + 1) * windowSec };
}

/** Deletes expired buckets now and then, in the background. */
function cleanupSometimes(env: Env, ctx: ExecutionContext, nowSec: number): void {
  if (Math.random() >= 0.1) return;
  ctx.waitUntil(
    env.DB.prepare('DELETE FROM rate_limits WHERE expires_at < ?')
      .bind(nowSec)
      .run()
      .then(
        () => undefined,
        (err: unknown) => console.error('rate limit cleanup failed', err),
      ),
  );
}

/** Counts one attempt. Returns false when the caller is over the limit. */
export async function consume(env: Env, ctx: ExecutionContext, kind: LimitKind, ip: string): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const { bucket, expiresAt } = bucketFor(kind, ip, now);
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (bucket, count, expires_at) VALUES (?1, 1, ?2)
     ON CONFLICT(bucket) DO UPDATE SET count = count + 1
     RETURNING count`,
  )
    .bind(bucket, expiresAt)
    .first<{ count: number }>();
  cleanupSometimes(env, ctx, now);
  return (row?.count ?? 1) <= LIMITS[kind].limit;
}

/** True when the caller has already used up the limit (does not count an attempt). */
export async function isLimited(env: Env, kind: LimitKind, ip: string): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const { bucket } = bucketFor(kind, ip, now);
  const row = await env.DB.prepare('SELECT count FROM rate_limits WHERE bucket = ? AND expires_at > ?')
    .bind(bucket, now)
    .first<{ count: number }>();
  return (row?.count ?? 0) >= LIMITS[kind].limit;
}
