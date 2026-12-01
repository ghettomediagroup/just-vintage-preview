/**
 * POST /api/checkout. Every price and printed detail is rebuilt on the server from the bundled
 * catalog and the settings in D1; prices in the request are ignored.
 */
import { getGarment, getPerson, getQuote } from '../src/data/catalog';
import { MAX_CART_LINES, MAX_QTY_PER_LINE, cartTotals } from '../src/lib/pricing';
import { buildItemSnapshot } from '../src/lib/productionSpec';
import { sanitizeSelection } from '../src/lib/resolveDesign';
import type { DesignSelection, SizeId } from '../src/types/catalog';
import type { CheckoutResponse, OrderItemSnapshot, OrderStatus, PaymentMode, ShippingAddress } from '../src/types/commerce';
import { notifyOwner } from './email';
import type { Env } from './env';
import { HttpError, errorJson, isAllowedOrigin, isRecord, json, readJson } from './http';
import { newOrderId, newToken, nowIso } from './ids';
import { eventStatement, type NewEvent } from './orders';
import { LIMITS, clientIp, consume } from './rateLimit';
import { effectiveMode, loadSettings } from './settings';
import { StripeError, buildSessionForm, createCheckoutSession } from './stripe';

const MAX_BODY_BYTES = 64 * 1024;

/** 50 states, DC, territories and military mail codes. */
export const US_STATES = new Set(
  (
    'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC ' +
    'SD TN TX UT VT VA WA WV WI WY DC PR GU VI AS MP AA AE AP'
  ).split(' '),
);

const ZIP_RE = /^\d{5}(-\d{4})?$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Single-line text: control characters become spaces, then trimmed. */
function line(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') return undefined;
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
}

/** Multi-line text (customer note): keeps line breaks, drops other control characters. */
function multiline(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ')
    .trim();
}

function bad(message: string): never {
  throw new HttpError(400, message);
}

function conflict(message: string): never {
  throw new HttpError(409, message);
}

interface Line {
  selection: DesignSelection;
  qty: number;
}

function parseLines(raw: unknown): Line[] {
  if (!Array.isArray(raw) || raw.length === 0) bad('Your cart is empty.');
  if (raw.length > MAX_CART_LINES) bad(`An order can hold up to ${MAX_CART_LINES} designs. Please split it into two orders.`);
  return raw.map((item) => {
    if (!isRecord(item)) bad('One of the items in your cart could not be read.');
    const qty = item.qty;
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_LINE) {
      bad(`Quantity must be between 1 and ${MAX_QTY_PER_LINE} for each design.`);
    }
    const id = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 100) : '');
    return {
      qty,
      selection: {
        personId: id(item.personId),
        quoteId: id(item.quoteId),
        garmentId: id(item.garmentId),
        size: id(item.size) as SizeId,
      },
    };
  });
}

/** Builds the print snapshot for one line, or explains (naming the person) why it cannot be printed. */
function snapshotFor(l: Line, pricing: Parameters<typeof buildItemSnapshot>[2]): OrderItemSnapshot {
  const sel = l.selection;
  const person = getPerson(sel.personId);
  if (!person) conflict('One of the designs in your cart is no longer available. Please remove it and try again.');
  const name = person.displayName;
  const clean = sanitizeSelection(sel);
  if (!sel.quoteId) conflict(`Please choose a quote for ${name}.`);
  if (clean.quoteId !== sel.quoteId) {
    const quote = getQuote(sel.quoteId);
    if (!quote) conflict(`The quote chosen for ${name} is no longer available. Please choose it again.`);
    if (quote.type === 'organization-slogan') {
      conflict(`The ${quote.label ?? 'organization slogan'} cannot be printed on a design for ${name}. Please choose the quote again.`);
    }
    conflict(`That quote is not one of ${name}'s documented quotes. Please choose the quote for ${name} again.`);
  }
  if (clean.garmentId !== sel.garmentId) {
    const garment = getGarment(sel.garmentId);
    conflict(`${garment ? garment.name : 'That shirt color'} is not offered for ${name}'s design. Please choose another color.`);
  }
  if (clean.size !== sel.size) conflict(`Please choose a size for ${name}'s shirt.`);
  const snap = buildItemSnapshot(sel, l.qty, pricing);
  if (!snap) conflict(`The design for ${name} is not complete. Please open it and check every step.`);
  return snap;
}

function parseCustomer(raw: unknown): { name: string; email: string; phone: string | null } {
  if (!isRecord(raw)) bad('Please add your name and email.');
  const name = line(raw.name) ?? '';
  if (!name) bad('Please add your name.');
  if (name.length > 80) bad('Please shorten your name to 80 characters.');
  const email = line(raw.email) ?? '';
  if (email.length > 254 || !EMAIL_RE.test(email)) bad('Please check your email address.');
  if (raw.phone !== undefined && raw.phone !== null && typeof raw.phone !== 'string') bad('Please check your phone number.');
  const phone = line(raw.phone) ?? '';
  if (phone.length > 30) bad('Please shorten the phone number to 30 characters.');
  return { name, email, phone: phone || null };
}

function parseShipping(raw: unknown, fallbackName: string): ShippingAddress {
  if (!isRecord(raw)) bad('Please add a shipping address.');
  const country = (line(raw.country) ?? 'US').toUpperCase();
  if (country !== 'US') bad('We ship to US addresses only.');
  const name = line(raw.name) || fallbackName;
  if (name.length > 80) bad('Please shorten the name on the address to 80 characters.');
  const line1 = line(raw.line1) ?? '';
  if (!line1) bad('Please add the street address.');
  if (line1.length > 100) bad('Please shorten the street address to 100 characters.');
  const line2 = line(raw.line2) ?? '';
  if (line2.length > 100) bad('Please shorten the second address line to 100 characters.');
  const city = line(raw.city) ?? '';
  if (!city) bad('Please add the city.');
  if (city.length > 60) bad('Please shorten the city to 60 characters.');
  const state = (line(raw.state) ?? '').toUpperCase();
  if (!US_STATES.has(state)) bad('Please choose a US state.');
  const postalCode = line(raw.postalCode) ?? '';
  if (!ZIP_RE.test(postalCode)) bad('Please check the ZIP code.');
  return { name, line1, ...(line2 ? { line2 } : {}), city, state, postalCode, country: 'US' };
}

/**
 * Where Stripe sends the shopper back: returnOrigin when its origin is allowed, else APP_URL.
 * A base path is kept (for example the GitHub Pages copy at /just-vintage-preview/).
 */
export function returnBase(request: Request, env: Env, raw: unknown): string {
  const fallback = (env.APP_URL || new URL(request.url).origin).replace(/\/+$/, '');
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 300) return fallback;
  try {
    const u = new URL(raw.trim());
    if (!isAllowedOrigin(env, u.origin)) return fallback;
    const path = u.pathname.replace(/\/+$/, '');
    return /^(\/[A-Za-z0-9._~-]+)*$/.test(path) ? u.origin + path : u.origin;
  } catch {
    return fallback;
  }
}

const CREATED_MESSAGE: Record<PaymentMode, string> = {
  demo: 'Order placed on the demo store.',
  request: 'Order request placed. Waiting for the owner to send a payment link.',
  stripe: 'Order placed. Waiting for card payment through Stripe.',
};

export async function handleCheckout(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (!(await consume(env, ctx, 'checkout', clientIp(request)))) return errorJson(429, LIMITS.checkout.message);

  const body = await readJson(request, MAX_BODY_BYTES);
  if (!isRecord(body)) bad('We could not read that request.');

  const settings = await loadSettings(env);
  if (!settings.acceptingOrders) conflict('Ordering is paused right now.');
  const mode = effectiveMode(settings, env);

  const lines = parseLines(body.items);
  const customer = parseCustomer(body.customer);
  const shipping = mode === 'stripe' ? null : parseShipping(body.shipping, customer.name);
  const notes = multiline(body.notes) ?? '';
  if (notes.length > 500) bad('Please keep the note to 500 characters or fewer.');
  const items = lines.map((l) => snapshotFor(l, settings.pricing));
  const totals = cartTotals(items, settings.pricing);

  const status: OrderStatus = mode === 'demo' ? 'paid' : mode === 'request' ? 'requested' : 'pending_payment';
  const token = newToken();
  const now = nowIso();
  const events: NewEvent[] = [{ type: 'created', status, message: CREATED_MESSAGE[mode], actor: 'customer', at: now }];
  if (mode === 'demo') events.push({ type: 'payment', status: 'paid', message: 'Demo order, no card charged', actor: 'system', at: now });

  let orderId = '';
  for (let attempt = 0; ; attempt++) {
    orderId = newOrderId();
    const id = orderId;
    try {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO orders (id, token, status, mode, is_demo, customer_name, customer_email, customer_phone, shipping_json,
             notes, subtotal_cents, shipping_cents, tax_cents, discount_cents, total_cents, production_text,
             created_at, updated_at, paid_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 0, ?14, ?15, ?16, ?16, ?17)`,
        ).bind(
          id,
          token,
          status,
          mode,
          mode === 'demo' ? 1 : 0,
          customer.name,
          customer.email,
          customer.phone,
          shipping ? JSON.stringify(shipping) : null,
          notes || null,
          totals.subtotalCents,
          totals.shippingCents,
          totals.taxCents,
          totals.totalCents,
          settings.pricing.productionTimeText,
          now,
          mode === 'demo' ? now : null,
        ),
        ...items.map((item, position) =>
          env.DB.prepare('INSERT INTO order_items (order_id, position, qty, unit_price_cents, snapshot_json) VALUES (?, ?, ?, ?, ?)').bind(
            id,
            position,
            item.qty,
            item.unitPriceCents,
            JSON.stringify(item),
          ),
        ),
        ...events.map((e) => eventStatement(env, id, e)),
      ]);
      break;
    } catch (err) {
      if (attempt < 3 && /UNIQUE constraint failed: orders\.id/i.test(String(err))) continue;
      throw err;
    }
  }

  const response = (redirect: string | null): CheckoutResponse => ({ orderId, token, status, mode, redirect });

  if (mode !== 'stripe') {
    ctx.waitUntil(notifyOwner(env, orderId));
    return json(response(null), 201);
  }

  try {
    const form = buildSessionForm({
      orderId,
      token,
      email: customer.email,
      items,
      totals,
      returnBase: returnBase(request, env, body.returnOrigin),
    });
    const session = await createCheckoutSession(env, form);
    await env.DB.prepare('UPDATE orders SET stripe_session_id = ?, updated_at = ? WHERE id = ?').bind(session.id, nowIso(), orderId).run();
    return json(response(session.url), 201);
  } catch (err) {
    const status = err instanceof StripeError ? err.status : 0;
    console.error('stripe checkout failed', orderId, err instanceof Error ? err.message : err);
    await eventStatement(env, orderId, {
      type: 'system',
      message: `Stripe Checkout could not be started${status ? ` (Stripe answered ${status})` : ''}. The order is still awaiting payment.`,
      actor: 'system',
    })
      .run()
      .catch(() => undefined);
    return errorJson(502, 'We could not start the payment. Please try again.');
  }
}
