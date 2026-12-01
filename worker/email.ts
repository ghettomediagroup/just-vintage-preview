/**
 * Owner alert email through Resend. Fail-soft: an email problem never blocks or loses an order.
 * Sent at most once per order (orders.notified_at is claimed before sending).
 */
import type { OrderItemSnapshot, ShippingAddress } from '../src/types/commerce';
import type { Env } from './env';
import { nowIso } from './ids';

const RESEND_DEFAULT_BASE = 'https://api.resend.com';
const DEFAULT_FROM = 'Just Vintage, Not Forgotten <onboarding@resend.dev>';

export function emailConfigured(env: Env): boolean {
  return Boolean(env.RESEND_KEY && env.OWNER_EMAIL);
}

function resendBase(env: Env): string {
  const custom = (env.RESEND_API_BASE ?? '').trim();
  if (!custom) return RESEND_DEFAULT_BASE;
  try {
    const u = new URL(custom);
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return custom.replace(/\/+$/, '');
  } catch {
    /* fall through */
  }
  console.error('RESEND_API_BASE ignored: it must be a localhost address');
  return RESEND_DEFAULT_BASE;
}

function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

interface OrderForEmail {
  id: string;
  mode: string;
  is_demo: number;
  status: string;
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
}

function headline(o: OrderForEmail): { subject: string; lead: string } {
  if (o.is_demo === 1) return { subject: `Demo order ${o.id} (no card charged)`, lead: 'Demo order, no card charged' };
  if (o.status === 'requested')
    return { subject: `Order request ${o.id}: ${money(o.total_cents)}`, lead: 'Order request: send the customer a payment link' };
  return { subject: `New order ${o.id}: ${money(o.total_cents)} paid`, lead: `${money(o.total_cents)} paid by card` };
}

function itemLine(i: OrderItemSnapshot): string {
  const label = i.quoteLabel ? ` (${i.quoteLabel})` : '';
  return `${i.qty} x ${i.personName}, ${i.garmentName}, size ${i.size}, ${i.inkName} ink: "${i.quoteText}"${label}`;
}

function shipLines(s: ShippingAddress | null): string[] {
  if (!s) return [];
  return [s.name, s.line1, s.line2 ?? '', `${s.city}, ${s.state} ${s.postalCode}`].filter(Boolean);
}

function compose(env: Env, o: OrderForEmail, items: OrderItemSnapshot[]): { subject: string; html: string; text: string } {
  const { subject, lead } = headline(o);
  let ship: ShippingAddress | null = null;
  try {
    ship = o.shipping_json ? (JSON.parse(o.shipping_json) as ShippingAddress) : null;
  } catch {
    ship = null;
  }
  const adminUrl = `${(env.APP_URL ?? '').replace(/\/+$/, '')}/admin`;
  const rows = items
    .map(
      (i) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #e4dfd3">${esc(itemLine(i))}</td>` +
        `<td style="padding:8px 0;border-bottom:1px solid #e4dfd3;text-align:right;white-space:nowrap">${money(i.unitPriceCents * i.qty)}</td></tr>`,
    )
    .join('');
  const totalsRows = [
    ['Subtotal', o.subtotal_cents],
    ['Shipping', o.shipping_cents],
    ...(o.tax_cents ? [['Tax', o.tax_cents] as const] : []),
    ...(o.discount_cents ? [['Discount', -o.discount_cents] as const] : []),
    ['Total', o.total_cents],
  ]
    .map(([k, v]) => `<tr><td style="padding:4px 0;color:#555">${esc(k)}</td><td style="padding:4px 0;text-align:right">${money(Number(v))}</td></tr>`)
    .join('');
  const html =
    `<div style="font:15px/1.6 -apple-system,Segoe UI,Roboto,sans-serif;color:#1b1b1b;max-width:560px">` +
    `<p style="font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#8a6d1f;margin:0 0 4px">Just Vintage, Not Forgotten</p>` +
    `<h1 style="font:600 24px Georgia,serif;margin:0 0 4px">${esc(o.id)}</h1>` +
    `<p style="font-weight:700;margin:0 0 16px">${esc(lead)}</p>` +
    `<table style="width:100%;border-collapse:collapse">${rows}${totalsRows}</table>` +
    (o.notes ? `<p style="background:#f7f3ea;padding:10px 12px;margin:16px 0 0"><strong>Customer note:</strong> ${esc(o.notes)}</p>` : '') +
    `<p style="margin:16px 0 0"><strong>${esc(o.customer_name)}</strong><br>${esc(o.customer_email)}` +
    (o.customer_phone ? `<br>${esc(o.customer_phone)}` : '') +
    `</p>` +
    (ship ? `<p style="margin:12px 0 0">${shipLines(ship).map(esc).join('<br>')}</p>` : '') +
    `<p style="margin:20px 0 0"><a href="${esc(adminUrl)}">Open the orders admin</a></p></div>`;
  const text = [
    `${o.id}: ${lead}`,
    '',
    ...items.map((i) => `${itemLine(i)}  ${money(i.unitPriceCents * i.qty)}`),
    '',
    `Subtotal ${money(o.subtotal_cents)}  Shipping ${money(o.shipping_cents)}` +
      (o.tax_cents ? `  Tax ${money(o.tax_cents)}` : '') +
      (o.discount_cents ? `  Discount -${money(o.discount_cents)}` : '') +
      `  Total ${money(o.total_cents)}`,
    ...(o.notes ? ['', `Customer note: ${o.notes}`] : []),
    '',
    o.customer_name,
    o.customer_email,
    ...(o.customer_phone ? [o.customer_phone] : []),
    ...(ship ? ['', ...shipLines(ship)] : []),
    '',
    adminUrl,
  ].join('\n');
  return { subject, html, text };
}

/** Emails the owner about an order, once. Never throws. */
export async function notifyOwner(env: Env, orderId: string): Promise<void> {
  if (!emailConfigured(env)) return;
  try {
    // Claim the notification first so two requests can never both send it.
    const claim = await env.DB.prepare('UPDATE orders SET notified_at = ? WHERE id = ? AND notified_at IS NULL')
      .bind(nowIso(), orderId)
      .run();
    if (claim.meta.changes !== 1) return;

    const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first<OrderForEmail>();
    if (!o) return;
    const { results } = await env.DB.prepare(
      'SELECT qty, unit_price_cents, snapshot_json FROM order_items WHERE order_id = ? ORDER BY position',
    )
      .bind(orderId)
      .all<{ qty: number; unit_price_cents: number; snapshot_json: string }>();
    const items = results.map((r) => ({ ...(JSON.parse(r.snapshot_json) as OrderItemSnapshot), qty: r.qty, unitPriceCents: r.unit_price_cents }));
    const { subject, html, text } = compose(env, o, items);

    let sent = false;
    try {
      const res = await fetch(`${resendBase(env)}/emails`, {
        method: 'POST',
        headers: { authorization: `Bearer ${env.RESEND_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          from: env.EMAIL_FROM || DEFAULT_FROM,
          to: [env.OWNER_EMAIL],
          reply_to: o.customer_email || undefined,
          subject,
          html,
          text,
        }),
        signal: AbortSignal.timeout(10000),
      });
      sent = res.ok;
      if (!res.ok) console.error('owner email failed', res.status, (await res.text()).slice(0, 200));
    } catch (err) {
      console.error('owner email threw', err instanceof Error ? err.message : err);
    }
    // Release the claim so a later event (for example a Stripe reconcile) can try again.
    if (!sent) await env.DB.prepare('UPDATE orders SET notified_at = NULL WHERE id = ?').bind(orderId).run();
  } catch (err) {
    console.error('notifyOwner failed', orderId, err instanceof Error ? err.message : err);
  }
}
