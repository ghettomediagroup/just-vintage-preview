/** Orders as a table on wide screens and as cards on phones. Each order links to its page. */
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import type { AdminOrderSummary } from '../../types/commerce';
import { formatFull, formatWhen, money, plural } from './format';
import { DemoBadge, StatusPill } from './ui';

/** Width from which the orders table fits (below it, cards). */
export const WIDE_QUERY = '(min-width: 60em)';

export function useMediaQuery(query: string): boolean {
  const get = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener?.('change', update);
    return () => list.removeEventListener?.('change', update);
  }, [query]);
  return matches;
}

/** State passed to the order page so its back link returns to the same list, filter and search. */
export interface FromState {
  from?: string;
  fromLabel?: string;
}

function OrderLink({ order, state }: { order: AdminOrderSummary; state: FromState }) {
  return (
    <Link
      to={`/admin/orders/${encodeURIComponent(order.id)}`}
      state={state}
      className="adm-order-id adm-stretch"
      aria-label={`Order ${order.id}`}
      data-testid={`order-link-${order.id}`}
    >
      {order.id}
    </Link>
  );
}

function When({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={formatFull(iso)}>
      {formatWhen(iso)}
    </time>
  );
}

export interface OrderListProps {
  orders: AdminOrderSummary[];
  /** Label for the back link on the order page, e.g. "Orders" or "Dashboard". */
  fromLabel: string;
  /** Accessible name for the table or list. */
  label: string;
  /** Force a layout (the dashboard uses compact cards everywhere). */
  layout?: 'auto' | 'cards';
  testId?: string;
}

export function OrderList({ orders, fromLabel, label, layout = 'auto', testId = 'order-list' }: OrderListProps) {
  const wide = useMediaQuery(WIDE_QUERY);
  const location = useLocation();
  const state: FromState = { from: location.pathname + location.search, fromLabel };

  if (layout === 'auto' && wide) {
    return (
      <div className="adm-table-wrap">
        <table className="adm-table" data-testid={testId}>
          <caption className="visually-hidden">{label}</caption>
          <thead>
            <tr>
              <th scope="col">Order</th>
              <th scope="col">Placed</th>
              <th scope="col">Customer</th>
              <th scope="col">People on the shirts</th>
              <th scope="col" className="adm-num">
                Shirts
              </th>
              <th scope="col" className="adm-num">
                Total
              </th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => (
              <tr key={order.id} data-testid={`order-row-${order.id}`} data-status={order.status} className="adm-table__row">
                <th scope="row">
                  <OrderLink order={order} state={state} />
                </th>
                <td className="adm-nowrap">
                  <When iso={order.createdAt} />
                </td>
                <td>
                  <span className="adm-strong">{order.customerName}</span>
                  <span className="adm-sub">{order.customerEmail}</span>
                </td>
                <td className="adm-people">{order.peopleSummary}</td>
                <td className="adm-num">{order.itemCount}</td>
                <td className="adm-num adm-strong">{money(order.totalCents)}</td>
                <td>
                  <span className="adm-tags">
                    <StatusPill status={order.status} />
                    {order.isDemo && <DemoBadge />}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <ul className="adm-cards" aria-label={label} data-testid={testId} role="list">
      {orders.map((order) => (
        <li key={order.id} className={`adm-ocard${order.status === 'paid' ? ' adm-ocard--ready' : ''}`} data-testid={`order-row-${order.id}`} data-status={order.status}>
          <div className="adm-ocard__top">
            <span className="adm-ocard__idrow">
              <OrderLink order={order} state={state} />
              <span className="adm-tags">
                <StatusPill status={order.status} />
                {order.isDemo && <DemoBadge />}
              </span>
            </span>
            <span className="adm-ocard__total">{money(order.totalCents)}</span>
          </div>
          <p className="adm-ocard__who">{order.customerName}</p>
          <p className="adm-ocard__people">{order.peopleSummary}</p>
          <p className="adm-ocard__meta">
            {plural(order.itemCount, 'shirt')} · <When iso={order.createdAt} />
          </p>
        </li>
      ))}
    </ul>
  );
}
