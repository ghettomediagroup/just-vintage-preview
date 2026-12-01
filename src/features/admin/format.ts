/**
 * Admin wording and rules: status names the owner sees, the allowed status changes from
 * docs/COMMERCE-API.md, money and date formatting, and address text for labels.
 */
import type { AdminOrder, OrderStatus, ShippingAddress } from '../../types/commerce';
import { formatDocumentTitle } from '../../components/documentTitle';

export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending_payment: 'Awaiting payment',
  requested: 'Requested',
  paid: 'To print',
  in_production: 'Printing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

/** One sentence per status, for the order page. */
export const STATUS_HELP: Record<OrderStatus, string> = {
  pending_payment: 'The customer started card checkout but has not paid yet. Unpaid checkouts cancel themselves after an hour.',
  requested: 'The customer asked for this order. Send them a payment link, then mark it paid once they pay.',
  paid: 'Paid and ready to print.',
  in_production: 'Being printed. Mark it shipped when it goes out, with the tracking number.',
  shipped: 'On its way to the customer. They can follow the tracking link on their order page.',
  delivered: 'Delivered. Nothing left to do.',
  cancelled: 'Cancelled. Nothing will be printed.',
};

/** Allowed status changes (docs/COMMERCE-API.md, PATCH /api/admin/orders/:id). */
export const NEXT_STATUSES: Record<OrderStatus, readonly OrderStatus[]> = {
  requested: ['paid', 'cancelled'],
  pending_payment: ['cancelled'],
  paid: ['in_production', 'cancelled'],
  in_production: ['shipped', 'paid', 'cancelled'],
  shipped: ['delivered', 'in_production'],
  delivered: ['shipped'],
  cancelled: [],
};

export type ActionKind = 'forward' | 'back' | 'cancel';

export interface StatusAction {
  to: OrderStatus;
  label: string;
  kind: ActionKind;
}

const ACTION_LABEL: Partial<Record<`${OrderStatus}>${OrderStatus}`, string>> = {
  'requested>paid': 'Mark paid',
  'paid>in_production': 'Start printing',
  'in_production>shipped': 'Mark shipped',
  'in_production>paid': 'Move back to To print',
  'shipped>delivered': 'Mark delivered',
  'shipped>in_production': 'Move back to Printing',
  'delivered>shipped': 'Move back to Shipped',
};

/** The buttons an order offers: only the allowed next statuses, forward step first, cancel last. */
export function statusActions(status: OrderStatus): StatusAction[] {
  const order: Record<ActionKind, number> = { forward: 0, back: 1, cancel: 2 };
  return NEXT_STATUSES[status]
    .map((to): StatusAction => {
      if (to === 'cancelled') return { to, label: 'Cancel order', kind: 'cancel' };
      const label = ACTION_LABEL[`${status}>${to}`] ?? `Move to ${STATUS_LABEL[to]}`;
      return { to, label, kind: label.startsWith('Move back') ? 'back' : 'forward' };
    })
    .sort((a, b) => order[a.kind] - order[b.kind]);
}

/** What the owner is told after a status change. */
export function statusChangedMessage(to: OrderStatus): string {
  switch (to) {
    case 'paid':
      return 'Marked paid. The order is ready to print.';
    case 'in_production':
      return 'Printing started.';
    case 'shipped':
      return 'Marked shipped. The customer can see the tracking number on their order page.';
    case 'delivered':
      return 'Marked delivered.';
    case 'cancelled':
      return 'Order cancelled.';
    default:
      return `Moved to ${STATUS_LABEL[to]}.`;
  }
}

/** True when a cancel would leave money taken by card that the owner must refund in Stripe. */
export function cardWasCharged(order: Pick<AdminOrder, 'mode' | 'isDemo' | 'stripeSessionId' | 'paidAt' | 'status'>): boolean {
  if (order.isDemo || order.mode !== 'stripe') return false;
  if (order.status !== 'paid' && order.status !== 'in_production') return false;
  return Boolean(order.paidAt || order.stripeSessionId);
}

export const CARD_REFUND_WARNING = 'This does not refund the card. Refund the customer in your Stripe dashboard.';

/** Dollars and cents, always with two decimals, for exact admin figures ("$37.00"). */
export function money(cents: number): string {
  return (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

const timeFmt = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const dayYearFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const fullFmt = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

function parse(iso: string): Date | null {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Short, friendly time: "Today, 2:43 PM", "Yesterday, 9:05 AM", "Nov 28, 4:10 PM" or "Nov 28, 2025". */
export function formatWhen(iso: string, now: Date = new Date()): string {
  const date = parse(iso);
  if (!date) return iso;
  if (sameDay(date, now)) return `Today, ${timeFmt.format(date)}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return `Yesterday, ${timeFmt.format(date)}`;
  if (date.getFullYear() === now.getFullYear()) return `${dayFmt.format(date)}, ${timeFmt.format(date)}`;
  return dayYearFmt.format(date);
}

/** Full date and time: "Tue, Dec 1, 2026, 2:43 PM". */
export function formatFull(iso: string): string {
  const date = parse(iso);
  return date ? fullFmt.format(date) : iso;
}

/** Local date as YYYY-MM-DD (for file names). */
export function dateStamp(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function csvFileName(date: Date = new Date()): string {
  return `just-vintage-orders-${dateStamp(date)}.csv`;
}

/** Address lines as they go on a shipping label. */
export function addressLines(address: ShippingAddress): string[] {
  return [
    address.name,
    address.line1,
    address.line2 ?? '',
    `${address.city}, ${address.state} ${address.postalCode}`,
    address.country === 'US' ? 'United States' : address.country,
  ].filter((line) => line.trim() !== '');
}

export function addressText(address: ShippingAddress): string {
  return addressLines(address).join('\n');
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Document title for an admin page: "Orders · Admin · Just Vintage, Not Forgotten". */
export function adminTitle(page: string): string {
  return formatDocumentTitle(page ? `${page} · Admin` : 'Admin');
}

/** The shirt sizes in order, for the price editor. */
export const SIZE_ORDER = ['S', 'M', 'L', 'XL', '2XL', '3XL'] as const;

export const CARRIERS = ['USPS', 'UPS', 'FedEx'] as const;

/** Where the admin lives when this copy of the site cannot sign in (the static GitHub Pages copy). */
export const STORE_ADMIN_URL = 'https://just-vintage.ghettomediagroup.workers.dev/admin';
