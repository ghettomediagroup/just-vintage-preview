/**
 * Orders: status tabs with counts, search (debounced, sent to the API as q), the list, and a CSV
 * export. The tab and search live in the URL, so the order page's back link returns to the same view.
 *
 * One request (status=all) gives both the counts and the list; the API returns up to 200 orders,
 * so when that cap is reached the selected tab is fetched on its own and the counts say so.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../../lib/api';
import type { AdminOrderSummary, OrderStatus } from '../../types/commerce';
import { errorMessage, SessionExpiredError, useAdmin, useAdminData, usePageHeading } from './adminContext';
import { csvFileName, plural } from './format';
import { DownloadIcon, SearchIcon } from './icons';
import { OrderList } from './OrderList';
import { LoadError, Loading } from './ui';

export type OrderTab = 'open' | 'all' | OrderStatus;

export const ORDER_TABS: ReadonlyArray<{ id: OrderTab; label: string }> = [
  { id: 'open', label: 'Open' },
  { id: 'paid', label: 'To print' },
  { id: 'in_production', label: 'Printing' },
  { id: 'shipped', label: 'Shipped' },
  { id: 'delivered', label: 'Delivered' },
  { id: 'requested', label: 'Requested' },
  { id: 'pending_payment', label: 'Awaiting payment' },
  { id: 'cancelled', label: 'Cancelled' },
  { id: 'all', label: 'All' },
];

const API_LIMIT = 200;
const SEARCH_DELAY_MS = 300;

export function isOrderTab(value: string | null): value is OrderTab {
  return ORDER_TABS.some((t) => t.id === value);
}

export function matchesTab(status: OrderStatus, tab: OrderTab): boolean {
  if (tab === 'all') return true;
  if (tab === 'open') return status !== 'delivered' && status !== 'cancelled';
  return status === tab;
}

/** Saves text as a file (Excel reads UTF-8 correctly, Greek letters included, with a byte order mark). */
export function downloadText(text: string, filename: string, type = 'text/csv;charset=utf-8'): void {
  const body = text.startsWith('﻿') ? text : `﻿${text}`;
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function StatusTabs({
  tab,
  counts,
  onChange,
  panelId,
  idBase,
}: {
  tab: OrderTab;
  counts: Record<OrderTab, number> | null;
  onChange: (tab: OrderTab) => void;
  panelId: string;
  idBase: string;
}) {
  const refs = useRef(new Map<OrderTab, HTMLButtonElement>());

  useEffect(() => {
    refs.current.get(tab)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [tab]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = ORDER_TABS.findIndex((t) => t.id === tab);
    const last = ORDER_TABS.length - 1;
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
        next = index >= last ? 0 : index + 1;
        break;
      case 'ArrowLeft':
        next = index <= 0 ? last : index - 1;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      default:
        return;
    }
    event.preventDefault();
    const target = ORDER_TABS[next]!.id;
    onChange(target);
    refs.current.get(target)?.focus();
  }

  return (
    <div className="adm-tabs-scroll">
      <div className="adm-tabs" role="tablist" aria-label="Order status" onKeyDown={onKeyDown} data-testid="status-tabs">
        {ORDER_TABS.map(({ id, label }) => {
          const selected = id === tab;
          const count = counts?.[id];
          return (
            <button
              key={id}
              ref={(el) => {
                if (el) refs.current.set(id, el);
                else refs.current.delete(id);
              }}
              type="button"
              role="tab"
              id={`${idBase}-${id}`}
              aria-selected={selected}
              aria-controls={panelId}
              tabIndex={selected ? 0 : -1}
              className="adm-tab"
              data-testid={`tab-${id}`}
              onClick={() => onChange(id)}
            >
              <span>{label}</span>
              {count !== undefined && (
                <span className={`adm-tab__count${count === 0 ? ' is-zero' : ''}`} data-testid={`tab-count-${id}`}>
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function OrdersPage() {
  const heading = usePageHeading('Orders');
  const { call } = useAdmin();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('status');
  const tab: OrderTab = isOrderTab(rawTab) ? rawTab : 'open';
  const q = (params.get('q') ?? '').trim();
  const [text, setText] = useState(params.get('q') ?? '');
  const searchId = useId();
  const idBase = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const panelId = `${idBase}-panel`;
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  // The search the box last sent to the URL. Any other change to q came from outside (back button).
  const sentQ = useRef(q);
  useEffect(() => {
    if (q === sentQ.current) return;
    sentQ.current = q;
    setText(q);
  }, [q]);

  // Debounced search: the URL (and so the request) follows the box after a short pause.
  useEffect(() => {
    const next = text.trim();
    if (next === q) return;
    const timer = window.setTimeout(() => {
      sentQ.current = next;
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (next) p.set('q', next);
          else p.delete('q');
          return p;
        },
        { replace: true },
      );
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [text, q, setParams]);

  const all = useAdminData(() => api.admin.orders({ status: 'all', ...(q ? { q } : {}) }), [q]);
  const capped = (all.data?.orders.length ?? 0) >= API_LIMIT;
  const tabOnly = useAdminData<{ orders: AdminOrderSummary[] } | null>(
    () => (capped && tab !== 'all' ? api.admin.orders({ status: tab, ...(q ? { q } : {}) }) : Promise.resolve(null)),
    [q, tab, capped],
  );

  const orders = all.data?.orders;
  const counts = orders
    ? (Object.fromEntries(ORDER_TABS.map(({ id }) => [id, orders.filter((o) => matchesTab(o.status, id)).length])) as Record<OrderTab, number>)
    : null;
  const visible = capped && tab !== 'all' ? tabOnly.data?.orders : orders?.filter((o) => matchesTab(o.status, tab));
  const tabLabel = ORDER_TABS.find((t) => t.id === tab)!.label;

  function changeTab(next: OrderTab) {
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === 'open') p.delete('status');
        else p.set('status', next);
        return p;
      },
      { replace: true },
    );
  }

  function clearSearch() {
    sentQ.current = '';
    setText('');
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.delete('q');
        return p;
      },
      { replace: true },
    );
  }

  async function exportCsv() {
    setExporting(true);
    setExportMessage(null);
    try {
      const csv = await call(() => api.admin.exportCsv());
      const name = csvFileName();
      downloadText(csv, name);
      setExportMessage({ tone: 'ok', text: `Downloaded ${name}.` });
    } catch (err) {
      if (!(err instanceof SessionExpiredError)) setExportMessage({ tone: 'error', text: `Could not export orders. ${errorMessage(err)}` });
    } finally {
      setExporting(false);
    }
  }

  const loadingList = visible === undefined && (all.loading || tabOnly.loading);
  const listError = all.error ?? tabOnly.error;

  return (
    <section className="adm-page" aria-labelledby="adm-orders-title">
      <div className="adm-page__head">
        <h1 id="adm-orders-title" ref={heading} tabIndex={-1} className="adm-page__title">
          Orders
        </h1>
        <button type="button" className="btn btn-secondary btn-small" onClick={exportCsv} disabled={exporting} data-testid="export-csv">
          <DownloadIcon />
          {exporting ? 'Exporting…' : 'Export CSV'}
        </button>
      </div>
      <div aria-live="polite" className="adm-live">
        {exportMessage && (
          <p className={`adm-alert ${exportMessage.tone === 'ok' ? 'adm-alert--ok' : 'adm-alert--error'}`} data-testid="export-message">
            {exportMessage.text}
          </p>
        )}
      </div>

      <form className="adm-search" role="search" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor={searchId} className="adm-label">
          Search orders
        </label>
        <div className="adm-search__box">
          <SearchIcon className="adm-search__icon" />
          <input
            id={searchId}
            className="adm-input adm-search__input"
            type="search"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            placeholder="Order number, name, email or person"
            value={text}
            onChange={(e) => setText(e.target.value)}
            data-testid="order-search"
          />
        </div>
      </form>

      <StatusTabs tab={tab} counts={counts} onChange={changeTab} panelId={panelId} idBase={idBase} />
      {capped && <p className="adm-note">Counts cover the {API_LIMIT} newest orders{q ? ' that match' : ''}.</p>}

      <div role="tabpanel" id={panelId} aria-labelledby={`${idBase}-${tab}`} className="adm-tabpanel" data-testid="orders-panel">
        {listError !== undefined && visible === undefined ? (
          <LoadError error={listError} onRetry={() => (all.error !== undefined ? all.reload() : tabOnly.reload())} what="orders" />
        ) : loadingList || visible === undefined ? (
          <Loading>Loading orders…</Loading>
        ) : visible.length === 0 ? (
          <div className="adm-empty" data-testid="orders-empty">
            {q ? (
              <>
                <p>
                  No {tab === 'all' ? '' : `${tabLabel.toLowerCase()} `}orders match “{q}”.
                </p>
                <button type="button" className="btn btn-quiet btn-small" onClick={clearSearch}>
                  Clear search
                </button>
              </>
            ) : orders && orders.length === 0 ? (
              <p>No orders yet. They show up here as soon as someone checks out.</p>
            ) : (
              <p>No orders in {tabLabel} right now.</p>
            )}
          </div>
        ) : (
          <>
            <p className="adm-result" aria-live="polite" data-testid="orders-count">
              {plural(visible.length, 'order')}
              {q ? ` matching “${q}”` : ''}
            </p>
            <OrderList orders={visible} fromLabel="Orders" label={`${tabLabel} orders`} />
          </>
        )}
      </div>
    </section>
  );
}
