/** Dashboard: store mode banners, the day's numbers, orders ready to print, requests and the latest orders. */
import { useEffect } from 'react';
import { Link } from 'react-router';
import { api } from '../../lib/api';
import type { AdminOrderSummary, AdminStats } from '../../types/commerce';
import { useAdmin, useAdminData, usePageHeading } from './adminContext';
import { money, plural } from './format';
import { PrintIcon } from './icons';
import { OrderList } from './OrderList';
import { LoadError, Loading } from './ui';

interface StatCard {
  key: keyof AdminStats;
  label: string;
  value: (stats: AdminStats) => string;
  /** Orders tab that lists these orders. */
  tab?: string;
  hint: string;
}

/**
 * The store counts "today" from midnight UTC. Says when that was on the owner's clock,
 * for example "Since 6:00 PM yesterday" in Chicago.
 */
export function todayHint(now: Date = new Date()): string {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (start.getHours() === 0 && start.getMinutes() === 0) return 'Since midnight';
  const time = start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return start.getDate() === now.getDate() ? `Since ${time} today` : `Since ${time} yesterday`;
}

const STAT_CARDS: StatCard[] = [
  { key: 'ordersToday', label: 'Orders today', value: (s) => String(s.ordersToday), hint: '' },
  { key: 'revenueLast7DaysCents', label: 'Revenue', value: (s) => money(s.revenueLast7DaysCents), hint: 'Paid orders, last 7 days. Demo orders not counted.' },
  { key: 'toPrint', label: 'To print', value: (s) => String(s.toPrint), tab: 'paid', hint: 'Paid, waiting to print' },
  { key: 'inProduction', label: 'Printing', value: (s) => String(s.inProduction), tab: 'in_production', hint: 'Being printed now' },
  { key: 'awaitingPayment', label: 'Awaiting payment', value: (s) => String(s.awaitingPayment), hint: 'Requests and unfinished card checkouts' },
  { key: 'shippedLast7Days', label: 'Shipped', value: (s) => String(s.shippedLast7Days), tab: 'shipped', hint: 'Last 7 days' },
];

function StatsGrid({ stats }: { stats: AdminStats }) {
  return (
    <ul className="adm-stats" role="list" data-testid="stats">
      {STAT_CARDS.map((card) => {
        const content = (
          <>
            <span className="adm-stat__label">{card.label}</span>
            <span className="adm-stat__value" data-testid={`stat-${card.key}`}>
              {card.value(stats)}
            </span>
            <span className="adm-stat__hint">{card.key === 'ordersToday' ? todayHint() : card.hint}</span>
          </>
        );
        const highlight = card.key === 'toPrint' && stats.toPrint > 0;
        return (
          <li key={card.key} className={`adm-stat${highlight ? ' adm-stat--hot' : ''}`}>
            {card.tab ? (
              <Link to={`/admin/orders?status=${card.tab}`} className="adm-stat__link">
                {content}
              </Link>
            ) : (
              <div className="adm-stat__box">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const byOldest = (a: AdminOrderSummary, b: AdminOrderSummary) => a.createdAt.localeCompare(b.createdAt);

export function DashboardPage() {
  const heading = usePageHeading('Dashboard');
  const { setToPrint, role } = useAdmin();
  const isOwner = role === 'owner';
  const stats = useAdminData(() => api.admin.stats(), []);
  const orders = useAdminData(() => api.admin.orders({ status: 'all' }), []);
  const settings = useAdminData(() => api.admin.settings(), []);

  useEffect(() => {
    if (stats.data) setToPrint(stats.data.toPrint);
  }, [stats.data, setToPrint]);

  const all = orders.data?.orders ?? [];
  const ready = all.filter((o) => o.status === 'paid').sort(byOldest);
  const requests = all.filter((o) => o.status === 'requested').sort(byOldest);
  const latest = all.slice(0, 6);
  const s = settings.data;

  return (
    <section className="adm-page" aria-labelledby="adm-dash-title">
      <div className="adm-page__head">
        <h1 id="adm-dash-title" ref={heading} tabIndex={-1} className="adm-page__title">
          Dashboard
        </h1>
      </div>

      {s && s.mode === 'demo' && (
        <div className="adm-banner adm-banner--demo" data-testid="demo-banner">
          <p>
            <strong>Demo mode: orders are not charged.</strong>{' '}
            {isOwner ? (
              <>
                Switch to request or Stripe in <Link to="/admin/settings">Settings</Link>.
              </>
            ) : (
              'Do not print demo orders. The owner switches the store to real payments.'
            )}
          </p>
        </div>
      )}
      {s && !s.acceptingOrders && (
        <div className="adm-banner adm-banner--warn" data-testid="paused-banner">
          <p>
            <strong>Ordering is paused.</strong>{' '}
            {isOwner ? (
              <>
                Shoppers cannot check out until you turn ordering back on in <Link to="/admin/settings">Settings</Link>.
              </>
            ) : (
              'Shoppers cannot check out until the owner turns ordering back on.'
            )}
          </p>
        </div>
      )}
      {s && s.mode === 'stripe' && !s.stripeConfigured && (
        <div className="adm-banner adm-banner--warn" data-testid="stripe-missing-banner">
          <p>
            <strong>Card payments are not connected.</strong> Stripe is selected, but the store server has no Stripe key yet, so new orders
            arrive as requests.{isOwner && (
              <>
                {' '}
                See <Link to="/admin/settings">Settings</Link>.
              </>
            )}
          </p>
        </div>
      )}
      {settings.error !== undefined && !s && <LoadError error={settings.error} onRetry={settings.reload} what="the store settings" />}

      <h2 className="visually-hidden">At a glance</h2>
      {stats.data ? (
        <StatsGrid stats={stats.data} />
      ) : stats.error !== undefined ? (
        <LoadError error={stats.error} onRetry={stats.reload} what="the numbers" />
      ) : (
        <Loading>Loading the numbers…</Loading>
      )}

      <div className="adm-dash-grid">
        <section className="adm-panel" aria-labelledby="adm-ready-title" data-testid="ready-to-print">
          <div className="adm-panel__head">
            <h2 id="adm-ready-title" className="adm-panel__title">
              Ready to print
              {orders.data && <span className="adm-count">{ready.length}</span>}
            </h2>
            {ready.length > 0 && (
              <Link
                to={`/admin/print?ids=${ready.map((o) => encodeURIComponent(o.id)).join(',')}`}
                className="btn btn-secondary btn-small"
                data-testid="print-all"
              >
                <PrintIcon />
                {ready.length === 1 ? 'Print production sheet' : `Print all ${ready.length} sheets`}
              </Link>
            )}
          </div>
          {orders.data ? (
            ready.length ? (
              <>
                <p className="adm-panel__hint">Oldest first, so orders print in the order they came in.</p>
                <OrderList orders={ready} fromLabel="Dashboard" label="Orders ready to print" layout="cards" testId="ready-list" />
              </>
            ) : (
              <p className="adm-empty">Nothing waiting to print. Paid orders show up here.</p>
            )
          ) : orders.error !== undefined ? (
            <LoadError error={orders.error} onRetry={orders.reload} what="orders" />
          ) : (
            <Loading>Loading orders…</Loading>
          )}
        </section>

        <section className="adm-panel" aria-labelledby="adm-latest-title" data-testid="latest-orders">
          <div className="adm-panel__head">
            <h2 id="adm-latest-title" className="adm-panel__title">
              Latest orders
            </h2>
            <Link to="/admin/orders?status=all" className="adm-link adm-panel__more">
              See all orders
            </Link>
          </div>
          {orders.data ? (
            latest.length ? (
              <OrderList orders={latest} fromLabel="Dashboard" label="Latest orders" layout="cards" testId="latest-list" />
            ) : (
              <p className="adm-empty">No orders yet. They show up here as soon as someone checks out.</p>
            )
          ) : orders.error !== undefined ? null : (
            <Loading>Loading orders…</Loading>
          )}
        </section>
      </div>

      {requests.length > 0 && (
        <section className="adm-panel" aria-labelledby="adm-req-title" data-testid="requests">
          <div className="adm-panel__head">
            <h2 id="adm-req-title" className="adm-panel__title">
              Requests to follow up
              <span className="adm-count">{requests.length}</span>
            </h2>
          </div>
          <p className="adm-panel__hint">
            {plural(requests.length, 'customer')} asked to order. Send each one a payment link, then open the order and choose Mark paid.
          </p>
          <OrderList orders={requests} fromLabel="Dashboard" label="Requests to follow up" layout="cards" testId="requests-list" />
        </section>
      )}
    </section>
  );
}
