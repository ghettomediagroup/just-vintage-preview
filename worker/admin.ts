/**
 * Admin endpoints (behind the jv_admin cookie): stats, order list and detail, status and
 * tracking updates, internal notes, CSV export and store settings.
 */
import type { AdminOrderSummary, AdminStats, OrderItemSnapshot, OrderStatus } from '../src/types/commerce';
import { emailConfigured } from './email';
import type { Session } from './auth';
import type { Env } from './env';
import { HttpError, isRecord, json, readJson, text } from './http';
import { ORDER_ID_RE, nowIso } from './ids';
import {
  STATUS_LABEL,
  eventStatement,
  getOrderRow,
  isOrderStatus,
  loadBundle,
  parseShipping,
  reconcileOrder,
  reconcileRecent,
  toAdminOrder,
  type NewEvent,
  type OrderRow,
} from './orders';
import { loadSettings, parseSettings, saveSettings } from './settings';

const NOT_FOUND = 'We could not find that order.';

export const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  requested: ['paid', 'cancelled'],
  pending_payment: ['cancelled'],
  paid: ['in_production', 'cancelled'],
  in_production: ['shipped', 'paid', 'cancelled'],
  shipped: ['delivered', 'in_production'],
  delivered: ['shipped'],
  cancelled: [],
};

async function adminOrderResponse(env: Env, id: string): Promise<Response> {
  const bundle = await loadBundle(env, id);
  if (!bundle) throw new HttpError(404, NOT_FOUND);
  return json(toAdminOrder(bundle));
}

function checkId(id: string): string {
  if (!ORDER_ID_RE.test(id)) throw new HttpError(404, NOT_FOUND);
  return id;
}

// ---------------------------------------------------------------- stats

export async function handleStats(env: Env, ctx: ExecutionContext): Promise<Response> {
  await reconcileRecent(env, ctx);
  const now = new Date();
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const weekAgo = new Date(now.getTime() - 7 * 86400_000).toISOString();
  const row = await env.DB.prepare(
    `SELECT
       SUM(CASE WHEN created_at >= ?1 AND status NOT IN ('pending_payment','cancelled') THEN 1 ELSE 0 END) AS orders_today,
       SUM(CASE WHEN paid_at >= ?2 AND is_demo = 0 AND status <> 'cancelled' THEN total_cents ELSE 0 END) AS revenue_7d,
       SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS to_print,
       SUM(CASE WHEN status = 'in_production' THEN 1 ELSE 0 END) AS in_production,
       SUM(CASE WHEN status IN ('pending_payment','requested') THEN 1 ELSE 0 END) AS awaiting_payment,
       SUM(CASE WHEN shipped_at >= ?2 AND status IN ('shipped','delivered') THEN 1 ELSE 0 END) AS shipped_7d
     FROM orders`,
  )
    .bind(todayStart, weekAgo)
    .first<Record<string, number | null>>();
  const n = (k: string) => Number(row?.[k] ?? 0);
  const stats: AdminStats = {
    ordersToday: n('orders_today'),
    revenueLast7DaysCents: n('revenue_7d'),
    toPrint: n('to_print'),
    inProduction: n('in_production'),
    awaitingPayment: n('awaiting_payment'),
    shippedLast7Days: n('shipped_7d'),
  };
  return json(stats);
}

// ---------------------------------------------------------------- list

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function filterSql(status: string, q: string): { where: string; binds: unknown[] } {
  const clauses: string[] = [];
  const binds: unknown[] = [];
  if (status === 'open') clauses.push("o.status NOT IN ('delivered','cancelled')");
  else if (status !== 'all') {
    clauses.push('o.status = ?');
    binds.push(status);
  }
  if (q) {
    const like = `%${escapeLike(q)}%`;
    clauses.push(
      `(o.id LIKE ? ESCAPE '\\' OR o.customer_name LIKE ? ESCAPE '\\' OR o.customer_email LIKE ? ESCAPE '\\'
        OR EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id
                   AND json_extract(i.snapshot_json, '$.personName') LIKE ? ESCAPE '\\'))`,
    );
    binds.push(like, like, like, like);
  }
  return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', binds };
}

function parseStatusFilter(raw: string | null): string {
  const status = (raw ?? 'all').trim() || 'all';
  if (status !== 'open' && status !== 'all' && !isOrderStatus(status)) throw new HttpError(400, 'Unknown status filter.');
  return status;
}

export async function handleList(url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const status = parseStatusFilter(url.searchParams.get('status'));
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
  await reconcileRecent(env, ctx);
  const { where, binds } = filterSql(status, q);
  const { results: orders } = await env.DB.prepare(
    `SELECT o.id, o.status, o.is_demo, o.created_at, o.customer_name, o.customer_email, o.total_cents
     FROM orders o ${where} ORDER BY o.created_at DESC, o.rowid DESC LIMIT 200`,
  )
    .bind(...binds)
    .all<Pick<OrderRow, 'id' | 'status' | 'is_demo' | 'created_at' | 'customer_name' | 'customer_email' | 'total_cents'>>();

  const byOrder = new Map<string, { count: number; people: string[] }>();
  if (orders.length) {
    const { results: items } = await env.DB.prepare(
      `SELECT order_id, qty, json_extract(snapshot_json, '$.personName') AS person
       FROM order_items WHERE order_id IN (SELECT value FROM json_each(?)) ORDER BY order_id, position`,
    )
      .bind(JSON.stringify(orders.map((o) => o.id)))
      .all<{ order_id: string; qty: number; person: string | null }>();
    for (const it of items) {
      const entry = byOrder.get(it.order_id) ?? { count: 0, people: [] };
      entry.count += it.qty;
      if (it.person && !entry.people.includes(it.person)) entry.people.push(it.person);
      byOrder.set(it.order_id, entry);
    }
  }
  const summaries: AdminOrderSummary[] = orders.map((o) => {
    const entry = byOrder.get(o.id);
    return {
      id: o.id,
      status: o.status,
      isDemo: o.is_demo === 1,
      createdAt: o.created_at,
      customerName: o.customer_name,
      customerEmail: o.customer_email,
      itemCount: entry?.count ?? 0,
      totalCents: o.total_cents,
      peopleSummary: entry?.people.join(', ') ?? '',
    };
  });
  return json({ orders: summaries });
}

// ---------------------------------------------------------------- detail

export async function handleDetail(id: string, env: Env, ctx: ExecutionContext): Promise<Response> {
  checkId(id);
  const row = await getOrderRow(env, id);
  if (!row) throw new HttpError(404, NOT_FOUND);
  await reconcileOrder(env, ctx, row);
  return adminOrderResponse(env, id);
}

// ---------------------------------------------------------------- update (status, tracking)

const CARRIERS: Record<string, { name: string; url: (n: string) => string }> = {
  usps: { name: 'USPS', url: (n) => `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(n)}` },
  ups: { name: 'UPS', url: (n) => `https://www.ups.com/track?loc=en_US&tracknum=${encodeURIComponent(n)}` },
  fedex: { name: 'FedEx', url: (n) => `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(n)}` },
};

function knownCarrier(carrier: string) {
  return CARRIERS[carrier.toLowerCase().replace(/[^a-z]/g, '')];
}

/** Tracking link for USPS, UPS and FedEx; undefined for other carriers. */
export function trackingUrlFor(carrier: string, number: string): string | undefined {
  return knownCarrier(carrier)?.url(number);
}

function optionalText(body: Record<string, unknown>, key: string, max: number, label: string): string | undefined {
  const v = body[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw new HttpError(400, `${label} is not valid.`);
  const t = v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  if (t.length > max) throw new HttpError(400, `${label} is too long (${max} characters at most).`);
  return t || undefined;
}

export async function handleUpdate(id: string, request: Request, env: Env, session: Session): Promise<Response> {
  checkId(id);
  const body = await readJson(request, 8192);
  if (!isRecord(body)) throw new HttpError(400, 'We could not read that request.');
  const order = await getOrderRow(env, id);
  if (!order) throw new HttpError(404, NOT_FOUND);

  let next: OrderStatus | undefined;
  if (body.status !== undefined && body.status !== null) {
    if (!isOrderStatus(body.status)) throw new HttpError(400, 'Unknown status.');
    if (body.status !== order.status) next = body.status;
  }
  const carrierIn = optionalText(body, 'carrier', 40, 'Carrier');
  const numberIn = optionalText(body, 'trackingNumber', 60, 'Tracking number')?.replace(/\s+/g, '').toUpperCase();
  const urlIn = optionalText(body, 'trackingUrl', 500, 'Tracking link');

  if (next && !TRANSITIONS[order.status].includes(next)) {
    throw new HttpError(409, `An order that is ${STATUS_LABEL[order.status]} cannot be marked ${STATUS_LABEL[next]}.`);
  }
  if (numberIn && !/^[A-Z0-9-]{4,60}$/.test(numberIn)) throw new HttpError(400, 'Tracking number should be letters and numbers only.');
  if (urlIn) {
    let ok = false;
    try {
      ok = new URL(urlIn).protocol === 'https:';
    } catch {
      ok = false;
    }
    if (!ok) throw new HttpError(400, 'Tracking link must start with https://');
  }

  const trackingTouched = carrierIn !== undefined || numberIn !== undefined || urlIn !== undefined;
  const known = carrierIn ? knownCarrier(carrierIn) : undefined;
  const carrier = carrierIn ? (known?.name ?? carrierIn) : order.carrier;
  const number = numberIn ?? order.tracking_number;
  if (trackingTouched && order.status === 'cancelled') throw new HttpError(409, 'A cancelled order cannot get tracking.');
  if ((next === 'shipped' || trackingTouched) && (!carrier || !number)) {
    throw new HttpError(
      400,
      next === 'shipped'
        ? 'Add the carrier and tracking number before marking this order shipped.'
        : 'Add both the carrier and the tracking number.',
    );
  }
  let trackingUrl = order.tracking_url;
  if (urlIn) trackingUrl = urlIn;
  else if (carrierIn !== undefined || numberIn !== undefined) trackingUrl = carrier && number ? (trackingUrlFor(carrier, number) ?? null) : null;

  if (!next && !trackingTouched) return adminOrderResponse(env, id);

  const now = nowIso();
  const events: NewEvent[] = [];
  if (trackingTouched && (carrier !== order.carrier || number !== order.tracking_number || trackingUrl !== order.tracking_url)) {
    events.push({ type: 'tracking', message: `Tracking saved: ${carrier} ${number}.`, actor: 'admin', actorName: session.name, at: now });
  }
  if (next) {
    let message = `Marked ${STATUS_LABEL[next]}.`;
    if (next === 'cancelled' && order.mode === 'stripe' && order.paid_at) {
      message = 'Cancelled. No refund was issued here; refund the payment in Stripe if needed.';
    } else if (next === 'paid' && order.status === 'requested') {
      message = 'Marked paid (payment received outside the store).';
    }
    events.push({ type: 'status', status: next, message, actor: 'admin', actorName: session.name, at: now });
  }

  const status = next ?? order.status;
  const sets = ['status = ?1', 'updated_at = ?2', 'carrier = ?3', 'tracking_number = ?4', 'tracking_url = ?5'];
  if (next === 'paid') sets.push('paid_at = COALESCE(paid_at, ?2)');
  if (next === 'shipped') sets.push(order.status === 'delivered' ? 'delivered_at = NULL' : 'shipped_at = ?2');
  if (next === 'in_production' && order.status === 'shipped') sets.push('shipped_at = NULL');
  if (next === 'delivered') sets.push('delivered_at = ?2');
  if (next === 'cancelled') sets.push('cancelled_at = ?2');

  const res = await env.DB.prepare(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?6 AND status = ?7 AND updated_at = ?8`)
    .bind(status, now, carrier ?? null, number ?? null, trackingUrl ?? null, id, order.status, order.updated_at)
    .run();
  if (res.meta.changes !== 1) throw new HttpError(409, 'This order changed while you were editing it. Reload it and try again.');
  if (events.length) await env.DB.batch(events.map((e) => eventStatement(env, id, e)));
  return adminOrderResponse(env, id);
}

// ---------------------------------------------------------------- notes

export async function handleNote(id: string, request: Request, env: Env, session: Session): Promise<Response> {
  checkId(id);
  const body = await readJson(request, 8192);
  const raw = isRecord(body) && typeof body.text === 'string' ? body.text : '';
  const note = raw.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').trim();
  if (!note) throw new HttpError(400, 'Please write a note first.');
  if (note.length > 1000) throw new HttpError(400, 'Please keep notes to 1000 characters or fewer.');
  const order = await getOrderRow(env, id);
  if (!order) throw new HttpError(404, NOT_FOUND);
  const now = nowIso();
  await env.DB.batch([
    eventStatement(env, id, { type: 'note', message: note, actor: 'admin', actorName: session.name, at: now }),
    env.DB.prepare('UPDATE orders SET updated_at = ? WHERE id = ?').bind(now, id),
  ]);
  return adminOrderResponse(env, id);
}

// ---------------------------------------------------------------- CSV

/** RFC 4180 field. Text that a spreadsheet would run as a formula gets a leading apostrophe. */
export function csvField(value: unknown, isText = true): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (isText && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const dollars = (cents: number) => (cents / 100).toFixed(2);

const CSV_COLUMNS = [
  'order_id', 'created_at', 'status', 'mode', 'is_demo', 'paid_at', 'customer_name', 'customer_email', 'customer_phone',
  'ship_name', 'ship_line1', 'ship_line2', 'ship_city', 'ship_state', 'ship_zip', 'ship_country',
  'order_subtotal', 'order_shipping', 'order_tax', 'order_discount', 'order_total', 'carrier', 'tracking_number', 'customer_note',
  'item', 'qty', 'unit_price', 'line_total', 'person', 'collection', 'organization', 'quote_type', 'quote_label', 'quote',
  'attribution', 'garment', 'garment_hex', 'ink', 'ink_hex', 'portrait_ink', 'size', 'sleeve_wearer_right', 'sleeve_wearer_left',
  'source_url',
];

/** Columns that hold numbers or fixed codes (never formula-escaped). */
const NUMERIC = new Set(['is_demo', 'order_subtotal', 'order_shipping', 'order_tax', 'order_discount', 'order_total', 'item', 'qty', 'unit_price', 'line_total']);

export async function handleCsv(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT o.*, i.position AS item_position, i.qty AS item_qty, i.unit_price_cents AS item_unit, i.snapshot_json AS item_snapshot
     FROM orders o LEFT JOIN order_items i ON i.order_id = o.id
     ORDER BY o.created_at DESC, o.rowid DESC, i.position ASC
     LIMIT 20000`,
  ).all<OrderRow & { item_position: number | null; item_qty: number | null; item_unit: number | null; item_snapshot: string | null }>();

  const rows: string[] = [CSV_COLUMNS.join(',')];
  for (const r of results) {
    const ship = parseShipping(r.shipping_json);
    let it: Partial<OrderItemSnapshot> = {};
    try {
      it = r.item_snapshot ? (JSON.parse(r.item_snapshot) as OrderItemSnapshot) : {};
    } catch {
      it = {};
    }
    const qty = r.item_qty ?? 0;
    const unit = r.item_unit ?? 0;
    const record: Record<string, unknown> = {
      order_id: r.id,
      created_at: r.created_at,
      status: r.status,
      mode: r.mode,
      is_demo: r.is_demo,
      paid_at: r.paid_at,
      customer_name: r.customer_name,
      customer_email: r.customer_email,
      customer_phone: r.customer_phone,
      ship_name: ship?.name,
      ship_line1: ship?.line1,
      ship_line2: ship?.line2,
      ship_city: ship?.city,
      ship_state: ship?.state,
      ship_zip: ship?.postalCode,
      ship_country: ship?.country,
      order_subtotal: dollars(r.subtotal_cents),
      order_shipping: dollars(r.shipping_cents),
      order_tax: dollars(r.tax_cents),
      order_discount: dollars(r.discount_cents),
      order_total: dollars(r.total_cents),
      carrier: r.carrier,
      tracking_number: r.tracking_number,
      customer_note: r.notes,
      item: r.item_position === null ? '' : r.item_position + 1,
      qty: r.item_qty ?? '',
      unit_price: r.item_unit === null ? '' : dollars(unit),
      line_total: r.item_unit === null ? '' : dollars(unit * qty),
      person: it.personName,
      collection: it.collection,
      organization: it.organizationName,
      quote_type: it.quoteType,
      quote_label: it.quoteLabel,
      quote: it.quoteText,
      attribution: it.attributionLine,
      garment: it.garmentName,
      garment_hex: it.garmentHex,
      ink: it.inkName,
      ink_hex: it.inkHex,
      portrait_ink: it.portraitInkName,
      size: it.size,
      sleeve_wearer_right: it.sleeves?.wearerRight,
      sleeve_wearer_left: it.sleeves?.wearerLeft,
      source_url: it.sourceUrl,
    };
    rows.push(CSV_COLUMNS.map((c) => csvField(record[c], !NUMERIC.has(c))).join(','));
  }
  const day = new Date().toISOString().slice(0, 10);
  return text(`${rows.join('\r\n')}\r\n`, 'text/csv; charset=utf-8', {
    'content-disposition': `attachment; filename="just-vintage-orders-${day}.csv"`,
  });
}

// ---------------------------------------------------------------- settings

export async function handleGetSettings(env: Env): Promise<Response> {
  const settings = await loadSettings(env);
  return json({ ...settings, stripeConfigured: Boolean(env.STRIPE_SECRET_KEY), emailConfigured: emailConfigured(env) });
}

export async function handlePutSettings(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request, 8192);
  const parsed = parseSettings(body);
  if ('error' in parsed) throw new HttpError(400, parsed.error);
  await saveSettings(env, parsed.settings);
  return json(parsed.settings);
}
