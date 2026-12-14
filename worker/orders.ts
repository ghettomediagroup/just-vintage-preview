/**
 * Order storage: D1 rows to PublicOrder / AdminOrder, events, and payment reconciliation
 * with Stripe (on the order page, on lookups and in the admin).
 */
import type {
  AdminOrder,
  OrderEvent,
  OrderItemSnapshot,
  OrderStatus,
  PaymentMode,
  PublicOrder,
  ShippingAddress,
  Tracking,
} from '../src/types/commerce';
import type { Env } from './env';
import { nowIso } from './ids';
import { notifyOwner } from './email';
import { getCheckoutSession, sessionIsPaid, sessionShipping } from './stripe';

export const ORDER_STATUSES: readonly OrderStatus[] = [
  'pending_payment',
  'requested',
  'paid',
  'in_production',
  'shipped',
  'delivered',
  'cancelled',
];

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === 'string' && (ORDER_STATUSES as readonly string[]).includes(value);
}

export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending_payment: 'awaiting payment',
  requested: 'requested',
  paid: 'paid',
  in_production: 'in production',
  shipped: 'shipped',
  delivered: 'delivered',
  cancelled: 'cancelled',
};

export interface OrderRow {
  id: string;
  token: string;
  status: OrderStatus;
  mode: PaymentMode;
  is_demo: number;
  customer_name: string;
  customer_email: string;
  customer_phone: string | null;
  shipping_json: string | null;
  notes: string | null;
  subtotal_cents: number;
  shipping_cents: number;
  tax_cents: number;
  discount_cents: number;
  total_cents: number;
  production_text: string;
  stripe_session_id: string | null;
  carrier: string | null;
  tracking_number: string | null;
  tracking_url: string | null;
  notified_at: string | null;
  created_at: string;
  updated_at: string;
  paid_at: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
}

interface ItemRow {
  qty: number;
  unit_price_cents: number;
  snapshot_json: string;
}

interface EventRow {
  at: string;
  type: OrderEvent['type'];
  status: string | null;
  message: string;
  actor: OrderEvent['actor'];
  actor_name: string | null;
}

export interface OrderBundle {
  order: OrderRow;
  items: OrderItemSnapshot[];
  events: OrderEvent[];
}

export async function getOrderRow(env: Env, id: string): Promise<OrderRow | null> {
  return env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first<OrderRow>();
}

export async function loadBundle(env: Env, id: string): Promise<OrderBundle | null> {
  const [orders, items, events] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id),
    env.DB.prepare('SELECT qty, unit_price_cents, snapshot_json FROM order_items WHERE order_id = ? ORDER BY position').bind(id),
    env.DB.prepare('SELECT at, type, status, message, actor, actor_name FROM order_events WHERE order_id = ? ORDER BY id').bind(id),
  ]);
  const order = (orders?.results as OrderRow[] | undefined)?.[0];
  if (!order) return null;
  return {
    order,
    items: ((items?.results ?? []) as unknown as ItemRow[]).map(parseItem),
    events: ((events?.results ?? []) as unknown as EventRow[]).map((e) => ({
      at: e.at,
      type: e.type,
      ...(isOrderStatus(e.status) ? { status: e.status } : {}),
      message: e.message,
      actor: e.actor,
      ...(e.actor_name ? { actorName: e.actor_name } : {}),
    })),
  };
}

function parseItem(row: ItemRow): OrderItemSnapshot {
  const snap = JSON.parse(row.snapshot_json) as OrderItemSnapshot;
  return { ...snap, qty: row.qty, unitPriceCents: row.unit_price_cents };
}

export function parseShipping(json: string | null): ShippingAddress | undefined {
  if (!json) return undefined;
  try {
    return JSON.parse(json) as ShippingAddress;
  } catch {
    return undefined;
  }
}

/**
 * Customer-visible milestones. A status that comes back (for example shipped, then back to in
 * production after a mistake) rewinds the list, so the customer sees the current path only.
 */
export function buildTimeline(events: OrderEvent[]): Array<{ status: OrderStatus; at: string }> {
  const out: Array<{ status: OrderStatus; at: string }> = [];
  for (const e of events) {
    if (!e.status || (e.type !== 'created' && e.type !== 'status' && e.type !== 'payment')) continue;
    const existing = out.findIndex((m) => m.status === e.status);
    if (existing >= 0) {
      if (existing === out.length - 1) continue; // same status again: keep the first time
      out.length = existing;
    }
    out.push({ status: e.status, at: e.at });
  }
  return out;
}

function tracking(order: OrderRow): Tracking | undefined {
  if (!order.carrier || !order.tracking_number) return undefined;
  return { carrier: order.carrier, number: order.tracking_number, ...(order.tracking_url ? { url: order.tracking_url } : {}) };
}

function totals(order: OrderRow, items: OrderItemSnapshot[]) {
  return {
    items,
    subtotalCents: order.subtotal_cents,
    shippingCents: order.shipping_cents,
    taxCents: order.tax_cents,
    discountCents: order.discount_cents,
    totalCents: order.total_cents,
  };
}

export function toPublicOrder(b: OrderBundle): PublicOrder {
  const { order } = b;
  const ship = parseShipping(order.shipping_json);
  const t = order.status === 'shipped' || order.status === 'delivered' ? tracking(order) : undefined;
  return {
    id: order.id,
    status: order.status,
    mode: order.mode,
    isDemo: order.is_demo === 1,
    createdAt: order.created_at,
    ...(order.paid_at ? { paidAt: order.paid_at } : {}),
    customerName: order.customer_name,
    ...(ship ? { shipToSummary: `${ship.city}, ${ship.state}` } : {}),
    ...totals(order, b.items),
    ...(t ? { tracking: t } : {}),
    productionTimeText: order.production_text,
    timeline: buildTimeline(b.events),
  };
}

export function toAdminOrder(b: OrderBundle): AdminOrder {
  const { order } = b;
  const ship = parseShipping(order.shipping_json);
  const t = tracking(order);
  return {
    id: order.id,
    status: order.status,
    mode: order.mode,
    isDemo: order.is_demo === 1,
    createdAt: order.created_at,
    ...(order.paid_at ? { paidAt: order.paid_at } : {}),
    customerName: order.customer_name,
    customerEmail: order.customer_email,
    ...(order.customer_phone ? { customerPhone: order.customer_phone } : {}),
    ...(ship ? { shipping: ship } : {}),
    ...(order.notes ? { notes: order.notes } : {}),
    ...totals(order, b.items),
    ...(t ? { tracking: t } : {}),
    productionTimeText: order.production_text,
    timeline: buildTimeline(b.events),
    ...(order.stripe_session_id ? { stripeSessionId: order.stripe_session_id } : {}),
    events: b.events,
    updatedAt: order.updated_at,
  };
}

export interface NewEvent {
  type: OrderEvent['type'];
  status?: OrderStatus;
  message: string;
  actor: OrderEvent['actor'];
  /** Who was signed in, for admin events. */
  actorName?: string;
  at?: string;
}

export function eventStatement(env: Env, orderId: string, e: NewEvent): D1PreparedStatement {
  return env.DB.prepare('INSERT INTO order_events (order_id, at, type, status, message, actor, actor_name) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(
    orderId,
    e.at ?? nowIso(),
    e.type,
    e.status ?? null,
    e.message.slice(0, 1000),
    e.actor,
    e.actorName?.slice(0, 40) ?? null,
  );
}

function clip(value: string | null | undefined, max: number): string {
  return (value ?? '').trim().slice(0, max);
}

/**
 * Asks Stripe about a pending_payment order. Paid: mark paid and copy the shipping address,
 * email, phone, amount and discount from the session, then alert the owner. Expired: cancel.
 * Never throws; a Stripe problem leaves the order as it was. Returns true when the order changed.
 */
export async function reconcileOrder(env: Env, ctx: ExecutionContext, order: OrderRow): Promise<boolean> {
  if (order.status !== 'pending_payment' || !order.stripe_session_id || !env.STRIPE_SECRET_KEY) return false;
  try {
    const session = await getCheckoutSession(env, order.stripe_session_id);
    const now = nowIso();
    if (sessionIsPaid(session)) {
      const ship = sessionShipping(session);
      const a = ship?.address;
      const shipping: ShippingAddress | null =
        a && a.line1
          ? {
              name: clip(ship?.name || session.customer_details?.name || order.customer_name, 80),
              line1: clip(a.line1, 100),
              ...(a.line2 ? { line2: clip(a.line2, 100) } : {}),
              city: clip(a.city, 60),
              state: clip(a.state, 2).toUpperCase(),
              postalCode: clip(a.postal_code, 10),
              country: 'US',
            }
          : null;
      const email = clip(session.customer_details?.email, 254) || order.customer_email;
      const phone = clip(session.customer_details?.phone, 30) || order.customer_phone;
      const amountTotal = Number.isInteger(session.amount_total) ? (session.amount_total as number) : order.total_cents;
      const discount = Number.isInteger(session.total_details?.amount_discount)
        ? (session.total_details?.amount_discount as number)
        : order.discount_cents;
      const res = await env.DB.prepare(
        `UPDATE orders SET status = 'paid', paid_at = ?1, updated_at = ?1,
           shipping_json = COALESCE(?2, shipping_json), customer_email = ?3, customer_phone = ?4,
           total_cents = ?5, discount_cents = ?6
         WHERE id = ?7 AND status = 'pending_payment'`,
      )
        .bind(now, shipping ? JSON.stringify(shipping) : null, email, phone, amountTotal, discount, order.id)
        .run();
      if (res.meta.changes !== 1) return false; // someone else got there first
      await eventStatement(env, order.id, {
        type: 'payment',
        status: 'paid',
        message: 'Card payment confirmed by Stripe.',
        actor: 'system',
        at: now,
      }).run();
      ctx.waitUntil(notifyOwner(env, order.id));
      return true;
    }
    if (session.status === 'expired') {
      const res = await env.DB.prepare(
        `UPDATE orders SET status = 'cancelled', cancelled_at = ?1, updated_at = ?1
         WHERE id = ?2 AND status = 'pending_payment'`,
      )
        .bind(now, order.id)
        .run();
      if (res.meta.changes !== 1) return false;
      await eventStatement(env, order.id, {
        type: 'status',
        status: 'cancelled',
        message: 'Checkout expired without payment.',
        actor: 'system',
        at: now,
      }).run();
      return true;
    }
  } catch (err) {
    console.error('reconcile failed', order.id, err instanceof Error ? err.message : err);
  }
  return false;
}

/** Reconciles recent unpaid Stripe orders (admin list and stats). */
export async function reconcileRecent(env: Env, ctx: ExecutionContext): Promise<void> {
  if (!env.STRIPE_SECRET_KEY) return;
  const since = new Date(Date.now() - 7 * 86400_000).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT * FROM orders WHERE status = 'pending_payment' AND stripe_session_id IS NOT NULL AND created_at >= ?
     ORDER BY created_at DESC LIMIT 25`,
  )
    .bind(since)
    .all<OrderRow>();
  await Promise.all(results.map((o) => reconcileOrder(env, ctx, o)));
}
