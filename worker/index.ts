/**
 * Just Vintage, Not Forgotten: store API Worker. Runs first for /api/*; everything else is the
 * built site from dist/ (static assets with single-page-application fallback).
 * Contract: docs/COMMERCE-API.md.
 */
import {
  handleCsv,
  handleDetail,
  handleGetSettings,
  handleList,
  handleNote,
  handlePutSettings,
  handleStats,
  handleUpdate,
} from './admin';
import { getSession, handleLogin, handleLogout, sessionJson } from './auth';
import { handleCheckout } from './checkout';
import type { Env } from './env';
import { HttpError, corsHeaders, errorJson, isSameOriginRequest, json, withHeaders } from './http';
import { handleConfig, handleLookup, handleOrderView } from './public';

type Handler = () => Promise<Response> | Response;

function errorResponse(err: unknown): Response {
  if (err instanceof HttpError) return errorJson(err.status, err.message);
  console.error('unhandled API error', err instanceof Error ? (err.stack ?? err.message) : err);
  return errorJson(500, 'Something went wrong on our side. Please try again.');
}

async function run(handler: Handler): Promise<Response> {
  try {
    return await handler();
  } catch (err) {
    return errorResponse(err);
  }
}

function methodNotAllowed(allow: string[]): Response {
  return errorJson(405, 'That method is not allowed here.', { allow: allow.join(', ') });
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return '';
  }
}

/** Public endpoints: CORS for allowed origins only. */
async function routePublic(request: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const routes: Record<string, Handler> = {};
  let orderId: string | null = null;

  if (path === '/api/config') routes.GET = () => handleConfig(env);
  else if (path === '/api/checkout') routes.POST = () => handleCheckout(request, env, ctx);
  else if (path === '/api/orders/lookup') routes.POST = () => handleLookup(request, env, ctx);
  else if (/^\/api\/orders\/[^/]+$/.test(path)) {
    orderId = decodeSegment(path.slice('/api/orders/'.length));
    const id = orderId;
    routes.GET = () => handleOrderView(id, url, env, ctx);
  }

  const cors = corsHeaders(request, env);
  if (Object.keys(routes).length === 0) return withHeaders(errorJson(404, 'Not found.'), cors);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors, 'cache-control': 'no-store' } });
  }
  const handler = routes[request.method];
  const res = handler ? await run(handler) : methodNotAllowed([...Object.keys(routes), 'OPTIONS']);
  return withHeaders(res, cors);
}

/** Admin endpoints: no CORS, same-origin only for changes, cookie session. */
async function routeAdmin(request: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const sub = url.pathname.slice('/api/admin'.length).replace(/\/+$/, '');
  const method = request.method;
  if (method === 'OPTIONS') return methodNotAllowed(['GET', 'POST', 'PUT', 'PATCH']);
  if (method !== 'GET' && method !== 'HEAD' && !isSameOriginRequest(request, env)) {
    return errorJson(403, 'Admin changes must come from the store admin page.');
  }

  if (sub === '/login') return method === 'POST' ? run(() => handleLogin(request, env, ctx)) : methodNotAllowed(['POST']);
  if (sub === '/logout') return method === 'POST' ? handleLogout() : methodNotAllowed(['POST']);
  if (sub === '/session') {
    return method === 'GET' ? run(async () => json(sessionJson(await getSession(request, env)))) : methodNotAllowed(['GET']);
  }

  const session = await getSession(request, env);
  if (!session) return errorJson(401, 'Please sign in.');

  if (sub === '/stats') return method === 'GET' ? run(() => handleStats(env, ctx)) : methodNotAllowed(['GET']);
  if (sub === '/orders') return method === 'GET' ? run(() => handleList(url, env, ctx)) : methodNotAllowed(['GET']);
  if (sub === '/orders.csv') return method === 'GET' ? run(() => handleCsv(env)) : methodNotAllowed(['GET']);
  if (sub === '/settings') {
    if (method === 'GET') return run(() => handleGetSettings(env));
    if (method === 'PUT') {
      if (session.role !== 'owner') return errorJson(403, 'Only the owner can change store settings.');
      return run(() => handlePutSettings(request, env));
    }
    return methodNotAllowed(['GET', 'PUT']);
  }
  const notes = /^\/orders\/([^/]+)\/notes$/.exec(sub);
  if (notes) {
    const id = decodeSegment(notes[1] as string);
    return method === 'POST' ? run(() => handleNote(id, request, env, session)) : methodNotAllowed(['POST']);
  }
  const detail = /^\/orders\/([^/]+)$/.exec(sub);
  if (detail) {
    const id = decodeSegment(detail[1] as string);
    if (method === 'GET') return run(() => handleDetail(id, env, ctx));
    if (method === 'PATCH') return run(() => handleUpdate(id, request, env, session));
    return methodNotAllowed(['GET', 'PATCH']);
  }
  return errorJson(404, 'Not found.');
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
    if (!isApi) return env.ASSETS.fetch(request);
    try {
      const isAdmin = url.pathname === '/api/admin' || url.pathname.startsWith('/api/admin/');
      return await (isAdmin ? routeAdmin(request, url, env, ctx) : routePublic(request, url, env, ctx));
    } catch (err) {
      return errorResponse(err);
    }
  },
} satisfies ExportedHandler<Env>;
