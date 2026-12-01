/**
 * Production sheets: /admin/print?ids=JV-AAAAAA,JV-BBBBBB (&auto=1 opens the print dialog).
 * No admin chrome. Each order starts on a new page with its id and ship-to address; each item
 * shows the front, sleeves and inside collar drawings next to the spec in large type.
 */
import { useEffect, useRef } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { Wordmark } from '../../components/Wordmark';
import { api } from '../../lib/api';
import { ShirtPreview } from '../../preview';
import type { AdminOrder } from '../../types/commerce';
import { useAdminData, usePageHeading } from './adminContext';
import { addressLines, formatFull, plural, STATUS_LABEL } from './format';
import { BackIcon, PrintIcon } from './icons';
import type { FromState } from './OrderList';
import { designFromSnapshot, itemCollectionLine, SpecTable } from './ProductionSpec';
import { LoadError, Loading } from './ui';

const MAX_SHEETS = 50;

export function parseIds(raw: string | null): string[] {
  if (!raw) return [];
  const ids = raw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  return Array.from(new Set(ids)).slice(0, MAX_SHEETS);
}

function Sheet({ order }: { order: AdminOrder }) {
  const shirts = order.items.reduce((n, item) => n + item.qty, 0);
  return (
    <article className="adm-sheet" data-testid={`sheet-${order.id}`} aria-labelledby={`sheet-${order.id}-title`}>
      <header className="adm-sheet__head">
        <div className="adm-sheet__order">
          <p className="adm-sheet__brand">
            <Wordmark size="sm" />
            <span>Production sheet</span>
          </p>
          <h2 id={`sheet-${order.id}-title`} className="adm-sheet__id">
            {order.id}
          </h2>
          <p className="adm-sheet__meta">
            {plural(shirts, 'shirt')} · {STATUS_LABEL[order.status]}
            {order.isDemo ? ' · Demo order' : ''}
            <br />
            Placed {formatFull(order.createdAt)}
          </p>
        </div>
        <div className="adm-sheet__shipto">
          <h3 className="adm-sheet__label">Ship to</h3>
          {order.shipping ? (
            <address className="adm-address">
              {addressLines(order.shipping).map((line, i) => (
                <span key={i}>{line}</span>
              ))}
            </address>
          ) : (
            <p>{order.customerName}. No address on this order yet.</p>
          )}
        </div>
      </header>

      {order.notes && (
        <p className="adm-sheet__note">
          <strong>Note from the customer:</strong> {order.notes}
        </p>
      )}

      {order.items.map((item, i) => {
        const { design, changed } = designFromSnapshot(item);
        return (
          <section key={i} className="adm-sheet__item" aria-label={`Item ${i + 1} of ${order.items.length}`} data-testid="sheet-item">
            <h3 className="adm-sheet__itemtitle">
              <span className="adm-sheet__itemno">
                {order.id} · Item {i + 1} of {order.items.length}
              </span>
              <span>
                {item.personName} · Qty {item.qty} · Size {item.size}
              </span>
            </h3>
            <p className="adm-sheet__collection">{itemCollectionLine(item)}</p>
            <div className="adm-sheet__grid">
              <div className="adm-sheet__front">
                <p className="adm-sheet__label">Front</p>
                {design ? (
                  <ShirtPreview design={design} view="front" variant="full" />
                ) : (
                  <p className="adm-item__nopreview">No drawing: this design is no longer in the catalog. Print from the spec.</p>
                )}
                {design && changed && <p className="adm-item__changed">The catalog has changed since this sale. Print from the spec.</p>}
              </div>
              <SpecTable item={item} caption={`Print spec, ${order.id}, item ${i + 1} of ${order.items.length}`} />
            </div>
            {design && (
              <div className="adm-sheet__views">
                <figure className="adm-sheet__view">
                  <figcaption className="adm-sheet__label">Sleeves</figcaption>
                  <ShirtPreview design={design} view="sleeves" variant="full" />
                </figure>
                <figure className="adm-sheet__view">
                  <figcaption className="adm-sheet__label">Inside collar</figcaption>
                  <ShirtPreview design={design} view="collar" variant="full" />
                </figure>
              </div>
            )}
          </section>
        );
      })}
    </article>
  );
}

export function PrintPage() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const ids = parseIds(params.get('ids'));
  const key = ids.join(',');
  const auto = params.get('auto') === '1';
  const heading = usePageHeading(ids.length === 1 ? `Production sheet ${ids[0]}` : 'Production sheets');
  const from = (location.state as FromState | null) ?? {};
  const backTo = from.from ?? (ids.length === 1 ? `/admin/orders/${encodeURIComponent(ids[0]!)}` : '/admin');
  const backLabel = from.fromLabel ?? (ids.length === 1 ? `Order ${ids[0]}` : 'Dashboard');

  const loaded = useAdminData(() => Promise.all(ids.map((id) => api.admin.order(id))), [key]);
  const printed = useRef(false);

  useEffect(() => {
    if (!auto || !loaded.data || printed.current) return;
    printed.current = true;
    let cancelled = false;
    const fonts = (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready ?? Promise.resolve();
    void fonts.then(() =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (cancelled) return;
          window.print();
          // Printing once is enough: a refresh or Back should not open the dialog again.
          setParams(
            (prev) => {
              const p = new URLSearchParams(prev);
              p.delete('auto');
              return p;
            },
            { replace: true, state: location.state },
          );
        }),
      ),
    );
    return () => {
      cancelled = true;
    };
  }, [auto, loaded.data, setParams, location.state]);

  return (
    <div className="adm-print-page">
      <div className="adm-print-toolbar">
        <div className="adm-print-toolbar__inner">
          <Link to={backTo} className="adm-back" data-testid="back-link">
            <BackIcon />
            {backLabel}
          </Link>
          <h1 ref={heading} tabIndex={-1} className="adm-print-toolbar__title">
            {ids.length === 1 ? 'Production sheet' : `Production sheets (${ids.length})`}
          </h1>
          <button type="button" className="btn btn-primary btn-small" onClick={() => window.print()} disabled={!loaded.data} data-testid="print-now">
            <PrintIcon />
            Print
          </button>
        </div>
        <p className="adm-print-toolbar__hint">Each order prints on its own page. Turn on background graphics in the print options so shirt colors print.</p>
      </div>

      <main className="adm-sheets" id="adm-main">
        {ids.length === 0 ? (
          <p className="adm-empty">No orders chosen. Open an order and choose Print production sheet.</p>
        ) : loaded.data ? (
          loaded.data.map((order) => <Sheet key={order.id} order={order} />)
        ) : loaded.error !== undefined ? (
          <LoadError error={loaded.error} onRetry={loaded.reload} what="the production sheets" />
        ) : (
          <Loading>Preparing the production sheets…</Loading>
        )}
      </main>
    </div>
  );
}
