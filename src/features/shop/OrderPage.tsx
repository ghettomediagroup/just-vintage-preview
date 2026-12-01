/**
 * One order (route /orders/:orderId?t=<token>): where it is (placed, paid, printing, shipped,
 * delivered, or cancelled), tracking once shipped, and what was ordered. The token in the link is
 * the only key, so anyone with the link can see it; the page shows the city and state only.
 */
import type { RefObject } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { ExternalIcon } from '../../components/Icons';
import type { OrderStatus, PublicOrder } from '../../types/commerce';
import {
  DemoBadge,
  formatDate,
  formatDateTime,
  MoneyRows,
  OrderItems,
  orderMoneyRows,
  ShopLoading,
  ShopNotice,
  StatusBadge,
} from './shopUi';
import { useFocusOnReady, useOrder } from './useOrder';
import './shop.css';

interface Step {
  key: StepKey | 'cancelled';
  label: string;
  state: 'done' | 'current' | 'upcoming' | 'cancelled';
  at?: string;
  note?: string;
}

/** Which milestone each status sits on. */
const CURRENT_STEP: Record<Exclude<OrderStatus, 'cancelled'>, StepKey> = {
  pending_payment: 'paid',
  requested: 'paid',
  paid: 'paid',
  in_production: 'in_production',
  shipped: 'shipped',
  delivered: 'delivered',
};

type StepKey = 'created' | 'paid' | 'in_production' | 'shipped' | 'delivered';

const BASE_STEPS: Array<{ key: StepKey; label: string }> = [
  { key: 'created', label: 'Order placed' },
  { key: 'paid', label: 'Paid' },
  { key: 'in_production', label: 'Printing' },
  { key: 'shipped', label: 'Shipped' },
  { key: 'delivered', label: 'Delivered' },
];

/**
 * The milestones shown on the order page. Steps before the order's status are done, the status
 * itself is the current step (delivered is simply done), and later steps are still to come.
 * A cancelled order shows the milestones it reached, then the cancellation.
 */
export function buildSteps(order: PublicOrder): Step[] {
  const timeAt = (key: StepKey | 'cancelled') =>
    key === 'created' ? order.createdAt : order.timeline.filter((t) => t.status === key).at(-1)?.at;

  if (order.status === 'cancelled') {
    const reached = new Set<string>(order.timeline.map((t) => t.status));
    const steps: Step[] = BASE_STEPS.filter((s) => s.key === 'created' || reached.has(s.key)).map((s) => ({
      key: s.key,
      label: s.label,
      state: 'done',
      at: timeAt(s.key),
    }));
    steps.push({ key: 'cancelled', label: 'Cancelled', state: 'cancelled', at: timeAt('cancelled') });
    return steps;
  }

  const current = BASE_STEPS.findIndex((s) => s.key === CURRENT_STEP[order.status as Exclude<OrderStatus, 'cancelled'>]);
  return BASE_STEPS.map((s, index) => {
    const state: Step['state'] =
      index < current || (index === current && s.key === 'delivered') ? 'done' : index === current ? 'current' : 'upcoming';
    const step: Step = { key: s.key, label: s.label, state };
    if (state !== 'upcoming') step.at = timeAt(s.key);
    if (s.key === 'paid') {
      if (order.status === 'requested') {
        step.label = 'Waiting for payment';
        step.at = undefined;
        step.note = 'We will email you a secure payment link. Printing starts once it is paid.';
      } else if (order.status === 'pending_payment') {
        step.label = 'Payment not confirmed yet';
        step.at = undefined;
        step.note = 'If you just paid, refresh in a moment.';
      } else if (order.isDemo) {
        step.note = 'Demo order, no card charged.';
      } else if (state === 'current') {
        step.note = `Next up: printing. ${order.productionTimeText}`;
      }
    }
    if (s.key === 'in_production' && state === 'current') step.note = order.productionTimeText;
    return step;
  });
}

const STATE_TEXT: Record<Step['state'], string> = {
  done: 'Completed',
  current: 'Current step',
  upcoming: 'Not yet',
  cancelled: 'Cancelled',
};

export function OrderPage() {
  const { orderId = '' } = useParams();
  const [params] = useSearchParams();
  const location = useLocation();
  const token = params.get('t') ?? '';
  const passed = (location.state as { order?: PublicOrder } | null)?.order;
  const load = useOrder(orderId, token, { initial: passed });
  const headingRef = useFocusOnReady(load);

  let content;
  if (load.state === 'missing') {
    content = (
      <ShopNotice
        eyebrow="Your order"
        title={orderId ? `Order ${orderId}` : 'Order not found'}
        titleRef={headingRef}
        testId="order-missing-token"
        actions={
          <Link className="btn btn-primary" to={`/orders${orderId ? `?order=${encodeURIComponent(orderId)}` : ''}`}>
            Look up this order
          </Link>
        }
      >
        <p>This link is missing its private key. Open the link from your confirmation, or look the order up with its number and your email.</p>
      </ShopNotice>
    );
  } else if (load.state === 'loading') {
    content = <ShopLoading label="Loading your order…" />;
  } else if (load.state === 'not-found') {
    content = (
      <ShopNotice
        eyebrow="Your order"
        title="We could not find that order"
        titleRef={headingRef}
        testId="order-not-found"
        actions={
          <>
            <Link className="btn btn-primary" to="/orders">
              Track your order
            </Link>
            <Link className="btn btn-quiet" to="/design">
              Design your shirt
            </Link>
          </>
        }
      >
        <p>
          The link may be incomplete or out of date. Look the order up with its number (it starts with JV-) and the email used to
          place it.
        </p>
      </ShopNotice>
    );
  } else if (load.state === 'error') {
    content = (
      <ShopNotice
        eyebrow="Your order"
        title="We could not load this order"
        titleRef={headingRef}
        testId="order-unreachable"
        actions={
          <button type="button" className="btn btn-primary" onClick={load.retry}>
            Try again
          </button>
        }
      >
        <p>{load.message}</p>
      </ShopNotice>
    );
  } else {
    content = <OrderDetail order={load.order} headingRef={headingRef} refreshing={load.refreshing} onRefresh={load.retry} />;
  }

  return <div className="shop-page container">{content}</div>;
}

function OrderDetail({
  order,
  headingRef,
  refreshing,
  onRefresh,
}: {
  order: PublicOrder;
  headingRef: RefObject<HTMLHeadingElement | null>;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const steps = buildSteps(order);
  const shipped = (order.status === 'shipped' || order.status === 'delivered') && order.tracking;
  return (
    <article className="order" aria-labelledby="order-title" data-testid="order-page">
      <header className="order__head">
        <p className="eyebrow">Your order</p>
        <h1 id="order-title" className="order__title" ref={headingRef} tabIndex={-1}>
          Order <span className="order__id">{order.id}</span>
        </h1>
        <div className="order__meta">
          <StatusBadge status={order.status} />
          {order.isDemo ? <DemoBadge /> : null}
          <span className="order__placed">Placed {formatDate(order.createdAt)}</span>
        </div>
      </header>

      <div className="order__layout">
        <section className="order__status" aria-labelledby="order-status-title">
          <div className="order__status-head">
            <h2 id="order-status-title" className="shop-section-title">
              Order status
            </h2>
            <button type="button" className="cart-textbtn" onClick={onRefresh} aria-disabled={refreshing || undefined}>
              {refreshing ? 'Checking…' : 'Refresh'}
            </button>
          </div>
          <ol className="timeline" data-testid="order-timeline">
            {steps.map((step) => (
              <li
                key={step.key}
                className={`timeline__step timeline__step--${step.state}`}
                aria-current={step.state === 'current' ? 'step' : undefined}
              >
                <span className="timeline__dot" aria-hidden="true">
                  {step.state === 'done' ? (
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                  ) : step.state === 'cancelled' ? (
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
                      <path d="M7 7l10 10M17 7L7 17" />
                    </svg>
                  ) : null}
                </span>
                <div className="timeline__text">
                  <p className="timeline__label">
                    {step.label}
                    <span className="visually-hidden">, {STATE_TEXT[step.state]}</span>
                  </p>
                  {step.at ? (
                    <p className="timeline__time">
                      <time dateTime={step.at}>{formatDateTime(step.at)}</time>
                    </p>
                  ) : null}
                  {step.note ? <p className="timeline__note">{step.note}</p> : null}
                  {step.key === 'shipped' && shipped && order.tracking ? (
                    <p className="timeline__tracking" data-testid="order-tracking">
                      {order.tracking.carrier} · <span className="timeline__tracking-number">{order.tracking.number}</span>
                      {order.tracking.url ? (
                        <>
                          {' '}
                          <a href={order.tracking.url} target="_blank" rel="noopener noreferrer" className="timeline__track-link">
                            Track the package
                            <ExternalIcon className="timeline__track-icon" />
                            <span className="visually-hidden"> (opens in a new tab)</span>
                          </a>
                        </>
                      ) : null}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
          {order.status === 'cancelled' ? (
            <p className="order__cancelled-note">This order was cancelled and will not be printed or shipped.</p>
          ) : null}
        </section>

        <section className="order__items" aria-labelledby="order-items-title">
          <h2 id="order-items-title" className="shop-section-title">
            What you ordered
          </h2>
          <OrderItems items={order.items} />
          <MoneyRows rows={orderMoneyRows(order)} className="order__money" />
          <dl className="order__facts">
            {order.shipToSummary ? (
              <div>
                <dt>Shipping to</dt>
                <dd>{order.shipToSummary}</dd>
              </div>
            ) : null}
            <div>
              <dt>Production</dt>
              <dd>{order.productionTimeText}</dd>
            </div>
            {order.customerName ? (
              <div>
                <dt>Ordered by</dt>
                <dd>{order.customerName}</dd>
              </div>
            ) : null}
          </dl>
        </section>
      </div>

      <section className="order__help" aria-labelledby="order-help-title">
        <h2 id="order-help-title" className="shop-section-title">
          Questions about this order?
        </h2>
        <p>
          Keep your order number, <strong>{order.id}</strong>, handy. Reply to any email we send about this order and it reaches
          the shop. {order.isDemo ? 'Demo orders are not printed or shipped. ' : ''}See{' '}
          <Link to="/shipping-returns">shipping and returns</Link> for misprints, damage or the wrong item.
        </p>
      </section>
    </article>
  );
}
