/**
 * Order ids, order tokens, timestamps and constant-time comparison.
 */

/** No 0/O/1/I so an order number can be read out over the phone. 32 symbols, so no modulo bias. */
const ORDER_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export const ORDER_ID_RE = /^JV-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/;
export const TOKEN_RE = /^[0-9a-f]{32}$/;

export function newOrderId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let out = 'JV-';
  for (const b of bytes) out += ORDER_ALPHABET[b % ORDER_ALPHABET.length];
  return out;
}

/** 32 random hex characters (128 bits). */
export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** ISO timestamp with milliseconds, e.g. 2026-12-01T18:04:05.123Z. Sorts as text. */
export function nowIso(): string {
  return new Date().toISOString();
}

const encoder = new TextEncoder();

/**
 * Constant-time string comparison. Both sides are hashed first so neither the content nor the
 * length of the secret leaks through timing.
 */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);
  return crypto.subtle.timingSafeEqual(ha, hb);
}
