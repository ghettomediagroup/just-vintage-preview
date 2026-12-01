/**
 * Admin session: cookie `jv_admin=<expiry>.<hmac>`, HttpOnly, Secure, SameSite=Strict,
 * Path=/api/admin, 12 hours. The HMAC (SESSION_SECRET) covers the expiry and a hash of the
 * admin password, so changing the password signs everyone out.
 */
import type { Env } from './env';
import { HttpError, errorJson, isRecord, json, readJson } from './http';
import { safeEqual } from './ids';
import { LIMITS, clientIp, consume, isLimited } from './rateLimit';

export const COOKIE_NAME = 'jv_admin';
const TTL_SEC = 12 * 3600;
const encoder = new TextEncoder();

export function adminConfigured(env: Env): boolean {
  return Boolean(env.ADMIN_PASSWORD && env.SESSION_SECRET);
}

function b64url(bytes: ArrayBuffer): string {
  let bin = '';
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(value: string): Uint8Array {
  const bin = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function signingInput(env: Env, expiry: number): Promise<Uint8Array> {
  const pw = await crypto.subtle.digest('SHA-256', encoder.encode(env.ADMIN_PASSWORD ?? ''));
  return encoder.encode(`${COOKIE_NAME}:v1:${expiry}:${b64url(pw)}`);
}

async function hmacKey(env: Env): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', encoder.encode(env.SESSION_SECRET ?? ''), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);
}

async function cookieValue(env: Env): Promise<string> {
  const expiry = Math.floor(Date.now() / 1000) + TTL_SEC;
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), await signingInput(env, expiry));
  return `${expiry}.${b64url(sig)}`;
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

/** Verifies the admin cookie (HMAC checked with crypto.subtle.verify, which is constant time). */
export async function isSignedIn(request: Request, env: Env): Promise<boolean> {
  if (!adminConfigured(env)) return false;
  const value = readCookie(request, COOKIE_NAME);
  const m = value ? /^(\d{9,11})\.([A-Za-z0-9_-]{43})$/.exec(value) : null;
  if (!m) return false;
  const expiry = Number(m[1]);
  const now = Math.floor(Date.now() / 1000);
  if (expiry <= now || expiry > now + TTL_SEC + 60) return false;
  try {
    const sig = fromB64url(m[2] as string);
    // Only the canonical spelling is accepted (the last character has two unused bits).
    if (b64url(sig.buffer as ArrayBuffer) !== m[2]) return false;
    return await crypto.subtle.verify('HMAC', await hmacKey(env), sig, await signingInput(env, expiry));
  } catch {
    return false;
  }
}

function setCookie(value: string, maxAge: number): string {
  return `${COOKIE_NAME}=${value}; Max-Age=${maxAge}; Path=/api/admin; HttpOnly; Secure; SameSite=Strict`;
}

export async function handleLogin(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const ip = clientIp(request);
  if (await isLimited(env, 'login', ip)) return errorJson(429, LIMITS.login.message);
  const body = await readJson(request, 4096);
  if (!adminConfigured(env)) return errorJson(503, 'Admin sign-in is not set up yet.');
  const password = isRecord(body) && typeof body.password === 'string' ? body.password : '';
  if (!password || password.length > 200) throw new HttpError(400, 'Please enter the admin password.');
  if (!(await safeEqual(password, env.ADMIN_PASSWORD as string))) {
    await consume(env, ctx, 'login', ip);
    return errorJson(401, 'That password is not right.');
  }
  return json({ signedIn: true }, 200, { 'set-cookie': setCookie(await cookieValue(env), TTL_SEC) });
}

export function handleLogout(): Response {
  return json({ signedIn: false }, 200, { 'set-cookie': setCookie('', 0) });
}
