/**
 * Orders placed in this browser (key jvnf.v1.orders), newest first, at most 20, so "Track your
 * order" can list them without asking for an email. Each entry holds only what is needed to open
 * the order page: the order number, its private link token, when it was placed, the total and the
 * number of shirts.
 *
 * Also remembers a Stripe checkout in progress (jvnf.v1.pendingCheckout), so the cart is kept until
 * the confirmation page shows the order paid, then cleared.
 */
import { useSyncExternalStore } from 'react';

export const ORDERS_KEY = 'jvnf.v1.orders';
export const PENDING_CHECKOUT_KEY = 'jvnf.v1.pendingCheckout';
export const MAX_REMEMBERED_ORDERS = 20;
const EVENT = 'jvnf:orders-change';

export interface RememberedOrder {
  id: string;
  token: string;
  createdAt: string;
  totalCents: number;
  itemCount: number;
}

export const ORDER_ID_PATTERN = /^JV-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

export function isOrderId(value: unknown): value is string {
  return typeof value === 'string' && ORDER_ID_PATTERN.test(value);
}

export function isOrderToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_PATTERN.test(value);
}

let cache: RememberedOrder[] | undefined;
let memory: string | null = null;

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(ORDERS_KEY);
  } catch {
    return memory;
  }
}

function isRemembered(value: unknown): value is RememberedOrder {
  if (!value || typeof value !== 'object') return false;
  const o = value as Partial<RememberedOrder>;
  return (
    isOrderId(o.id) &&
    isOrderToken(o.token) &&
    typeof o.createdAt === 'string' &&
    !Number.isNaN(Date.parse(o.createdAt)) &&
    Number.isInteger(o.totalCents) &&
    (o.totalCents as number) >= 0 &&
    Number.isInteger(o.itemCount) &&
    (o.itemCount as number) >= 0
  );
}

/** Remembered orders, newest first. Corrupt entries are skipped. */
export function getRememberedOrders(): RememberedOrder[] {
  if (cache) return cache;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readRaw() ?? '[]');
  } catch {
    parsed = [];
  }
  const seen = new Set<string>();
  const list: RememberedOrder[] = [];
  if (Array.isArray(parsed)) {
    for (const entry of parsed) {
      if (!isRemembered(entry) || seen.has(entry.id)) continue;
      seen.add(entry.id);
      list.push({
        id: entry.id,
        token: entry.token,
        createdAt: entry.createdAt,
        totalCents: entry.totalCents,
        itemCount: entry.itemCount,
      });
    }
  }
  list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  cache = list.slice(0, MAX_REMEMBERED_ORDERS);
  return cache;
}

function writeOrders(list: RememberedOrder[]) {
  const raw = JSON.stringify(list);
  memory = raw;
  try {
    window.localStorage.setItem(ORDERS_KEY, raw);
  } catch {
    /* storage unavailable: remember for this visit only */
  }
  cache = undefined;
  try {
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* non-browser */
  }
}

/** Adds or updates an order (matched by id), keeping the newest 20. */
export function rememberOrder(order: RememberedOrder): void {
  if (!isRemembered(order)) return;
  const rest = getRememberedOrders().filter((o) => o.id !== order.id);
  const list = [order, ...rest].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  writeOrders(list.slice(0, MAX_REMEMBERED_ORDERS));
}

export function forgetOrder(id: string): void {
  writeOrders(getRememberedOrders().filter((o) => o.id !== id));
}

export function forgetAllOrders(): void {
  writeOrders([]);
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === ORDERS_KEY || event.key === null) {
      cache = undefined;
      listener();
    }
  };
  window.addEventListener(EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

const EMPTY: RememberedOrder[] = [];

export function useRememberedOrders(): RememberedOrder[] {
  return useSyncExternalStore(subscribe, getRememberedOrders, () => EMPTY);
}

/* ---------- Stripe checkout in progress ---------- */

export function setPendingCheckout(orderId: string): void {
  try {
    window.localStorage.setItem(PENDING_CHECKOUT_KEY, JSON.stringify({ orderId, at: new Date().toISOString() }));
  } catch {
    /* ignore */
  }
}

export function getPendingCheckout(): string | null {
  try {
    const raw = window.localStorage.getItem(PENDING_CHECKOUT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { orderId?: unknown };
    return isOrderId(parsed.orderId) ? parsed.orderId : null;
  } catch {
    return null;
  }
}

export function clearPendingCheckout(): void {
  try {
    window.localStorage.removeItem(PENDING_CHECKOUT_KEY);
  } catch {
    /* ignore */
  }
}

/** Test helper. */
export function __resetOrderHistoryForTests(): void {
  cache = undefined;
  memory = null;
}
