/**
 * One order: status and the allowed next steps, customer, ship-to address (with Copy), tracking,
 * the shirts to print with their production spec, totals, internal notes and the event history.
 */
import { useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { api, ApiError } from '../../lib/api';
import type { AdminOrder, OrderEvent, OrderStatus } from '../../types/commerce';
import { errorMessage, SessionExpiredError, useAdmin, useAdminData, usePageHeading } from './adminContext';
import { ConfirmDialog, Dialog } from './Dialog';
import {
  addressLines,
  addressText,
  CARD_REFUND_WARNING,
  cardWasCharged,
  formatFull,
  formatWhen,
  money,
  plural,
  STATUS_HELP,
  STATUS_LABEL,
  statusActions,
  statusChangedMessage,
  type StatusAction,
} from './format';
import { BackIcon, CopyIcon, PrintIcon } from './icons';
import type { FromState } from './OrderList';
import { OrderItemCard } from './ProductionSpec';
import { ShipForm, type ShipPatch } from './ShipForm';
import { copyText, DemoBadge, LoadError, Loading, StatusPill } from './ui';

type Pending = { type: 'status'; action: StatusAction } | { type: 'ship'; edit: boolean };

const ACTOR_LABEL: Record<OrderEvent['actor'], string> = { admin: 'Admin', customer: 'Customer', system: 'Store system' };
const EVENT_LABEL: Record<OrderEvent['type'], string> = {
  created: 'Order placed',
  status: 'Status',
  note: 'Internal note',
  tracking: 'Tracking',
  payment: 'Payment',
  system: 'Update',
};
const NOTE_MAX = 1000;

function paymentLine(order: AdminOrder): string {
  if (order.isDemo) return 'Demo order. No card was charged.';
  if (order.mode === 'request') return order.paidAt ? 'Request, marked paid.' : 'Request. Send the customer a payment link.';
  return order.paidAt ? 'Paid by card through Stripe.' : 'Card checkout through Stripe, not paid yet.';
}

/** Copy for each confirmation. */
function confirmCopy(order: AdminOrder, action: StatusAction): { title: string; body: string; warning?: string; confirm: string; cancel?: string } {
  const id = order.id;
  switch (action.to) {
    case 'cancelled': {
      let warning: string | undefined;
      if (cardWasCharged(order)) warning = CARD_REFUND_WARNING;
      else if (order.status === 'pending_payment')
        warning = 'If the customer is still on the payment page they could still pay. Unpaid checkouts cancel themselves within an hour.';
      else if (order.mode === 'request' && !order.isDemo && order.status !== 'requested')
        warning = 'If the customer already paid you, refund them the same way they paid.';
      return {
        title: `Cancel order ${id}?`,
        body: `It moves to Cancelled and nothing will be printed. The customer's order page will show it as cancelled.${order.isDemo ? ' This is a demo order, so no card was charged.' : ''}`,
        warning,
        confirm: 'Cancel order',
        cancel: 'Keep order',
      };
    }
    case 'paid':
      if (order.status === 'requested')
        return {
          title: `Mark ${id} as paid?`,
          body: 'Only do this once the customer has paid you. The order moves to To print.',
          confirm: 'Mark paid',
        };
      return { title: `Move ${id} back to To print?`, body: 'Use this to undo Start printing.', confirm: 'Move back' };
    case 'in_production':
      if (order.status === 'paid')
        return {
          title: `Start printing ${id}?`,
          body: "The order moves to Printing. The customer's order page shows it is being printed.",
          confirm: 'Start printing',
        };
      return { title: `Move ${id} back to Printing?`, body: 'Use this to undo Mark shipped. The tracking number is kept.', confirm: 'Move back' };
    case 'delivered':
      return { title: `Mark ${id} as delivered?`, body: "The customer's order page will show it was delivered.", confirm: 'Mark delivered' };
    case 'shipped':
      return { title: `Move ${id} back to Shipped?`, body: 'Use this to undo Mark delivered.', confirm: 'Move back' };
    default:
      return { title: `${action.label}?`, body: '', confirm: action.label };
  }
}

function sortedEvents(events: OrderEvent[]): OrderEvent[] {
  return events
    .map((event, index) => ({ event, index }))
    .sort((a, b) => b.event.at.localeCompare(a.event.at) || b.index - a.index)
    .map(({ event }) => event);
}

function CustomerCard({ order }: { order: AdminOrder }) {
  return (
    <section className="adm-panel" aria-labelledby="adm-customer-title" data-testid="customer-card">
      <h2 id="adm-customer-title" className="adm-panel__title">
        Customer
      </h2>
      <p className="adm-strong adm-customer__name">{order.customerName}</p>
      <ul className="adm-contact" role="list">
        <li>
          <a href={`mailto:${order.customerEmail}?subject=${encodeURIComponent(`Your order ${order.id}`)}`} className="adm-link" data-testid="customer-email">
            {order.customerEmail}
          </a>
        </li>
        {order.customerPhone && (
          <li>
            <a href={`tel:${order.customerPhone.replace(/[^\d+]/g, '')}`} className="adm-link" data-testid="customer-phone">
              {order.customerPhone}
            </a>
          </li>
        )}
      </ul>
      {order.notes && (
        <div className="adm-customer-note" data-testid="customer-notes">
          <p className="adm-customer-note__label">Note from the customer</p>
          <p className="adm-customer-note__text">{order.notes}</p>
        </div>
      )}
    </section>
  );
}

function ShippingCard({ order }: { order: AdminOrder }) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const address = order.shipping;
  return (
    <section className="adm-panel" aria-labelledby="adm-ship-title" data-testid="shipping-card">
      <h2 id="adm-ship-title" className="adm-panel__title">
        Ship to
      </h2>
      {address ? (
        <>
          <address className="adm-address" data-testid="ship-address">
            {addressLines(address).map((line, i) => (
              <span key={i}>{line}</span>
            ))}
          </address>
          <button
            type="button"
            className="btn btn-quiet btn-small"
            data-testid="copy-address"
            onClick={async () => setCopyState((await copyText(addressText(address))) ? 'copied' : 'failed')}
          >
            <CopyIcon />
            Copy address
          </button>
          <p className="adm-live" role="status">
            {copyState === 'copied' && <span className="adm-ok-text">Address copied.</span>}
            {copyState === 'failed' && <span className="adm-error-text">Could not copy. Select the address and copy it.</span>}
          </p>
        </>
      ) : (
        <p className="adm-muted">{order.mode === 'stripe' && !order.paidAt ? 'No address yet. Stripe collects it at checkout.' : 'No address on this order.'}</p>
      )}
    </section>
  );
}

function TrackingCard({ order, onEdit }: { order: AdminOrder; onEdit: (opener: HTMLElement) => void }) {
  const canEdit = order.status === 'shipped' || order.status === 'delivered';
  if (!order.tracking && !canEdit) return null;
  return (
    <section className="adm-panel" aria-labelledby="adm-track-title" data-testid="tracking-card">
      <h2 id="adm-track-title" className="adm-panel__title">
        Tracking
      </h2>
      {order.tracking ? (
        <dl className="adm-dl">
          <div>
            <dt>Carrier</dt>
            <dd data-testid="tracking-carrier">{order.tracking.carrier}</dd>
          </div>
          <div>
            <dt>Number</dt>
            <dd className="adm-mono" data-testid="tracking-number">
              {order.tracking.number}
            </dd>
          </div>
          {order.tracking.url && (
            <div>
              <dt>Link</dt>
              <dd>
                <a href={order.tracking.url} target="_blank" rel="noopener" className="adm-link" data-testid="tracking-link">
                  Track the package<span className="visually-hidden"> (opens in a new tab)</span>
                </a>
              </dd>
            </div>
          )}
        </dl>
      ) : (
        <p className="adm-muted">No tracking number yet.</p>
      )}
      {canEdit && (
        <button type="button" className="btn btn-quiet btn-small" onClick={(e) => onEdit(e.currentTarget)} data-testid="edit-tracking">
          {order.tracking ? 'Edit tracking' : 'Add tracking'}
        </button>
      )}
    </section>
  );
}

function TotalsCard({ order }: { order: AdminOrder }) {
  return (
    <section className="adm-panel" aria-labelledby="adm-totals-title" data-testid="totals-card">
      <h2 id="adm-totals-title" className="adm-panel__title">
        Payment
      </h2>
      <dl className="adm-totals">
        <div>
          <dt>Subtotal</dt>
          <dd>{money(order.subtotalCents)}</dd>
        </div>
        <div>
          <dt>Shipping</dt>
          <dd>{order.shippingCents ? money(order.shippingCents) : 'Free'}</dd>
        </div>
        {order.taxCents > 0 && (
          <div>
            <dt>Sales tax</dt>
            <dd>{money(order.taxCents)}</dd>
          </div>
        )}
        {order.discountCents > 0 && (
          <div>
            <dt>Discount</dt>
            <dd>−{money(order.discountCents)}</dd>
          </div>
        )}
        <div className="adm-totals__total">
          <dt>Total</dt>
          <dd data-testid="order-total">{money(order.totalCents)}</dd>
        </div>
      </dl>
      <p className="adm-muted adm-small">
        {paymentLine(order)}
        {order.paidAt && (
          <>
            {' '}
            Paid <time dateTime={order.paidAt}>{formatFull(order.paidAt)}</time>.
          </>
        )}
      </p>
      {order.stripeSessionId && (
        <p className="adm-muted adm-small adm-break">
          Stripe reference: <span className="adm-mono">{order.stripeSessionId}</span>
        </p>
      )}
      {order.productionTimeText && <p className="adm-muted adm-small">Promised to the customer: {order.productionTimeText}</p>}
    </section>
  );
}

function NotesForm({ orderId, onSaved }: { orderId: string; onSaved: (order: AdminOrder) => void }) {
  const { call } = useAdmin();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const trimmed = text.trim();

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaved(false);
    if (!trimmed) {
      setError('Write a note first.');
      ref.current?.focus();
      return;
    }
    if (trimmed.length > NOTE_MAX) {
      setError(`Keep notes under ${NOTE_MAX} characters.`);
      ref.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const order = await call(() => api.admin.addNote(orderId, trimmed));
      onSaved(order);
      setText('');
      setSaved(true);
    } catch (err) {
      if (err instanceof SessionExpiredError) return;
      setError(`Could not save the note. ${errorMessage(err)}`);
      ref.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="adm-form adm-notes" onSubmit={submit} noValidate data-testid="notes-form">
      <div className="adm-field">
        <label htmlFor="adm-note" className="adm-label">
          Add an internal note
        </label>
        <p id="adm-note-hint" className="adm-field__hint">
          Only you see these notes. Customers never do.
        </p>
        <textarea
          ref={ref}
          id="adm-note"
          className="adm-input adm-textarea"
          rows={3}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setSaved(false);
            if (error) setError(null);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={['adm-note-hint', error ? 'adm-note-error' : '', 'adm-note-count'].filter(Boolean).join(' ')}
          disabled={busy}
          data-testid="note-text"
        />
        <p id="adm-note-count" className={`adm-field__count${trimmed.length > NOTE_MAX ? ' is-over' : ''}`}>
          {trimmed.length} of {NOTE_MAX} characters
        </p>
        {error && (
          <p id="adm-note-error" className="adm-field__error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="adm-notes__row">
        <button type="submit" className="btn btn-secondary btn-small" disabled={busy} data-testid="note-submit">
          {busy ? 'Saving…' : 'Add note'}
        </button>
        <p className="adm-live" role="status">
          {saved && <span className="adm-ok-text">Note added.</span>}
        </p>
      </div>
    </form>
  );
}

function Timeline({ events }: { events: OrderEvent[] }) {
  const list = sortedEvents(events);
  if (list.length === 0) return <p className="adm-muted">Nothing recorded yet.</p>;
  return (
    <ol className="adm-timeline" data-testid="timeline">
      {list.map((event, i) => (
        <li key={`${event.at}-${i}`} className={`adm-event adm-event--${event.type}`} data-testid="timeline-event" data-type={event.type}>
          <p className="adm-event__head">
            <span className="adm-event__type">{event.type === 'status' && event.status ? STATUS_LABEL[event.status] : EVENT_LABEL[event.type]}</span>
            <span className="adm-event__meta">
              {event.actorName ?? ACTOR_LABEL[event.actor]} ·{' '}
              <time dateTime={event.at} title={formatFull(event.at)}>
                {formatWhen(event.at)}
              </time>
            </span>
          </p>
          <p className="adm-event__msg">{event.message}</p>
        </li>
      ))}
    </ol>
  );
}

export function OrderPage() {
  const { orderId = '' } = useParams();
  const heading = usePageHeading(`Order ${orderId}`);
  const location = useLocation();
  const from = (location.state as FromState | null) ?? {};
  const backTo = from.from ?? '/admin/orders';
  const backLabel = from.fromLabel ?? 'Orders';
  const { call, refreshToPrint } = useAdmin();
  const loaded = useAdminData(() => api.admin.order(orderId), [orderId]);
  const order = loaded.data;

  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  // The button that opened a dialog (Safari does not focus buttons on click, so it is noted here).
  const openerRef = useRef<HTMLElement | null>(null);

  function close() {
    if (busy) return;
    setPending(null);
    setDialogError(null);
  }

  async function update(patch: { status?: OrderStatus } & Partial<ShipPatch>, message: string) {
    setBusy(true);
    setDialogError(null);
    try {
      const next = await call(() => api.admin.updateOrder(orderId, patch));
      loaded.setData(next);
      setPending(null);
      setFlash(message);
      if (patch.status) refreshToPrint();
      // After the dialog returns focus to its opener, move it to the result (the opener may be gone).
      window.setTimeout(() => flashRef.current?.focus(), 0);
    } catch (err) {
      if (err instanceof SessionExpiredError) return;
      setDialogError(errorMessage(err));
      // Someone else may have changed the order (409): show its current state behind the dialog.
      if (err instanceof ApiError && err.status === 409) loaded.reload();
    } finally {
      setBusy(false);
    }
  }

  const backLink = (
    <Link to={backTo} className="adm-back" data-testid="back-link">
      <BackIcon />
      {backLabel}
    </Link>
  );

  // One heading for the loading and loaded states, so it keeps focus when the order arrives.
  const itemCount = order ? order.items.reduce((n, item) => n + item.qty, 0) : 0;
  const head = (
    <header className="adm-order__head">
      <h1 id="adm-order-title" ref={heading} tabIndex={-1} className="adm-page__title adm-order-title">
        Order <span className="adm-mono">{orderId}</span>
      </h1>
      {order && (
        <>
          <div className="adm-order__tags">
            <StatusPill status={order.status} />
            {order.isDemo && <DemoBadge />}
          </div>
          <p className="adm-order__meta">
            <span className="adm-order__total">{money(order.totalCents)}</span>
            <span aria-hidden="true"> · </span>
            <span>{plural(itemCount, 'shirt')}</span>
            <span aria-hidden="true"> · </span>
            <span>
              Placed <time dateTime={order.createdAt}>{formatFull(order.createdAt)}</time>
            </span>
          </p>
        </>
      )}
    </header>
  );

  if (!order) {
    const notFound = loaded.error instanceof ApiError && loaded.error.status === 404;
    return (
      <section className="adm-page adm-order" aria-labelledby="adm-order-title">
        {backLink}
        {head}
        {notFound ? (
          <div className="adm-empty" role="alert" data-testid="order-not-found">
            <p>There is no order {orderId}. Check the order number and try again.</p>
            <Link to="/admin/orders" className="btn btn-secondary btn-small">
              See all orders
            </Link>
          </div>
        ) : loaded.error !== undefined ? (
          <LoadError error={loaded.error} onRetry={loaded.reload} what="this order" />
        ) : (
          <Loading>Loading the order…</Loading>
        )}
      </section>
    );
  }

  const actions = statusActions(order.status);
  const forward = actions.filter((a) => a.kind === 'forward');
  const others = actions.filter((a) => a.kind !== 'forward');
  const printable = order.status !== 'cancelled' && order.status !== 'pending_payment';

  function startAction(action: StatusAction, opener: HTMLElement) {
    openerRef.current = opener;
    setFlash(null);
    setDialogError(null);
    setPending(action.to === 'shipped' && order!.status === 'in_production' ? { type: 'ship', edit: false } : { type: 'status', action });
  }

  const confirm = pending?.type === 'status' ? confirmCopy(order, pending.action) : null;

  return (
    <section className="adm-page adm-order" aria-labelledby="adm-order-title" data-testid="order-page" data-status={order.status}>
      {backLink}
      {head}

      <div ref={flashRef} tabIndex={-1} className="adm-live adm-flash-target" role="status" data-testid="order-flash">
        {flash && <p className="adm-alert adm-alert--ok">{flash}</p>}
      </div>

      <section className="adm-panel adm-actions" aria-labelledby="adm-next-title" data-testid="order-actions">
        <h2 id="adm-next-title" className="adm-panel__title">
          {order.status === 'cancelled' || order.status === 'delivered' ? 'Status' : 'Next step'}
        </h2>
        <p className="adm-actions__help">{STATUS_HELP[order.status]}</p>
        <div className="adm-actions__row">
          {forward.map((action) => (
            <button
              key={action.to}
              type="button"
              className="btn btn-primary"
              onClick={(e) => startAction(action, e.currentTarget)}
              data-testid={`action-${action.to}`}
            >
              {action.label}
            </button>
          ))}
          {printable && (
            <Link
              to={`/admin/print?ids=${encodeURIComponent(order.id)}&auto=1`}
              state={{ from: location.pathname, fromLabel: `Order ${order.id}` } satisfies FromState}
              className="btn btn-secondary"
              data-testid="print-sheet"
            >
              <PrintIcon />
              Print production sheet
            </Link>
          )}
        </div>
        {others.length > 0 && (
          <div className="adm-actions__row adm-actions__row--quiet">
            {others.map((action) => (
              <button
                key={action.to}
                type="button"
                className={`btn btn-small ${action.kind === 'cancel' ? 'adm-btn-danger-quiet' : 'btn-quiet'}`}
                onClick={(e) => startAction(action, e.currentTarget)}
                data-testid={`action-${action.to}`}
              >
                {action.label}
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="adm-detail">
        <div className="adm-detail__top">
          <CustomerCard order={order} />
          <ShippingCard order={order} />
          <TrackingCard
            order={order}
            onEdit={(opener) => {
              openerRef.current = opener;
              setFlash(null);
              setPending({ type: 'ship', edit: true });
            }}
          />
        </div>

        <div className="adm-detail__main">
          <section aria-labelledby="adm-items-title" data-testid="order-items">
            <h2 id="adm-items-title" className="adm-section-title">
              Shirts to print <span className="adm-count">{itemCount}</span>
            </h2>
            <div className="adm-items">
              {order.items.map((item, i) => (
                <OrderItemCard key={i} item={item} index={i} count={order.items.length} />
              ))}
            </div>
          </section>
          <TotalsCard order={order} />
        </div>

        <div className="adm-detail__bottom">
          <section className="adm-panel" aria-labelledby="adm-notes-title">
            <h2 id="adm-notes-title" className="adm-panel__title">
              Internal notes and history
            </h2>
            <NotesForm orderId={order.id} onSaved={loaded.setData} />
            <h3 className="adm-subtitle">History</h3>
            <Timeline events={order.events} />
          </section>
        </div>
      </div>

      {pending?.type === 'status' && confirm && (
        <ConfirmDialog
          title={confirm.title}
          description={
            <>
              <p>{confirm.body}</p>
              {confirm.warning && (
                <p className="adm-warning" data-testid="confirm-warning">
                  <strong>{confirm.warning}</strong>
                </p>
              )}
            </>
          }
          confirmLabel={confirm.confirm}
          cancelLabel={confirm.cancel}
          tone={pending.action.kind === 'cancel' ? 'danger' : 'default'}
          busy={busy}
          error={dialogError}
          returnFocusRef={openerRef}
          onClose={close}
          onConfirm={() => update({ status: pending.action.to }, statusChangedMessage(pending.action.to))}
        />
      )}

      {pending?.type === 'ship' && (
        <Dialog
          title={pending.edit ? `Edit tracking for ${order.id}` : `Mark ${order.id} shipped`}
          description={
            pending.edit ? (
              <p>The customer sees the new tracking number on their order page.</p>
            ) : (
              <p>Add the tracking number. The customer sees it on their order page.</p>
            )
          }
          onClose={close}
          busy={busy}
          returnFocusRef={openerRef}
          testId="ship-dialog"
        >
          <ShipForm
            tracking={order.tracking}
            submitLabel={pending.edit ? 'Save tracking' : 'Mark shipped'}
            busy={busy}
            serverError={dialogError}
            onCancel={close}
            onSubmit={(patch) =>
              update(pending.edit ? patch : { status: 'shipped', ...patch }, pending.edit ? 'Tracking saved.' : statusChangedMessage('shipped'))
            }
          />
        </Dialog>
      )}
    </section>
  );
}
