/**
 * Order confirmation (route /ordered?ref=<orderId>&t=<token>). Shown after a demo or request
 * order, and where Stripe sends the shopper back after paying. Loading the order also confirms a
 * Stripe payment on the server; once the order shows paid, the cart kept for it is cleared.
 */
import { Link, useSearchParams } from 'react-router';
import { useDocumentTitle } from '../../components/documentTitle';
import { clearCart } from '../../lib/cart';
import type { PublicOrder } from '../../types/commerce';
import { clearCheckoutDraft } from './checkout';
import { clearPendingCheckout, getPendingCheckout } from './orderHistory';
import { DemoBadge, formatDateTime, MoneyRows, OrderItems, orderMoneyRows, ShopLoading, ShopNotice } from './shopUi';
import { useFocusOnReady, useOrder, type OrderLoad } from './useOrder';
import './shop.css';

const PAID_OR_LATER = new Set(['paid', 'in_production', 'shipped', 'delivered']);

/** After a Stripe payment, the cart that was kept for this order is cleared once it shows paid. */
function settleStripeCheckout(order: PublicOrder) {
  if (getPendingCheckout() !== order.id) return;
  if (PAID_OR_LATER.has(order.status)) {
    clearCart();
    clearCheckoutDraft();
    clearPendingCheckout();
  } else if (order.status === 'cancelled') {
    clearPendingCheckout();
  }
}

export function OrderedPage() {
  const [params] = useSearchParams();
  const ref = params.get('ref') ?? '';
  const token = params.get('t') ?? '';
  const load = useOrder(ref, token, { onLoaded: settleStripeCheckout });
  return (
    <div className="shop-page shop-page--narrow container" data-testid="ordered-page">
      <OrderedContent load={load} />
    </div>
  );
}

/** The tab title says what the page says (the route's own title is neutral while the order loads). */
function titleFor(load: OrderLoad): string {
  if (load.state === 'ready') {
    if (load.order.status === 'pending_payment') return 'Payment not confirmed yet';
    if (load.order.status === 'cancelled') return `Order ${load.order.id} cancelled`;
    return load.order.status === 'requested' ? `Order ${load.order.id} requested` : `Order ${load.order.id} confirmed`;
  }
  if (load.state === 'not-found') return 'Order not found';
  return 'Order confirmation';
}

function OrderedContent({ load }: { load: OrderLoad }) {
  const headingRef = useFocusOnReady(load);
  useDocumentTitle(titleFor(load));

  if (load.state === 'missing') {
    return (
      <ShopNotice
        eyebrow="Order confirmation"
        title="This confirmation link is incomplete"
        titleRef={headingRef}
        actions={
          <Link className="btn btn-primary" to="/orders">
            Track your order
          </Link>
        }
      >
        <p>Open the link from your order again, or look up your order with its number and your email.</p>
      </ShopNotice>
    );
  }
  if (load.state === 'loading') return <ShopLoading label="Loading your order…" />;
  if (load.state === 'not-found') {
    return (
      <ShopNotice
        eyebrow="Order confirmation"
        title="We could not find that order"
        titleRef={headingRef}
        testId="order-not-found"
        actions={
          <Link className="btn btn-primary" to="/orders">
            Track your order
          </Link>
        }
      >
        <p>The link may be incomplete. You can look up an order with its number and the email used to place it.</p>
      </ShopNotice>
    );
  }
  if (load.state === 'error') {
    return (
      <ShopNotice
        eyebrow="Order confirmation"
        title="We could not load your order"
        titleRef={headingRef}
        testId="order-unreachable"
        actions={
          <>
            <button type="button" className="btn btn-primary" onClick={load.retry}>
              Try again
            </button>
            <Link className="btn btn-quiet" to="/orders">
              Track your order
            </Link>
          </>
        }
      >
        <p>{load.message}</p>
        <p>If you placed an order, it is safe. Your order number and link still work once the store can be reached.</p>
      </ShopNotice>
    );
  }

  const { order, token } = load;
  const orderPath = `/orders/${encodeURIComponent(order.id)}?t=${encodeURIComponent(token)}`;

  if (order.status === 'pending_payment') {
    return (
      <ShopNotice
        eyebrow={`Order ${order.id}`}
        title="Payment not confirmed yet"
        titleRef={headingRef}
        testId="order-pending"
        actions={
          <>
            <button type="button" className="btn btn-primary" onClick={load.retry} aria-disabled={load.refreshing || undefined}>
              {load.refreshing ? 'Checking…' : 'Try again'}
            </button>
            <Link className="btn btn-quiet" to="/cart">
              Back to your cart
            </Link>
          </>
        }
      >
        <p>
          If you just paid, it can take a moment for the payment to confirm. Check again in a few seconds. Your cart is
          still saved, so you can return to it and try paying again.
        </p>
      </ShopNotice>
    );
  }

  if (order.status === 'cancelled') {
    return (
      <ShopNotice
        eyebrow={`Order ${order.id}`}
        title="This order was cancelled"
        titleRef={headingRef}
        testId="order-cancelled"
        actions={
          <>
            <Link className="btn btn-primary" to="/cart">
              Go to your cart
            </Link>
            <Link className="btn btn-quiet" to={orderPath}>
              View the order
            </Link>
          </>
        }
      >
        <p>No payment was taken for it. If the payment page timed out, your cart may still hold your shirts.</p>
      </ShopNotice>
    );
  }

  const requested = order.status === 'requested';
  const count = order.items.reduce((n, item) => n + item.qty, 0);

  return (
    <article className="ordered" aria-labelledby="ordered-title" data-testid="order-confirmation">
      <header className="ordered__head">
        <span className="ordered__check" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
        <p className="eyebrow">{requested ? 'Order request received' : order.isDemo ? 'Demo order placed' : 'Order confirmed'}</p>
        <h1 id="ordered-title" className="ordered__title" ref={headingRef} tabIndex={-1}>
          Thank you
          {order.customerName ? <span className="ordered__name">, {firstName(order.customerName)}</span> : null}
        </h1>
        <p className="ordered__number">
          <span className="ordered__number-label">Order number</span>
          <strong data-testid="order-number">{order.id}</strong>
        </p>
        {order.isDemo ? <DemoBadge /> : null}
        <p className="ordered__lede">
          {order.isDemo
            ? 'This was a demo order in the preview store. No card was charged, and nothing will be printed or shipped.'
            : requested
              ? 'We will email you a secure payment link to confirm your order. Printing starts once it is paid.'
              : 'Your payment went through. Here is what happens next.'}
        </p>
      </header>

      <section className="ordered__next" aria-labelledby="ordered-next-title">
        <h2 id="ordered-next-title" className="shop-section-title">
          What happens next
        </h2>
        <ol className="ordered__steps">
          {requested ? (
            <li>
              <strong>Payment link.</strong> Watch your inbox for a secure link to pay for {count === 1 ? 'your shirt' : 'your shirts'}.
            </li>
          ) : (
            <li>
              <strong>{order.isDemo ? 'Recorded.' : 'Paid.'}</strong>{' '}
              {order.isDemo ? 'The order is saved so you can see how ordering works.' : `Payment received ${formatDateTime(order.paidAt ?? order.createdAt)}.`}
            </li>
          )}
          <li>
            <strong>Printing.</strong> {order.productionTimeText}
          </li>
          <li>
            <strong>Shipping.</strong> When it ships, the tracking number appears on your order page.
          </li>
        </ol>
      </section>

      <section className="ordered__items" aria-labelledby="ordered-items-title">
        <h2 id="ordered-items-title" className="shop-section-title">
          Your order
        </h2>
        <OrderItems items={order.items} />
        <MoneyRows rows={orderMoneyRows(order)} className="ordered__money" />
        {order.shipToSummary ? (
          <p className="ordered__shipto">
            <span className="ordered__shipto-label">Shipping to</span> {order.shipToSummary}
          </p>
        ) : null}
      </section>

      <div className="ordered__actions">
        <Link className="btn btn-primary" to={orderPath} data-testid="order-page-link">
          View your order page
        </Link>
        <Link className="btn btn-quiet" to="/orders">
          Track your order
        </Link>
        <Link className="btn btn-quiet" to="/design">
          Design another shirt
        </Link>
      </div>
      <p className="ordered__keep">
        Keep your order number. Your order page link is saved in this browser under{' '}
        <Link to="/orders">Track your order</Link>, and you can look the order up anywhere with its number and your email.
      </p>
    </article>
  );
}

function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? '';
  return first.length > 0 && first.length <= 30 ? first : name.trim();
}
