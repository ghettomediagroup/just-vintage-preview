/**
 * Small HTTP helpers: JSON responses, safe body parsing, CORS for the public endpoints,
 * and the same-origin check for admin requests.
 */
import type { Env } from './env';

/** Thrown by handlers to answer with `{ error }` and a status code. */
export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const BASE_HEADERS: Record<string, string> = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

export function json(data: unknown, status = 200, extra?: Record<string, string>): Response {
  const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', ...BASE_HEADERS, ...extra });
  return new Response(JSON.stringify(data), { status, headers });
}

export function errorJson(status: number, message: string, extra?: Record<string, string>): Response {
  return json({ error: message }, status, extra);
}

export function text(body: string, contentType: string, extra?: Record<string, string>): Response {
  return new Response(body, { status: 200, headers: new Headers({ 'content-type': contentType, ...BASE_HEADERS, ...extra }) });
}

/** Returns a copy of the response with extra headers (responses from fetch can be immutable). */
export function withHeaders(res: Response, extra: Record<string, string>): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(extra)) out.headers.set(k, v);
  return out;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reads a JSON body. Requires `content-type: application/json` (which also forces a CORS
 * preflight for cross-site calls) and caps the size.
 */
export async function readJson(request: Request, maxBytes: number): Promise<unknown> {
  const type = request.headers.get('content-type') ?? '';
  if (!/^application\/json\b/i.test(type.trim())) throw new HttpError(415, 'Please send the request as JSON.');
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) throw new HttpError(413, 'That request is too large.');
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > maxBytes) throw new HttpError(413, 'That request is too large.');
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'We could not read that request.');
  }
}

/** Trimmed string or undefined. Non-strings become undefined. */
export function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() : undefined;
}

function toOrigin(value: string): string | null {
  try {
    const u = new URL(value.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : null;
  } catch {
    return null;
  }
}

/** Origins listed in ALLOWED_ORIGINS, normalized. */
export function allowedOrigins(env: Env): Set<string> {
  const set = new Set<string>();
  for (const part of (env.ALLOWED_ORIGINS ?? '').split(',')) {
    const origin = part.trim() ? toOrigin(part) : null;
    if (origin) set.add(origin);
  }
  return set;
}

export function isAllowedOrigin(env: Env, origin: string | null | undefined): origin is string {
  return Boolean(origin) && allowedOrigins(env).has(origin as string);
}

/** CORS headers for a public endpoint. Only allowed origins get Access-Control-Allow-Origin. */
export function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('origin');
  const headers: Record<string, string> = { vary: 'Origin' };
  if (isAllowedOrigin(env, origin)) {
    headers['access-control-allow-origin'] = origin;
    headers['access-control-allow-methods'] = 'GET, POST, OPTIONS';
    headers['access-control-allow-headers'] = 'content-type';
    headers['access-control-max-age'] = '86400';
  }
  return headers;
}

/** The Worker's own origin, as seen by this request (or APP_URL). */
export function selfOrigins(request: Request, env: Env): Set<string> {
  const set = new Set<string>([new URL(request.url).origin]);
  const app = env.APP_URL ? toOrigin(env.APP_URL) : null;
  if (app) set.add(app);
  return set;
}

/**
 * True when a state-changing admin request comes from the Worker's own pages. Browsers always
 * send Origin on POST, PUT and PATCH. The Host header comparison keeps the admin working behind
 * the Vite dev proxy (which keeps Host and Origin as localhost:5173); a cross-site page cannot
 * set the Host header of a victim's request, so this stays a strict same-origin check.
 */
export function isSameOriginRequest(request: Request, env: Env): boolean {
  const origin = request.headers.get('origin');
  if (!origin || origin === 'null') return false;
  if (selfOrigins(request, env).has(origin)) return true;
  const host = request.headers.get('host');
  try {
    return Boolean(host) && new URL(origin).host === host;
  } catch {
    return false;
  }
}
