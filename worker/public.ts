/**
 * Public read endpoints: store config, the order page (id + token) and order lookup (id + email).
 */
import type { PublicConfig } from '../src/types/commerce';
import type { Env } from './env';
import { HttpError, errorJson, isRecord, json, readJson } from './http';
import { ORDER_ID_RE, TOKEN_RE, safeEqual } from './ids';
import { getOrderRow, loadBundle, reconcileOrder, toPublicOrder } from './orders';
import { LIMITS, clientIp, consume } from './rateLimit';
import { loadSettings } from './settings';

const ORDER_NOT_FOUND = 'We could not find that order.';
const LOOKUP_NOT_FOUND = 'We could not find an order with that number and email. Check both and try again.';

/** Used when no order exists so the comparison still takes the same time. */
const DUMMY_TOKEN = '0'.repeat(32);

export async function handleConfig(env: Env): Promise<Response> {
  const settings = await loadSettings(env);
  const config: PublicConfig = {
    ...settings,
    stripeReady: settings.mode === 'stripe' && Boolean(env.STRIPE_SECRET_KEY),
    shipsTo: ['US'],
  };
  return json(config);
}

export async function handleOrderView(id: string, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const token = url.searchParams.get('t') ?? '';
  if (!ORDER_ID_RE.test(id) || !TOKEN_RE.test(token)) return errorJson(404, ORDER_NOT_FOUND);
  const row = await getOrderRow(env, id);
  const match = await safeEqual(token, row?.token ?? DUMMY_TOKEN);
  if (!row || !match) return errorJson(404, ORDER_NOT_FOUND);
  await reconcileOrder(env, ctx, row);
  const bundle = await loadBundle(env, id);
  if (!bundle) return errorJson(404, ORDER_NOT_FOUND);
  return json(toPublicOrder(bundle));
}

/** Accepts "JV-ABC234", "jv-abc234" or just "ABC234". */
export function normalizeOrderId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const s = raw.trim().toUpperCase().replace(/\s+/g, '');
  return /^[A-Z0-9]{6}$/.test(s) ? `JV-${s}` : s;
}

export async function handleLookup(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (!(await consume(env, ctx, 'lookup', clientIp(request)))) return errorJson(429, LIMITS.lookup.message);
  const body = await readJson(request, 4096);
  if (!isRecord(body)) throw new HttpError(400, 'Please enter your order number and email.');
  const orderId = normalizeOrderId(body.orderId);
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 254) : '';
  if (!orderId || !email) throw new HttpError(400, 'Please enter your order number and email.');
  const row = ORDER_ID_RE.test(orderId) ? await getOrderRow(env, orderId) : null;
  const match = await safeEqual(email, (row?.customer_email ?? '').trim().toLowerCase() || '\u0000');
  if (!row || !match) return errorJson(404, LOOKUP_NOT_FOUND);
  await reconcileOrder(env, ctx, row);
  const bundle = await loadBundle(env, orderId);
  if (!bundle) return errorJson(404, LOOKUP_NOT_FOUND);
  return json({ order: toPublicOrder(bundle), token: bundle.order.token });
}
