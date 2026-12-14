/**
 * Admin sessions with two roles:
 * - owner (ADMIN_PASSWORD): everything, including store settings (prices, payments, ordering).
 * - production (PRODUCTION_PASSWORD, optional): the partner who prints and ships. Works orders
 *   (status, tracking, notes, print sheets, export) but cannot change store settings.
 *
 * The password decides the role, so the sign-in form stays a single password field.
 * Cookie `jv_admin=<role>.<expiry>.<hmac>`, HttpOnly, Secure, SameSite=Strict, Path=/api/admin,
 * 12 hours. The HMAC (SESSION_SECRET) covers the role, the expiry and a hash of that role's
 * password, so changing one password signs out only the people using it.
 */
import type { AdminRole, AdminSession } from '../src/types/commerce';
import type { Env } from './env';
import { HttpError, errorJson, isRecord, json, readJson } from './http';
import { safeEqual } from './ids';
import { LIMITS, clientIp, consume, isLimited } from './rateLimit';

export const COOKIE_NAME = 'jv_admin';
const TTL_SEC = 12 * 3600;
const encoder = new TextEncoder();

export interface Session {
  role: AdminRole;
  /** Display name, e.g. "Dwayne" or "Mario". */
  name: string;
}

export function adminConfigured(env: Env): boolean {
  return Boolean(env.ADMIN_PASSWORD && env.SESSION_SECRET);
}

/** The production sign-in is on when its password is set and differs from the owner's. */
export function productionConfigured(env: Env): boolean {
  return Boolean(adminConfigured(env) && env.PRODUCTION_PASSWORD && env.PRODUCTION_PASSWORD !== env.ADMIN_PASSWORD);
}

function passwordFor(env: Env, role: AdminRole): string | undefined {
  return role === 'owner' ? env.ADMIN_PASSWORD : productionConfigured(env) ? env.PRODUCTION_PASSWORD : undefined;
}

export function nameFor(env: Env, role: AdminRole): string {
  const raw = (role === 'owner' ? env.OWNER_NAME : env.PRODUCTION_NAME)?.trim();
  return raw ? raw.slice(0, 40) : role === 'owner' ? 'Owner' : 'Production';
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

async function signingInput(role: AdminRole, password: string, expiry: number): Promise<Uint8Array> {
  const pw = await crypto.subtle.digest('SHA-256', encoder.encode(password));
  return encoder.encode(`${COOKIE_NAME}:v2:${role}:${expiry}:${b64url(pw)}`);
}

async function hmacKey(env: Env): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', encoder.encode(env.SESSION_SECRET ?? ''), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);
}

async function cookieValue(env: Env, role: AdminRole, password: string): Promise<string> {
  const expiry = Math.floor(Date.now() / 1000) + TTL_SEC;
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), await signingInput(role, password, expiry));
  return `${role}.${expiry}.${b64url(sig)}`;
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

/** Reads and verifies the admin cookie (HMAC checked with crypto.subtle.verify, which is constant time). */
export async function getSession(request: Request, env: Env): Promise<Session | null> {
  if (!adminConfigured(env)) return null;
  const value = readCookie(request, COOKIE_NAME);
  const m = value ? /^(owner|production)\.(\d{9,11})\.([A-Za-z0-9_-]{43})$/.exec(value) : null;
  if (!m) return null;
  const role = m[1] as AdminRole;
  const password = passwordFor(env, role);
  if (!password) return null;
  const expiry = Number(m[2]);
  const now = Math.floor(Date.now() / 1000);
  if (expiry <= now || expiry > now + TTL_SEC + 60) return null;
  try {
    const sig = fromB64url(m[3] as string);
    // Only the canonical spelling is accepted (the last character has two unused bits).
    if (b64url(sig.buffer as ArrayBuffer) !== m[3]) return null;
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(env), sig, await signingInput(role, password, expiry));
    return ok ? { role, name: nameFor(env, role) } : null;
  } catch {
    return null;
  }
}

export async function isSignedIn(request: Request, env: Env): Promise<boolean> {
  return (await getSession(request, env)) !== null;
}

export function sessionJson(session: Session | null): AdminSession {
  return session ? { signedIn: true, role: session.role, name: session.name } : { signedIn: false };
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
  if (!password || password.length > 200) throw new HttpError(400, 'Please enter your password.');
  // Both comparisons always run, so the response time does not reveal which password exists.
  const isOwner = await safeEqual(password, env.ADMIN_PASSWORD as string);
  const production = productionConfigured(env) ? (env.PRODUCTION_PASSWORD as string) : '';
  const matchesProduction = await safeEqual(password, production || '\u0000production sign-in is off');
  const isProduction = Boolean(production) && matchesProduction;
  const role: AdminRole | null = isOwner ? 'owner' : isProduction ? 'production' : null;
  if (!role) {
    await consume(env, ctx, 'login', ip);
    return errorJson(401, 'That password is not right.');
  }
  const session: Session = { role, name: nameFor(env, role) };
  return json(sessionJson(session), 200, { 'set-cookie': setCookie(await cookieValue(env, role, password), TTL_SEC) });
}

export function handleLogout(): Response {
  return json({ signedIn: false }, 200, { 'set-cookie': setCookie('', 0) });
}
