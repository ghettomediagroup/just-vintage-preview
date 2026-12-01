/**
 * Checkout on the cart page. What it asks for depends on the store's payment mode:
 * demo and request take a US shipping address here; stripe collects the address and card on
 * Stripe's own page, so only name, email and phone are asked here.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, ApiError } from '../../lib/api';
import { clearCart } from '../../lib/cart';
import { formatMoney } from '../../lib/pricing';
import type { CartLine, CartTotals, PaymentMode } from '../../types/commerce';
import {
  buildCheckoutRequest,
  cartProblem,
  cleanZip,
  clearCheckoutDraft,
  FIELD_ORDER,
  LIMITS,
  loadCheckoutDraft,
  needsAddress,
  saveCheckoutDraft,
  US_STATES,
  US_TERRITORIES,
  validateCheckout,
  type CheckoutFields,
  type FieldErrors,
  type FieldName,
} from './checkout';
import { ErrorGlyph, SelectField, TextAreaField, TextField } from './fields';
import { isOrderId, isOrderToken, rememberOrder, setPendingCheckout } from './orderHistory';

export const FIELD_IDS: Record<FieldName, string> = {
  name: 'co-name',
  email: 'co-email',
  phone: 'co-phone',
  shipName: 'co-ship-name',
  line1: 'co-line1',
  line2: 'co-line2',
  city: 'co-city',
  state: 'co-state',
  postalCode: 'co-zip',
  notes: 'co-notes',
  acknowledged: 'co-ack',
};

export const SUBMIT_LABELS: Record<PaymentMode, { idle: string; busy: string }> = {
  demo: { idle: 'Place demo order', busy: 'Placing your demo order…' },
  request: { idle: 'Request my order', busy: 'Sending your request…' },
  stripe: { idle: 'Continue to secure payment', busy: 'Opening secure payment…' },
};

/** Only follow a payment link to a real web address. */
function safeRedirect(url: string): string | null {
  try {
    const parsed = new URL(url, window.location.href);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

export interface CheckoutFormProps {
  lines: CartLine[];
  totals: CartTotals;
  mode: PaymentMode;
  /** Called just before the cart is cleared after a demo or request order, so the page can show progress. */
  onPlaced: () => void;
}

export function CheckoutForm({ lines, totals, mode, onPlaced }: CheckoutFormProps) {
  const navigate = useNavigate();
  const [fields, setFields] = useState<CheckoutFields>(loadCheckoutDraft);
  /** The package name follows the contact name until the shopper types their own. */
  const [shipNameEdited, setShipNameEdited] = useState(() => {
    const draft = loadCheckoutDraft();
    return draft.shipName !== '' && draft.shipName !== draft.name;
  });
  const [attempted, setAttempted] = useState(false);
  const [summaryRequest, setSummaryRequest] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  /** Bumped when a server error should take focus (after it renders). */
  const [errorFocus, setErrorFocus] = useState(0);
  const busy = useRef(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const serverErrorRef = useRef<HTMLDivElement>(null);
  const address = needsAddress(mode);
  const labels = SUBMIT_LABELS[mode];

  const errors: FieldErrors = attempted ? validateCheckout(fields, mode) : {};
  const errorList = FIELD_ORDER.filter((f) => errors[f]);

  useEffect(() => {
    saveCheckoutDraft(fields);
  }, [fields]);

  useEffect(() => {
    if (errorFocus === 0) return;
    serverErrorRef.current?.focus();
  }, [errorFocus]);

  // A failed submit moves focus to the list of problems.
  useEffect(() => {
    if (summaryRequest === 0) return;
    summaryRef.current?.focus();
  }, [summaryRequest]);

  const set = (field: Exclude<FieldName, 'acknowledged'>) => (value: string) => {
    setServerError(null);
    setFields((current) => {
      const next = { ...current, [field]: value };
      if (field === 'name' && !shipNameEdited) next.shipName = value;
      return next;
    });
    if (field === 'shipName') setShipNameEdited(value !== '');
  };

  const focusField = (field: FieldName) => {
    const el = document.getElementById(FIELD_IDS[field]);
    if (!el) return;
    el.focus();
    el.scrollIntoView?.({ block: 'center' });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy.current) return;
    setAttempted(true);
    setServerError(null);
    const found = validateCheckout(fields, mode);
    if (Object.keys(found).length > 0) {
      setSummaryRequest((n) => n + 1);
      return;
    }
    const problem = cartProblem(lines);
    if (problem) {
      setServerError(problem);
      setErrorFocus((n) => n + 1);
      return;
    }

    busy.current = true;
    setSubmitting(true);
    try {
      const response = await api.checkout(buildCheckoutRequest(lines, fields, mode));
      if (!response || !isOrderId(response.orderId) || !isOrderToken(response.token)) {
        throw new ApiError('The store sent an answer we did not understand. Please try again.', 500);
      }
      const { orderId, token } = response;
      rememberOrder({
        id: orderId,
        token,
        createdAt: new Date().toISOString(),
        totalCents: totals.totalCents,
        itemCount: totals.itemCount,
      });
      if (response.redirect) {
        const url = safeRedirect(response.redirect);
        if (!url) throw new ApiError('We could not start the payment. Please try again.', 502);
        // The cart stays until the confirmation page shows this order paid.
        setPendingCheckout(orderId);
        window.location.assign(url);
        return;
      }
      onPlaced();
      clearCart();
      clearCheckoutDraft();
      navigate(`/ordered?ref=${encodeURIComponent(orderId)}&t=${encodeURIComponent(token)}`);
    } catch (error) {
      busy.current = false;
      setSubmitting(false);
      setServerError(
        error instanceof ApiError ? error.message : 'Something went wrong while placing your order. Please try again.',
      );
      setErrorFocus((n) => n + 1);
    }
  };

  return (
    <form className="co-form" noValidate onSubmit={submit} data-testid="checkout-form" aria-label="Checkout">
      {errorList.length > 0 && summaryRequest > 0 ? (
        <div
          className="co-errors"
          ref={summaryRef}
          tabIndex={-1}
          aria-labelledby="co-errors-title"
          data-testid="checkout-error-summary"
        >
          <h3 id="co-errors-title" className="co-errors__title">
            <ErrorGlyph />
            {errorList.length === 1 ? 'Please check 1 detail' : `Please check ${errorList.length} details`}
          </h3>
          <ul className="co-errors__list">
            {errorList.map((field) => (
              <li key={field}>
                <a
                  href={`#${FIELD_IDS[field]}`}
                  onClick={(event) => {
                    event.preventDefault();
                    focusField(field);
                  }}
                >
                  {errors[field]}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <fieldset className="co-group">
        <legend className="co-group__legend">Contact</legend>
        <div className="co-grid">
          <TextField
            id={FIELD_IDS.name}
            label="Full name"
            value={fields.name}
            onValue={set('name')}
            error={errors.name}
            autoComplete="name"
            maxLength={LIMITS.name}
            fieldClassName="co-span-2"
          />
          <TextField
            id={FIELD_IDS.email}
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="off"
            spellCheck={false}
            hint="For your order confirmation and updates."
            value={fields.email}
            onValue={set('email')}
            error={errors.email}
            maxLength={LIMITS.email}
          />
          <TextField
            id={FIELD_IDS.phone}
            label="Phone"
            optional
            type="tel"
            autoComplete="tel"
            hint="Only used if we have a question about your order."
            value={fields.phone}
            onValue={set('phone')}
            error={errors.phone}
            maxLength={LIMITS.phone}
          />
        </div>
      </fieldset>

      {address ? (
        <fieldset className="co-group">
          <legend className="co-group__legend">Shipping address</legend>
          <p className="co-group__help">We ship within the United States only.</p>
          <div className="co-grid">
            <TextField
              id={FIELD_IDS.shipName}
              label="Name on the package"
              autoComplete="shipping name"
              value={fields.shipName}
              onValue={set('shipName')}
              error={errors.shipName}
              maxLength={LIMITS.name}
              fieldClassName="co-span-2"
            />
            <TextField
              id={FIELD_IDS.line1}
              label="Street address"
              autoComplete="shipping address-line1"
              value={fields.line1}
              onValue={set('line1')}
              error={errors.line1}
              maxLength={LIMITS.line1}
              fieldClassName="co-span-2"
            />
            <TextField
              id={FIELD_IDS.line2}
              label="Apartment, suite or unit"
              optional
              autoComplete="shipping address-line2"
              value={fields.line2}
              onValue={set('line2')}
              error={errors.line2}
              maxLength={LIMITS.line2}
              fieldClassName="co-span-2"
            />
            <TextField
              id={FIELD_IDS.city}
              label="City"
              autoComplete="shipping address-level2"
              value={fields.city}
              onValue={set('city')}
              error={errors.city}
              maxLength={LIMITS.city}
              fieldClassName="co-span-2"
            />
            <SelectField
              id={FIELD_IDS.state}
              label="State"
              autoComplete="shipping address-level1"
              value={fields.state}
              onValue={set('state')}
              error={errors.state}
            >
              <option value="">Choose a state</option>
              {US_STATES.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
              <optgroup label="Territories and military mail">
                {US_TERRITORIES.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </optgroup>
            </SelectField>
            <TextField
              id={FIELD_IDS.postalCode}
              label="ZIP code"
              inputMode="numeric"
              autoComplete="shipping postal-code"
              value={fields.postalCode}
              onValue={set('postalCode')}
              onBlur={() => setFields((current) => ({ ...current, postalCode: cleanZip(current.postalCode) }))}
              error={errors.postalCode}
              maxLength={10}
            />
          </div>
          <p className="co-country">
            <span className="co-country__label">Country</span> United States
          </p>
        </fieldset>
      ) : (
        <div className="co-group co-stripe-note">
          <p>
            <LockGlyph /> You will enter your shipping address and card on Stripe’s secure checkout page. We ship within the
            United States only.
          </p>
        </div>
      )}

      <div className="co-group">
        <TextAreaField
          id={FIELD_IDS.notes}
          label="Order notes"
          optional
          hint="Anything we should know, such as a gift or a delivery detail."
          rows={3}
          value={fields.notes}
          onValue={set('notes')}
          error={errors.notes}
          maxLength={LIMITS.notes}
        />
      </div>

      <div className={`co-ack${errors.acknowledged ? ' co-ack--error' : ''}`}>
        <div className="co-ack__row">
          <input
            id={FIELD_IDS.acknowledged}
            name={FIELD_IDS.acknowledged}
            type="checkbox"
            className="co-ack__input"
            checked={fields.acknowledged}
            onChange={(event) => {
              const acknowledged = event.target.checked;
              setServerError(null);
              setFields((current) => ({ ...current, acknowledged }));
            }}
            aria-invalid={errors.acknowledged ? true : undefined}
            aria-describedby={`co-ack-hint${errors.acknowledged ? ' co-ack-error' : ''}`}
            required
          />
          <label htmlFor={FIELD_IDS.acknowledged} className="co-ack__label">
            I understand each shirt is printed to order.
          </label>
        </div>
        <p className="co-ack__hint" id="co-ack-hint">
          Returns cover misprints, damage or the wrong item. See{' '}
          <Link to="/shipping-returns">shipping and returns</Link>.
        </p>
        {errors.acknowledged ? (
          <p className="field__error" id="co-ack-error">
            <ErrorGlyph />
            <span>{errors.acknowledged}</span>
          </p>
        ) : null}
      </div>

      {serverError ? (
        <div className="co-server-error" role="alert" tabIndex={-1} ref={serverErrorRef} data-testid="checkout-server-error">
          <ErrorGlyph />
          <div>
            <p className="co-server-error__title">We could not place your order.</p>
            <p>{serverError}</p>
          </div>
        </div>
      ) : null}

      <div className="co-submit">
        <p className="co-submit__total">
          <span>Total</span> <strong data-testid="checkout-total">{formatMoney(totals.totalCents)}</strong>
        </p>
        <button
          type="submit"
          className="btn btn-primary btn-large co-submit__btn"
          data-testid="checkout-submit"
          aria-disabled={submitting ? true : undefined}
        >
          {mode === 'stripe' && !submitting ? <LockGlyph /> : null}
          {submitting ? labels.busy : labels.idle}
        </button>
        <p className="co-submit__fine">
          {mode === 'stripe' ? 'Promotion codes can be entered on the payment page. ' : null}
          By placing your order you agree to the <Link to="/terms">terms of sale</Link>. Read how we use your details in the{' '}
          <Link to="/privacy">privacy notice</Link>.
        </p>
      </div>
      <p className="visually-hidden" role="status" aria-live="polite">
        {submitting ? labels.busy : ''}
      </p>
    </form>
  );
}

export function LockGlyph() {
  return (
    <svg className="co-lock" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}
