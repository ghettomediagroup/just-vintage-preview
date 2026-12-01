/**
 * Track your order (route /orders): look an order up with its number and email, or open one of the
 * orders placed in this browser.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { api, ApiError } from '../../lib/api';
import { formatMoney } from '../../lib/pricing';
import { ErrorGlyph, TextField } from './fields';
import { forgetAllOrders, isOrderId, isOrderToken, useRememberedOrders } from './orderHistory';
import { formatDate, shirts } from './shopUi';
import { isPublicOrder } from './useOrder';
import './shop.css';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Accepts "jv-7k2m9q", "JV 7K2M9Q" or "7K2M9Q" and returns "JV-7K2M9Q". */
export function normalizeOrderNumber(value: string): string {
  const compact = value.trim().toUpperCase().replace(/[\s_-]+/g, '');
  const body = compact.startsWith('JV') && compact.length === 8 ? compact.slice(2) : compact;
  return body.length === 6 ? `JV-${body}` : value.trim().toUpperCase();
}

interface Errors {
  orderId?: string;
  email?: string;
}

function validate(orderId: string, email: string): Errors {
  const errors: Errors = {};
  if (!orderId.trim()) errors.orderId = 'Enter your order number. It starts with JV-.';
  else if (!isOrderId(normalizeOrderNumber(orderId))) errors.orderId = 'Order numbers look like JV-7K2M9Q: JV- and six letters or numbers.';
  if (!email.trim()) errors.email = 'Enter the email used to place the order.';
  else if (!EMAIL_PATTERN.test(email.trim())) errors.email = 'Enter an email address like name@example.com.';
  return errors;
}

export function TrackOrderPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const remembered = useRememberedOrders();
  const [orderId, setOrderId] = useState(() => params.get('order') ?? '');
  const [email, setEmail] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const pending = useRef(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const errors = attempted ? validate(orderId, email) : {};

  useEffect(() => {
    if (focusRequest === 0) return;
    const firstInvalid = validate(orderId, email);
    const target = firstInvalid.orderId ? 'track-order' : firstInvalid.email ? 'track-email' : null;
    if (target) document.getElementById(target)?.focus();
    else errorRef.current?.focus();
    // Runs only when a submit asks for it; the field values are read as they are at that moment.
  }, [focusRequest]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending.current) return;
    setAttempted(true);
    setServerError(null);
    if (Object.keys(validate(orderId, email)).length > 0) {
      setFocusRequest((n) => n + 1);
      return;
    }
    const id = normalizeOrderNumber(orderId);
    pending.current = true;
    setBusy(true);
    try {
      const result = await api.lookup(id, email.trim());
      if (!result || !isPublicOrder(result.order) || !isOrderToken(result.token)) {
        throw new ApiError('We could not reach the store right now. Please try again in a moment.', 0);
      }
      navigate(`/orders/${encodeURIComponent(result.order.id)}?t=${encodeURIComponent(result.token)}`, {
        state: { order: result.order },
      });
    } catch (error) {
      pending.current = false;
      setBusy(false);
      setServerError(
        error instanceof ApiError && error.status === 404
          ? 'We could not find an order with that number and email. Check both and try again.'
          : error instanceof ApiError
            ? error.message
            : 'We could not reach the store right now. Please try again in a moment.',
      );
      setFocusRequest((n) => n + 1);
    }
  };

  return (
    <div className="shop-page container" data-testid="track-page">
      <header className="shop-head">
        <p className="eyebrow">Orders</p>
        <h1 className="shop-head__title">Track your order</h1>
        <p className="shop-head__intro">See where your shirts are, from printing to your door.</p>
      </header>

      <div className="track-layout">
        <section className="track-card" aria-labelledby="track-form-title">
          <h2 id="track-form-title" className="shop-section-title">
            Look up an order
          </h2>
          <p className="track-card__help">Use the order number from your confirmation and the email you ordered with.</p>
          <form className="track-form" noValidate onSubmit={submit} data-testid="track-form">
            <TextField
              id="track-order"
              label="Order number"
              placeholder="JV-7K2M9Q"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              value={orderId}
              onValue={(value) => {
                setOrderId(value);
                setServerError(null);
              }}
              onBlur={() => orderId.trim() && setOrderId((v) => normalizeOrderNumber(v))}
              error={errors.orderId}
              maxLength={12}
            />
            <TextField
              id="track-email"
              label="Email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="off"
              spellCheck={false}
              value={email}
              onValue={(value) => {
                setEmail(value);
                setServerError(null);
              }}
              error={errors.email}
              maxLength={254}
            />
            {serverError ? (
              <div className="co-server-error" role="alert" tabIndex={-1} ref={errorRef} data-testid="track-error">
                <ErrorGlyph />
                <div>
                  <p>{serverError}</p>
                </div>
              </div>
            ) : null}
            <button type="submit" className="btn btn-primary track-form__submit" aria-disabled={busy || undefined} data-testid="track-submit">
              {busy ? 'Looking up your order…' : 'Find my order'}
            </button>
          </form>
        </section>

        <section className="track-device" aria-labelledby="device-orders-title" data-testid="device-orders">
          <h2 id="device-orders-title" className="shop-section-title">
            Orders from this device
          </h2>
          {remembered.length === 0 ? (
            <p className="track-device__empty">
              Orders you place in this browser are listed here, so you can open them without looking them up.{' '}
              <Link to="/cart">Go to your cart</Link>
            </p>
          ) : (
            <>
              <ul className="track-device__list" role="list">
                {remembered.map((order) => (
                  <li key={order.id} className="track-device__item">
                    <Link
                      to={`/orders/${encodeURIComponent(order.id)}?t=${encodeURIComponent(order.token)}`}
                      className="track-device__link"
                      data-testid={`device-order-${order.id}`}
                    >
                      <span className="track-device__id">{order.id}</span>
                      <span className="track-device__meta">
                        {formatDate(order.createdAt)} · {shirts(order.itemCount)} · {formatMoney(order.totalCents)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="track-device__note">
                Kept in this browser only.{' '}
                <button type="button" className="cart-textbtn" onClick={() => forgetAllOrders()}>
                  Clear this list
                </button>
              </p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
