/**
 * Stripe Checkout through plain form-encoded fetch (no SDK), as in the ShacreateSweets shop.
 */
import type { CartTotals, OrderItemSnapshot } from '../src/types/commerce';
import type { Env } from './env';

const STRIPE_DEFAULT_BASE = 'https://api.stripe.com';

/**
 * Stripe's address, or STRIPE_API_BASE for tests. A test base must be on localhost so a
 * misconfigured variable can never send the secret key to another host.
 */
export function stripeBase(env: Env): string {
  const custom = (env.STRIPE_API_BASE ?? '').trim();
  if (!custom) return STRIPE_DEFAULT_BASE;
  try {
    const u = new URL(custom);
    if (u.origin === STRIPE_DEFAULT_BASE || u.hostname === 'localhost' || u.hostname === '127.0.0.1') {
      return custom.replace(/\/+$/, '');
    }
  } catch {
    /* fall through */
  }
  console.error('STRIPE_API_BASE ignored: it must be https://api.stripe.com or a localhost address');
  return STRIPE_DEFAULT_BASE;
}

export class StripeError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The parts of a Checkout Session the Worker reads. */
export interface StripeSession {
  id: string;
  url?: string | null;
  status?: 'open' | 'complete' | 'expired' | null;
  payment_status?: 'paid' | 'unpaid' | 'no_payment_required' | null;
  amount_total?: number | null;
  total_details?: { amount_discount?: number | null; amount_tax?: number | null; amount_shipping?: number | null } | null;
  customer_details?: { email?: string | null; name?: string | null; phone?: string | null } | null;
  /** Older API versions. */
  shipping_details?: StripeShipping | null;
  /** API versions from 2025-03-31 on. */
  collected_information?: { shipping_details?: StripeShipping | null } | null;
}

export interface StripeShipping {
  name?: string | null;
  address?: {
    line1?: string | null;
    line2?: string | null;
    city?: string | null;
    state?: string | null;
    postal_code?: string | null;
    country?: string | null;
  } | null;
}

async function stripeFetch(env: Env, path: string, init: RequestInit): Promise<unknown> {
  const res = await fetch(`${stripeBase(env)}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY ?? ''}`, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(15000),
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const msg =
      body && typeof body === 'object' && 'error' in body && body.error && typeof body.error === 'object' && 'message' in body.error
        ? String((body.error as { message: unknown }).message)
        : `Stripe answered ${res.status}`;
    throw new StripeError(res.status, msg.slice(0, 300));
  }
  return body;
}

function shortQuote(text: string): string {
  return text.length > 80 ? `${text.slice(0, 79).trimEnd()}…` : text;
}

export interface SessionInput {
  orderId: string;
  token: string;
  email: string;
  items: OrderItemSnapshot[];
  totals: CartTotals;
  /** Where Stripe sends the shopper back, without a trailing slash (origin plus optional base path). */
  returnBase: string;
}

/** The exact form fields sent to POST /v1/checkout/sessions (see docs/COMMERCE-API.md). */
export function buildSessionForm(input: SessionInput): URLSearchParams {
  const { orderId, token, email, items, totals, returnBase } = input;
  const f = new URLSearchParams();
  f.set('mode', 'payment');
  items.forEach((item, i) => {
    f.set(`line_items[${i}][quantity]`, String(item.qty));
    f.set(`line_items[${i}][price_data][currency]`, 'usd');
    f.set(`line_items[${i}][price_data][unit_amount]`, String(item.unitPriceCents));
    f.set(`line_items[${i}][price_data][product_data][name]`, `Custom T-shirt: ${item.personName}`);
    f.set(
      `line_items[${i}][price_data][product_data][description]`,
      `${item.garmentName}, size ${item.size}: ${shortQuote(item.quoteText)}`,
    );
  });
  if (totals.taxCents > 0) {
    const i = items.length;
    f.set(`line_items[${i}][quantity]`, '1');
    f.set(`line_items[${i}][price_data][currency]`, 'usd');
    f.set(`line_items[${i}][price_data][unit_amount]`, String(totals.taxCents));
    f.set(`line_items[${i}][price_data][product_data][name]`, 'Sales tax');
  }
  f.set('shipping_options[0][shipping_rate_data][type]', 'fixed_amount');
  f.set('shipping_options[0][shipping_rate_data][fixed_amount][amount]', String(totals.shippingCents));
  f.set('shipping_options[0][shipping_rate_data][fixed_amount][currency]', 'usd');
  f.set('shipping_options[0][shipping_rate_data][display_name]', 'Standard shipping');
  f.set('shipping_address_collection[allowed_countries][0]', 'US');
  f.set('phone_number_collection[enabled]', 'true');
  f.set('allow_promotion_codes', 'true');
  f.set('customer_email', email);
  f.set('client_reference_id', orderId);
  f.set('metadata[order_id]', orderId);
  const summary = items.map((it) => `${it.qty}x ${it.personName} (${it.garmentName}, ${it.size})`).join(', ');
  f.set('payment_intent_data[description]', `${orderId} | ${summary}`.slice(0, 500));
  f.set('payment_intent_data[metadata][order_id]', orderId);
  f.set('payment_intent_data[receipt_email]', email);
  f.set('expires_at', String(Math.floor(Date.now() / 1000) + 3600));
  f.set('success_url', `${returnBase}/ordered?ref=${encodeURIComponent(orderId)}&t=${token}`);
  f.set('cancel_url', `${returnBase}/cart`);
  return f;
}

export async function createCheckoutSession(env: Env, form: URLSearchParams): Promise<{ id: string; url: string }> {
  const body = (await stripeFetch(env, '/v1/checkout/sessions', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  })) as StripeSession | null;
  if (!body || typeof body.id !== 'string' || typeof body.url !== 'string' || !body.url.startsWith('https://')) {
    throw new StripeError(502, 'Stripe did not return a checkout address');
  }
  return { id: body.id, url: body.url };
}

export async function getCheckoutSession(env: Env, sessionId: string): Promise<StripeSession> {
  const body = (await stripeFetch(env, `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, { method: 'GET' })) as StripeSession | null;
  if (!body || typeof body.id !== 'string') throw new StripeError(502, 'Stripe returned an unreadable session');
  return body;
}

export function sessionShipping(session: StripeSession): StripeShipping | null {
  return session.collected_information?.shipping_details ?? session.shipping_details ?? null;
}

/** Paid, or fully covered by a promotion code. */
export function sessionIsPaid(session: StripeSession): boolean {
  return (
    session.payment_status === 'paid' ||
    (session.status === 'complete' && session.payment_status === 'no_payment_required')
  );
}
