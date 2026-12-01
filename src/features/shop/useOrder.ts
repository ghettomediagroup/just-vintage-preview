/**
 * Loads one order for the confirmation and order pages, with the token from the order link.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import type { PublicOrder } from '../../types/commerce';
import { getRememberedOrders, isOrderId, isOrderToken, rememberOrder } from './orderHistory';

export type OrderLoad =
  | { state: 'missing' }
  | { state: 'loading' }
  | { state: 'not-found' }
  | { state: 'error'; message: string; retry: () => void }
  | { state: 'ready'; order: PublicOrder; token: string; retry: () => void; refreshing: boolean };

/** Checks the shape of an order answer (a static host can answer with a web page). */
export function isPublicOrder(value: unknown): value is PublicOrder {
  if (!value || typeof value !== 'object') return false;
  const o = value as Partial<PublicOrder>;
  return (
    typeof o.id === 'string' &&
    typeof o.status === 'string' &&
    Array.isArray(o.items) &&
    typeof o.totalCents === 'number' &&
    typeof o.createdAt === 'string' &&
    Array.isArray(o.timeline)
  );
}

/** Keeps a remembered order's total and count in step with the server (discounts, edits). */
function refreshRemembered(order: PublicOrder, token: string) {
  const known = getRememberedOrders().find((o) => o.id === order.id);
  if (!known) return;
  const itemCount = order.items.reduce((n, item) => n + item.qty, 0);
  if (known.totalCents === order.totalCents && known.itemCount === itemCount && known.token === token) return;
  rememberOrder({ ...known, token, totalCents: order.totalCents, itemCount });
}

export function useOrder(
  id: string,
  token: string,
  options: { initial?: PublicOrder; onLoaded?: (order: PublicOrder) => void } = {},
): OrderLoad {
  const valid = isOrderId(id) && isOrderToken(token);
  const initial = options.initial && options.initial.id === id ? options.initial : undefined;
  const [order, setOrder] = useState<PublicOrder | null>(initial ?? null);
  const [problem, setProblem] = useState<{ kind: 'not-found' | 'error'; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(!initial);
  const onLoaded = useRef(options.onLoaded);
  onLoaded.current = options.onLoaded;

  useEffect(() => {
    if (!valid) return;
    let live = true;
    setBusy(true);
    api
      .order(id, token)
      .then((answer: unknown) => {
        if (!live) return;
        if (!isPublicOrder(answer)) throw new ApiError('We could not reach the store right now. Please try again in a moment.', 0);
        setOrder(answer);
        setProblem(null);
        refreshRemembered(answer, token);
        onLoaded.current?.(answer);
      })
      .catch((error: unknown) => {
        if (!live) return;
        if (error instanceof ApiError && error.status === 404) {
          setOrder(null);
          setProblem({ kind: 'not-found', message: error.message });
        } else {
          setProblem({
            kind: 'error',
            message:
              error instanceof ApiError ? error.message : 'We could not reach the store right now. Please try again in a moment.',
          });
        }
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [id, token, valid, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  if (!valid) return { state: 'missing' };
  if (order && (!problem || problem.kind === 'error')) {
    // A failed refresh keeps showing the order that was already loaded.
    return { state: 'ready', order, token, retry, refreshing: busy };
  }
  if (problem?.kind === 'not-found') return { state: 'not-found' };
  if (problem?.kind === 'error' && !busy) return { state: 'error', message: problem.message, retry };
  return { state: 'loading' };
}

/**
 * Moves focus to the page heading once the order (or its error) shows, and again when what the
 * page says changes (for example a payment that confirms after Try again), so screen reader and
 * keyboard users land on it. Returns the ref for that heading.
 */
export function useFocusOnReady(load: OrderLoad) {
  const key = load.state === 'ready' ? `ready:${load.order.status}` : load.state;
  const ref = useRef<HTMLHeadingElement>(null);
  const focusedFor = useRef<string | null>(null);
  useEffect(() => {
    if (key === 'loading' || focusedFor.current === key) return;
    focusedFor.current = key;
    ref.current?.focus();
  }, [key]);
  return ref;
}
