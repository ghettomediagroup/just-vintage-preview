/**
 * The shopping cart, kept in this browser (like saved designs). Each line is one complete
 * design plus a quantity. Adding the same design in the same size again increases the
 * quantity. Lines that no longer match the catalog are dropped when read.
 */
import { useSyncExternalStore } from 'react';
import type { DesignSelection } from '../types/catalog';
import type { CartLine } from '../types/commerce';
import { MAX_CART_LINES, MAX_QTY_PER_LINE } from './pricing';
import { sanitizeSelection } from './resolveDesign';

export const CART_KEY = 'jvnf.v1.cart';
const EVENT = 'jvnf:cart-change';

let cache: CartLine[] | undefined;
const memory = { value: null as string | null };

function read(): string | null {
  try {
    return window.localStorage.getItem(CART_KEY);
  } catch {
    return memory.value;
  }
}

function write(lines: CartLine[]): void {
  const raw = JSON.stringify(lines);
  memory.value = raw;
  try {
    window.localStorage.setItem(CART_KEY, raw);
  } catch {
    /* storage unavailable: keep the cart in memory for this visit */
  }
  cache = undefined;
  try {
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* non-browser */
  }
}

function isComplete(sel: Partial<DesignSelection>): sel is DesignSelection {
  return Boolean(sel.personId && sel.quoteId && sel.garmentId && sel.size);
}

/** Cart lines, oldest first. Invalid or incomplete lines are dropped. */
export function getCart(): CartLine[] {
  if (cache) return cache;
  let parsed: unknown;
  try {
    parsed = JSON.parse(read() ?? '[]');
  } catch {
    parsed = [];
  }
  const lines: CartLine[] = [];
  if (Array.isArray(parsed)) {
    for (const raw of parsed) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Partial<CartLine>;
      const clean = sanitizeSelection(r);
      if (!isComplete(clean) || clean.garmentId !== r.garmentId) continue;
      const qty = Math.max(1, Math.min(MAX_QTY_PER_LINE, Math.floor(Number(r.qty) || 1)));
      lines.push({ ...clean, id: String(r.id || cryptoId()), qty, addedAt: String(r.addedAt || new Date().toISOString()) });
    }
  }
  cache = lines.slice(0, MAX_CART_LINES);
  return cache;
}

function cryptoId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `l-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

const sameDesign = (a: DesignSelection, b: DesignSelection) =>
  a.personId === b.personId && a.quoteId === b.quoteId && a.garmentId === b.garmentId && a.size === b.size;

export type AddResult = { ok: true; line: CartLine; merged: boolean } | { ok: false; reason: string };

/** Adds a complete design. Same design and size: quantity goes up. */
export function addToCart(selection: DesignSelection, qty = 1): AddResult {
  const clean = sanitizeSelection(selection);
  if (!isComplete(clean) || clean.garmentId !== selection.garmentId) return { ok: false, reason: 'This design is not complete yet.' };
  const lines = [...getCart()];
  const existing = lines.find((l) => sameDesign(l, clean));
  if (existing) {
    const updated = { ...existing, qty: Math.min(MAX_QTY_PER_LINE, existing.qty + qty) };
    write(lines.map((l) => (l.id === existing.id ? updated : l)));
    return { ok: true, line: updated, merged: true };
  }
  if (lines.length >= MAX_CART_LINES) return { ok: false, reason: `Your cart can hold up to ${MAX_CART_LINES} different designs.` };
  const line: CartLine = { ...clean, id: cryptoId(), qty: Math.max(1, Math.min(MAX_QTY_PER_LINE, qty)), addedAt: new Date().toISOString() };
  write([...lines, line]);
  return { ok: true, line, merged: false };
}

export function setQty(lineId: string, qty: number): void {
  const q = Math.floor(qty);
  if (q <= 0) {
    removeFromCart(lineId);
    return;
  }
  write(getCart().map((l) => (l.id === lineId ? { ...l, qty: Math.min(MAX_QTY_PER_LINE, q) } : l)));
}

/** Changes the size of a line (merging with an identical line if one exists). */
export function setLineSize(lineId: string, size: DesignSelection['size']): void {
  const lines = getCart();
  const line = lines.find((l) => l.id === lineId);
  if (!line) return;
  const updated = { ...line, size };
  const twin = lines.find((l) => l.id !== lineId && sameDesign(l, updated));
  if (twin) {
    write(lines.filter((l) => l.id !== lineId).map((l) => (l.id === twin.id ? { ...l, qty: Math.min(MAX_QTY_PER_LINE, l.qty + line.qty) } : l)));
  } else {
    write(lines.map((l) => (l.id === lineId ? updated : l)));
  }
}

export function removeFromCart(lineId: string): CartLine | undefined {
  const lines = getCart();
  const removed = lines.find((l) => l.id === lineId);
  write(lines.filter((l) => l.id !== lineId));
  return removed;
}

/** Puts a removed line back (for Undo). */
export function restoreCartLine(line: CartLine): void {
  write([...getCart().filter((l) => l.id !== line.id), line]);
}

export function clearCart(): void {
  write([]);
}

function subscribe(listener: () => void): () => void {
  const onChange = () => listener();
  const onStorage = (e: StorageEvent) => {
    if (e.key === CART_KEY || e.key === null) {
      cache = undefined;
      listener();
    }
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

const EMPTY: CartLine[] = [];

export function useCart(): CartLine[] {
  return useSyncExternalStore(subscribe, getCart, () => EMPTY);
}

export function useCartCount(): number {
  return useCart().reduce((n, l) => n + l.qty, 0);
}

/** Test helper. */
export function __resetCartForTests(): void {
  cache = undefined;
  memory.value = null;
}
