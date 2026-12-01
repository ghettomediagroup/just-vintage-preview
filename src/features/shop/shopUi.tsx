/**
 * Small pieces shared by the cart, the confirmation page and the order pages:
 * money rows, the demo badge, item lists built from order snapshots, and status blocks.
 */
import { useMemo, type CSSProperties, type ReactNode, type Ref } from 'react';
import { Link } from 'react-router';
import { personPath } from '../../components/catalogView';
import { formatMoney } from '../../lib/pricing';
import { resolveDesign } from '../../lib/resolveDesign';
import { ShirtPreview } from '../../preview';
import type { ResolvedDesign } from '../../types/catalog';
import type { OrderItemSnapshot, OrderStatus, PublicOrder } from '../../types/commerce';

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export const shirts = (count: number) => plural(count, 'shirt');

const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' });
const dateTimeFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });

export function formatDate(iso: string | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date);
}

export function formatDateTime(iso: string | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : dateTimeFormat.format(date);
}

/** Shopper-facing names for each status. */
export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending_payment: 'Waiting for payment',
  requested: 'Requested, payment link coming',
  paid: 'Paid, waiting to print',
  in_production: 'Printing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export function DemoBadge({ className = '' }: { className?: string }) {
  return (
    <span className={`shop-badge shop-badge--demo ${className}`.trim()} data-testid="demo-badge">
      Demo order · no card charged
    </span>
  );
}

export function StatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span className={`shop-badge shop-badge--status shop-badge--${status}`} data-testid="order-status">
      {STATUS_LABELS[status]}
    </span>
  );
}

export interface MoneyRow {
  label: ReactNode;
  value: string;
  testId?: string;
  total?: boolean;
  discount?: boolean;
}

/** Subtotal, shipping, tax, discount and total as a description list. */
export function MoneyRows({ rows, className = '' }: { rows: MoneyRow[]; className?: string }) {
  return (
    <dl className={`shop-money ${className}`.trim()}>
      {rows.map((row, index) => (
        <div
          key={index}
          className={`shop-money__row${row.total ? ' shop-money__row--total' : ''}${row.discount ? ' shop-money__row--discount' : ''}`}
        >
          <dt>{row.label}</dt>
          <dd data-testid={row.testId}>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Money rows for a placed order (amounts come from the server). */
export function orderMoneyRows(order: PublicOrder): MoneyRow[] {
  const count = order.items.reduce((n, item) => n + item.qty, 0);
  const rows: MoneyRow[] = [
    { label: `Subtotal (${shirts(count)})`, value: formatMoney(order.subtotalCents), testId: 'order-subtotal' },
    {
      label: 'Shipping',
      value: order.shippingCents === 0 ? 'Free' : formatMoney(order.shippingCents),
      testId: 'order-shipping',
    },
  ];
  if (order.taxCents > 0) rows.push({ label: 'Sales tax', value: formatMoney(order.taxCents), testId: 'order-tax' });
  if (order.discountCents > 0) {
    rows.push({ label: 'Discount', value: `−${formatMoney(order.discountCents)}`, testId: 'order-discount', discount: true });
  }
  rows.push({ label: 'Total', value: formatMoney(order.totalCents), testId: 'order-total', total: true });
  return rows;
}

/** A plain tee drawn in the snapshot's colors, for items whose design no longer resolves. */
export function TeeSwatch({ garment, ink, className = '' }: { garment: string; ink?: string; className?: string }) {
  return (
    <svg className={`shop-tee ${className}`.trim()} viewBox="0 0 32 28" aria-hidden="true" focusable="false">
      <path
        d="M11 2.5 3 6.6l2.8 6.2 3.7-1.5V26h13V11.3l3.7 1.5L29 6.6l-8-4.1c-.7 2-2.6 3.3-5 3.3s-4.3-1.3-5-3.3z"
        fill={garment}
        stroke="rgba(37, 34, 32, 0.45)"
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
      {ink ? <rect x="12" y="10" width="8" height="2" rx="1" fill={ink} /> : null}
      {ink ? <rect x="13.5" y="13.5" width="5" height="1.5" rx="0.75" fill={ink} opacity="0.8" /> : null}
    </svg>
  );
}

/** The design an order item was made from, when the catalog still resolves it exactly. */
export function useSnapshotDesign(item: OrderItemSnapshot): ResolvedDesign | null {
  return useMemo(() => {
    try {
      const design = resolveDesign(item);
      if (!design || design.quote?.id !== item.quoteId || design.garment.id !== item.garmentId || design.size !== item.size) {
        return null;
      }
      return design;
    } catch {
      return null;
    }
  }, [item]);
}

/** Thumbnail for an order item: the live shirt drawing, or a plain tee in the snapshot colors. */
export function SnapshotThumb({ item }: { item: OrderItemSnapshot }) {
  const design = useSnapshotDesign(item);
  return (
    <div className="shop-thumb" aria-hidden="true" style={{ '--garment': item.garmentHex } as CSSProperties}>
      {design ? (
        <ShirtPreview design={design} view="front" variant="thumb" />
      ) : (
        <TeeSwatch garment={item.garmentHex} ink={item.inkHex} className="shop-thumb__tee" />
      )}
    </div>
  );
}

function truncateQuote(text: string, max = 140): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, '')}…`;
}

/** One item of a placed order, read from its snapshot (what was sold, even if the catalog changed since). */
export function OrderItem({ item }: { item: OrderItemSnapshot }) {
  const slogan = item.quoteType === 'organization-slogan';
  const context = item.organizationName
    ? `${item.organizationName}${item.greekLetters ? ` · ${item.greekLetters}` : ''}`
    : item.collection === 'divine-nine'
      ? 'Divine Nine Founders'
      : 'Black History Collection';
  return (
    <li className="shop-item" data-testid="order-item">
      <SnapshotThumb item={item} />
      <div className="shop-item__body">
        <div className="shop-item__top">
          <h3 className="shop-item__name">
            <Link to={personPath(item.personId)}>{item.personName}</Link>
          </h3>
          <p className="shop-item__price">{formatMoney(item.unitPriceCents * item.qty)}</p>
        </div>
        <p className="shop-item__context">{context}</p>
        <figure className="shop-item__quote">
          <blockquote>
            <p>“{truncateQuote(item.quoteText)}”</p>
          </blockquote>
          <figcaption>
            {slogan ? (
              <>
                <span className="shop-label">{item.quoteLabel ?? 'Organization slogan'}</span> · {item.attributionLine}
              </>
            ) : (
              <>
                {item.attributionLine} · {item.quoteType === 'excerpt' ? 'Excerpt' : 'Personal quote'}
              </>
            )}
          </figcaption>
        </figure>
        <ul className="shop-item__facts" role="list">
          <li>
            <span className="shop-swatch" style={{ '--swatch': item.garmentHex } as CSSProperties} aria-hidden="true" />
            {item.garmentName}
          </li>
          <li>Size {item.size}</li>
          <li>Qty {item.qty}</li>
          {item.qty > 1 ? <li className="muted">{formatMoney(item.unitPriceCents)} each</li> : null}
        </ul>
      </div>
    </li>
  );
}

export function OrderItems({ items, label = 'Shirts in this order' }: { items: OrderItemSnapshot[]; label?: string }) {
  return (
    <ul className="shop-items" role="list" aria-label={label}>
      {items.map((item, index) => (
        <OrderItem key={`${item.personId}-${item.quoteId}-${item.garmentId}-${item.size}-${index}`} item={item} />
      ))}
    </ul>
  );
}

/** Centered status message for loading, missing and error states. */
export function ShopNotice({
  eyebrow,
  title,
  children,
  actions,
  titleRef,
  testId,
}: {
  eyebrow?: string;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  testId?: string;
}) {
  return (
    <section className="shop-notice" aria-labelledby="shop-notice-title" data-testid={testId}>
      {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
      <h1 id="shop-notice-title" className="shop-notice__title" ref={titleRef} tabIndex={-1}>
        {title}
      </h1>
      {children ? <div className="shop-notice__body">{children}</div> : null}
      {actions ? <div className="shop-notice__actions">{actions}</div> : null}
    </section>
  );
}

export function ShopLoading({ label }: { label: string }) {
  return (
    <div className="shop-loading" role="status" data-testid="shop-loading">
      <span className="shop-loading__spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

/** Bag icon for the cart (decorative). */
export function BagGlyph({ size = 40 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M5 8h14l-1 12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 8z" />
      <path d="M9 10V7a3 3 0 0 1 6 0v3" />
    </svg>
  );
}
