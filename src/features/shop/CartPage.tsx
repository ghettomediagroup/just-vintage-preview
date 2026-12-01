/**
 * The cart (route /cart): the designs in this browser's cart, their totals with the store's
 * current prices, and checkout on the same page. The server re-prices everything when an order
 * is placed; the numbers here are for the shopper.
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { personPath } from '../../components/catalogView';
import { getCollection, getQuoteTypeLabel, sizes } from '../../data/catalog';
import { removeFromCart, restoreCartLine, setLineSize, setQty, useCart } from '../../lib/cart';
import { buildDesignPath } from '../../lib/designUrl';
import { cartTotals, formatMoney, MAX_QTY_PER_LINE, unitPriceCents } from '../../lib/pricing';
import { resolveDesign } from '../../lib/resolveDesign';
import { attributionFor } from '../../lib/summary';
import { ShirtPreview } from '../../preview';
import type { ResolvedDesign, SizeId } from '../../types/catalog';
import type { CartLine, CartTotals, PricingSettings } from '../../types/commerce';
import { CheckoutForm } from './CheckoutForm';
import { ModeBanner } from './ModeBanner';
import { BagGlyph, MoneyRows, shirts, ShopLoading, type MoneyRow } from './shopUi';
import { useStoreConfig } from './useStoreConfig';
import './shop.css';

interface Removed {
  line: CartLine;
  name: string;
}

interface Status {
  id: number;
  text: string;
}

function resolveLine(line: CartLine): ResolvedDesign | null {
  try {
    const design = resolveDesign(line);
    return design && design.quote && design.size ? design : null;
  } catch {
    return null;
  }
}

/** Escapes a value for use inside a double-quoted attribute selector. */
function attrValue(value: string): string {
  return value.replace(/["\\]/g, '\\$&');
}

export function cartMoneyRows(totals: CartTotals, pricing: PricingSettings): MoneyRow[] {
  const rows: MoneyRow[] = [
    { label: `Subtotal (${shirts(totals.itemCount)})`, value: formatMoney(totals.subtotalCents), testId: 'cart-subtotal' },
    {
      label: 'Shipping',
      value: totals.shippingCents === 0 ? 'Free' : formatMoney(totals.shippingCents),
      testId: 'cart-shipping',
    },
  ];
  if (pricing.taxBps > 0) {
    const rate = `${(pricing.taxBps / 100).toFixed(2).replace(/\.?0+$/, '')}%`;
    rows.push({ label: `Sales tax (${rate})`, value: formatMoney(totals.taxCents), testId: 'cart-tax' });
  }
  rows.push({ label: 'Total', value: formatMoney(totals.totalCents), testId: 'cart-total', total: true });
  return rows;
}

export function CartPage() {
  const lines = useCart();
  const store = useStoreConfig();
  const { pricing, revalidate } = store;
  const [removed, setRemoved] = useState<Removed | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [placed, setPlaced] = useState(false);
  const counter = useRef(0);
  const undoRef = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<{ lineId: string; target: 'qty' | 'name' } | null>(null);

  // The current payment mode and prices matter most here, so a cached answer older than a minute is refreshed.
  useEffect(() => {
    void revalidate();
  }, [revalidate]);

  // Oldest first by the time each design was added, so Undo puts a line back where it was.
  const ordered = useMemo(
    () => [...lines].sort((a, b) => Date.parse(a.addedAt) - Date.parse(b.addedAt)),
    [lines],
  );
  const totals = useMemo(() => cartTotals(ordered, pricing), [ordered, pricing]);

  const announce = (text: string) => {
    counter.current += 1;
    setStatus({ id: counter.current, text });
  };

  useEffect(() => {
    if (removed) undoRef.current?.focus();
  }, [removed]);

  useEffect(() => {
    const pending = focusAfter.current;
    if (!pending) return;
    focusAfter.current = null;
    const item = document.querySelector<HTMLElement>(`[data-line-id="${attrValue(pending.lineId)}"]`);
    const target =
      pending.target === 'qty'
        ? item?.querySelector<HTMLElement>('input[data-role="qty"]')
        : item?.querySelector<HTMLElement>('.cart-line__name a');
    target?.focus();
  }, [lines]);

  const onRemove = (line: CartLine, name: string) => {
    const gone = removeFromCart(line.id);
    if (!gone) return;
    setRemoved({ line: gone, name });
    announce(`Removed the ${name} shirt from your cart.`);
  };

  const onUndo = () => {
    if (!removed) return;
    restoreCartLine(removed.line);
    focusAfter.current = { lineId: removed.line.id, target: 'name' };
    announce(`Put the ${removed.name} shirt back in your cart.`);
    setRemoved(null);
  };

  const onSize = (line: CartLine, size: SizeId, name: string) => {
    if (size === line.size) return;
    setLineSize(line.id, size);
    const twin = lines.find(
      (l) => l.id !== line.id && l.personId === line.personId && l.quoteId === line.quoteId && l.garmentId === line.garmentId && l.size === size,
    );
    if (twin) {
      focusAfter.current = { lineId: twin.id, target: 'qty' };
      announce(`Size ${size}: combined with the matching ${name} shirt already in your cart.`);
    } else {
      announce(`Size changed to ${size}. ${formatMoney(unitPriceCents(size, pricing))} each.`);
    }
  };

  const onQty = (line: CartLine, qty: number) => {
    const next = Math.max(1, Math.min(MAX_QTY_PER_LINE, qty));
    if (next === line.qty) return;
    setQty(line.id, next);
    announce(`Quantity ${next}.`);
  };

  if (placed) {
    return (
      <div className="shop-page container">
        <ShopLoading label="Order placed. Opening your confirmation…" />
      </div>
    );
  }

  const empty = ordered.length === 0;

  return (
    <div className="shop-page container" data-testid="cart-page">
      <header className="shop-head">
        <p className="eyebrow">Your order</p>
        <h1 className="shop-head__title">Your cart</h1>
        <p className="shop-head__intro">
          {empty
            ? 'Every shirt is printed to order with one person’s documented words.'
            : `${shirts(totals.itemCount)}, each printed to order. Your cart is saved in this browser.`}
        </p>
      </header>

      <div className="shop-toast">
        <p className="shop-toast__text" role="status" aria-live="polite" aria-atomic="true" data-testid="cart-page-status">
          {status ? <span key={status.id}>{status.text}</span> : null}
        </p>
        {removed ? (
          <button type="button" className="btn btn-secondary btn-small shop-toast__undo" ref={undoRef} onClick={onUndo} data-testid="cart-undo">
            Undo
          </button>
        ) : null}
      </div>

      {empty ? (
        <div className="cart-empty" data-testid="cart-empty">
          <span className="cart-empty__icon">
            <BagGlyph />
          </span>
          <h2 className="cart-empty__title">Your cart is empty</h2>
          <p>Pick a person, one of their documented quotes, a color and a size, then add the shirt to your cart.</p>
          <div className="cart-empty__actions">
            <Link className="btn btn-primary" to="/design">
              Design your shirt
            </Link>
            <Link className="btn btn-quiet" to="/saved">
              Saved designs
            </Link>
          </div>
        </div>
      ) : (
        <div className="cart-layout">
          <section className="cart-items" aria-labelledby="cart-items-title">
            <h2 id="cart-items-title" className="visually-hidden">
              Shirts in your cart
            </h2>
            <ul className="cart-list" role="list" data-testid="cart-list">
              {ordered.map((line) => (
                <CartLineItem
                  key={line.id}
                  line={line}
                  pricing={pricing}
                  onRemove={onRemove}
                  onSize={onSize}
                  onQty={onQty}
                />
              ))}
            </ul>
            <p className="cart-items__more">
              <Link to="/design">Design another shirt</Link>
            </p>
          </section>

          <CartSummary totals={totals} pricing={pricing} loading={store.loading} />

          <section id="checkout" className="cart-checkout" aria-labelledby="checkout-title">
            <h2 id="checkout-title" className="cart-checkout__title" tabIndex={-1}>
              Checkout
            </h2>
            {store.loading ? (
              <ShopLoading label="Checking that the store is open…" />
            ) : (
              <>
                <ModeBanner store={store} />
                {store.canCheckout ? (
                  <CheckoutForm lines={ordered} totals={totals} mode={store.effectiveMode} onPlaced={() => setPlaced(true)} />
                ) : null}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function CartSummary({ totals, pricing, loading }: { totals: CartTotals; pricing: PricingSettings; loading: boolean }) {
  const threshold = pricing.freeShippingThresholdCents;
  const toGo = threshold === null ? null : Math.max(0, threshold - totals.subtotalCents);
  const progress = threshold ? Math.min(1, totals.subtotalCents / threshold) : 0;
  const goToCheckout = () => {
    const first = document.querySelector<HTMLElement>('#checkout input, #checkout .cart-checkout__title');
    const heading = document.getElementById('checkout-title');
    heading?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    (first ?? heading)?.focus({ preventScroll: true });
  };
  return (
    <aside className="cart-summary" aria-labelledby="cart-summary-title" aria-busy={loading || undefined} data-testid="cart-summary">
      <h2 id="cart-summary-title" className="cart-summary__title">
        Order summary
      </h2>
      <MoneyRows rows={cartMoneyRows(totals, pricing)} />
      {threshold !== null ? (
        <div className="free-ship" data-testid="free-shipping-note">
          {toGo && toGo > 0 ? (
            <p>
              Add <strong>{formatMoney(toGo)}</strong> more for free shipping.
            </p>
          ) : (
            <p>
              <strong>Free shipping</strong> on this order.
            </p>
          )}
          <span className="free-ship__bar" aria-hidden="true">
            <span style={{ '--progress': progress } as CSSProperties} />
          </span>
          <p className="free-ship__rule">
            Orders of {formatMoney(threshold)} or more ship free. Otherwise shipping is {formatMoney(pricing.shippingFlatCents)}.
          </p>
        </div>
      ) : null}
      <p className="cart-summary__note">{pricing.productionTimeText} Ships within the United States.</p>
      <button type="button" className="btn btn-primary cart-summary__go" onClick={goToCheckout}>
        Check out
      </button>
    </aside>
  );
}

interface CartLineItemProps {
  line: CartLine;
  pricing: PricingSettings;
  onRemove: (line: CartLine, name: string) => void;
  onSize: (line: CartLine, size: SizeId, name: string) => void;
  onQty: (line: CartLine, qty: number) => void;
}

function CartLineItem({ line, pricing, onRemove, onSize, onQty }: CartLineItemProps) {
  const uid = useId();
  const design = useMemo(() => resolveLine(line), [line]);
  const unit = unitPriceCents(line.size, pricing);

  if (!design || !design.quote) {
    // getCart drops lines that no longer match the catalog, so this is a safety net only.
    return (
      <li className="cart-line cart-line--broken" data-testid="cart-line" data-line-id={line.id}>
        <div className="cart-line__body">
          <p className="cart-line__problem">This design is no longer available.</p>
          <div className="cart-line__actions">
            <button type="button" className="cart-textbtn" onClick={() => onRemove(line, 'unavailable')}>
              Remove
            </button>
          </div>
        </div>
      </li>
    );
  }

  const { person, quote, organization, garment } = design;
  const name = person.displayName;
  const slogan = quote.type === 'organization-slogan';
  const context = organization ? `${organization.name} · ${organization.greekLetters}` : getCollection(person.collection).name;
  const sizeId = `${uid}-size`;
  const editPath = buildDesignPath(line);

  return (
    <li className="cart-line" data-testid="cart-line" data-line-id={line.id} data-person={person.id}>
      <Link
        className="cart-line__thumb"
        to={editPath}
        state={{ cartLineId: line.id }}
        tabIndex={-1}
        aria-hidden="true"
        style={{ '--garment': garment.hex } as CSSProperties}
      >
        <ShirtPreview design={design} view="front" variant="thumb" />
      </Link>
      <div className="cart-line__body">
        <div className="cart-line__top">
          <div className="cart-line__heading">
            <h3 className="cart-line__name">
              <Link to={personPath(person.id)}>{name}</Link>
            </h3>
            <p className="cart-line__context">{context}</p>
          </div>
          <p className="cart-line__price">
            <span className="visually-hidden">Line total </span>
            <strong data-testid="cart-line-total">{formatMoney(unit * line.qty)}</strong>
            {line.qty > 1 ? <span className="cart-line__each">{formatMoney(unit)} each</span> : null}
          </p>
        </div>

        <figure className="cart-line__quote">
          <blockquote>
            <p>“{quote.text}”</p>
          </blockquote>
          <figcaption>
            {slogan ? (
              <>
                <span className="shop-label">{getQuoteTypeLabel(quote)}</span> · {attributionFor({ person, quote })}
              </>
            ) : (
              <>
                {name} · {getQuoteTypeLabel(quote)}
              </>
            )}
          </figcaption>
        </figure>

        <p className="cart-line__color">
          <span className="shop-swatch" style={{ '--swatch': garment.hex } as CSSProperties} aria-hidden="true" />
          <span>
            <span className="visually-hidden">Color: </span>
            {garment.name}
          </span>
        </p>

        <div className="cart-line__controls">
          <div className="cart-field">
            <label className="cart-field__label" htmlFor={sizeId}>
              Size<span className="visually-hidden"> for the {name} shirt</span>
            </label>
            <select
              id={sizeId}
              className="cart-select"
              value={line.size}
              data-testid="cart-size"
              onChange={(event) => onSize(line, event.target.value as SizeId, name)}
            >
              {sizes.map((size) => {
                const extra = pricing.sizeUpchargeCents[size.id] ?? 0;
                return (
                  <option key={size.id} value={size.id}>
                    {extra > 0 ? `${size.id} (+${formatMoney(extra)})` : size.id}
                  </option>
                );
              })}
            </select>
          </div>
          <QtyStepper line={line} name={name} onQty={onQty} />
        </div>

        <div className="cart-line__actions">
          <Link className="cart-textbtn" to={editPath} state={{ cartLineId: line.id }} data-testid="cart-edit">
            Edit design<span className="visually-hidden">: {name}</span>
          </Link>
          <button type="button" className="cart-textbtn" onClick={() => onRemove(line, name)} data-testid="cart-remove">
            Remove<span className="visually-hidden"> the {name} shirt</span>
          </button>
        </div>
      </div>
    </li>
  );
}

function QtyStepper({ line, name, onQty }: { line: CartLine; name: string; onQty: (line: CartLine, qty: number) => void }) {
  const uid = useId();
  const inputId = `${uid}-qty`;
  const [draft, setDraft] = useState(String(line.qty));
  const [editing, setEditing] = useState(false);
  const shown = editing ? draft : String(line.qty);

  const commit = (raw: string) => {
    const value = Number.parseInt(raw, 10);
    if (Number.isFinite(value) && value >= 1) onQty(line, Math.min(MAX_QTY_PER_LINE, value));
  };

  return (
    <div className="cart-field">
      <label className="cart-field__label" htmlFor={inputId}>
        Quantity<span className="visually-hidden"> of the {name} shirt</span>
      </label>
      <div className="qty">
        <button
          type="button"
          className="qty__btn"
          onClick={() => onQty(line, line.qty - 1)}
          aria-disabled={line.qty <= 1 ? true : undefined}
          aria-label={`One fewer ${name} shirt`}
          data-testid="cart-qty-down"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
            <path d="M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>
        <input
          id={inputId}
          className="qty__input"
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_QTY_PER_LINE}
          step={1}
          value={shown}
          data-role="qty"
          data-testid="cart-qty"
          onFocus={() => {
            setDraft(String(line.qty));
            setEditing(true);
          }}
          onChange={(event) => {
            setDraft(event.target.value);
            commit(event.target.value);
          }}
          onBlur={() => {
            commit(draft);
            setEditing(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commit(draft);
              setEditing(false);
            }
          }}
        />
        <button
          type="button"
          className="qty__btn"
          onClick={() => onQty(line, line.qty + 1)}
          aria-disabled={line.qty >= MAX_QTY_PER_LINE ? true : undefined}
          aria-label={`One more ${name} shirt`}
          data-testid="cart-qty-up"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
            <path d="M5 12h14M12 5v14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      {line.qty >= MAX_QTY_PER_LINE ? <p className="cart-field__note">Up to {MAX_QTY_PER_LINE} of each design.</p> : null}
    </div>
  );
}
