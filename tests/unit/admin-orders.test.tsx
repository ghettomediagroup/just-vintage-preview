/** Orders list: status tabs and counts, keyboard tabs, debounced search sent as q, the 200 cap, empty states and CSV export. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../src/lib/api';
import { csvFileName, dateStamp } from '../../src/features/admin/format';
import { matchesTab, ORDER_TABS } from '../../src/features/admin/OrdersPage';
import type { AdminOrderSummary, OrderStatus } from '../../src/types/commerce';
import { SETTINGS, STATS, makeOrder, renderAdmin, sampleOrders, summaryOf } from './admin-test-utils';

vi.mock('../../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/api')>();
  const admin = Object.fromEntries(Object.keys(actual.api.admin).map((key) => [key, vi.fn()])) as unknown as typeof actual.api.admin;
  return { ...actual, ADMIN_ON_THIS_ORIGIN: true, api: { ...actual.api, admin } };
});

const admin = vi.mocked(api.admin);
let summaries: AdminOrderSummary[];

/** A fake list endpoint: filters like the Worker (status and q). */
function listLike(all: AdminOrderSummary[]) {
  return async (params: { status?: OrderStatus | 'open' | 'all'; q?: string } = {}) => {
    const q = (params.q ?? '').toLowerCase();
    const status = params.status ?? 'all';
    return {
      orders: all
        .filter((o) => (status === 'all' ? true : status === 'open' ? o.status !== 'delivered' && o.status !== 'cancelled' : o.status === status))
        .filter((o) => !q || [o.id, o.customerName, o.customerEmail, o.peopleSummary].some((v) => v.toLowerCase().includes(q))),
    };
  };
}

const rows = () => screen.queryAllByTestId(/^order-row-/);

beforeEach(() => {
  vi.resetAllMocks();
  summaries = sampleOrders().map(summaryOf);
  admin.session.mockResolvedValue({ signedIn: true });
  admin.stats.mockResolvedValue(STATS);
  admin.settings.mockResolvedValue(SETTINGS);
  admin.orders.mockImplementation(listLike(summaries));
});

afterEach(() => {
  cleanup();
});

describe('status tabs', () => {
  it('matches the contract: Open is everything except delivered and cancelled', () => {
    const statuses: OrderStatus[] = ['pending_payment', 'requested', 'paid', 'in_production', 'shipped', 'delivered', 'cancelled'];
    expect(statuses.filter((s) => matchesTab(s, 'open'))).toEqual(['pending_payment', 'requested', 'paid', 'in_production', 'shipped']);
    expect(statuses.filter((s) => matchesTab(s, 'all'))).toEqual(statuses);
    expect(statuses.filter((s) => matchesTab(s, 'paid'))).toEqual(['paid']);
    expect(ORDER_TABS.map((t) => t.label)).toEqual([
      'Open',
      'To print',
      'Printing',
      'Shipped',
      'Delivered',
      'Requested',
      'Awaiting payment',
      'Cancelled',
      'All',
    ]);
  });

  it('shows counts on every tab and lists open orders by default', async () => {
    renderAdmin('/admin/orders');
    await waitFor(() => expect(rows()).toHaveLength(6));
    expect(admin.orders).toHaveBeenCalledWith({ status: 'all' });
    const counts = Object.fromEntries(ORDER_TABS.map(({ id }) => [id, screen.getByTestId(`tab-count-${id}`).textContent]));
    expect(counts).toEqual({
      open: '6',
      paid: '2',
      in_production: '1',
      shipped: '1',
      delivered: '1',
      requested: '1',
      pending_payment: '1',
      cancelled: '1',
      all: '8',
    });
    expect(screen.getByRole('tab', { name: /^Open/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', screen.getByRole('tab', { name: /^Open/ }).id);
  });

  it('filters by tab, keeps it in the URL, and works with the arrow keys', async () => {
    const user = userEvent.setup();
    const { router } = renderAdmin('/admin/orders');
    await waitFor(() => expect(rows()).toHaveLength(6));

    await user.click(screen.getByRole('tab', { name: /^To print/ }));
    expect(router.state.location.search).toBe('?status=paid');
    expect(rows().map((r) => r.dataset.status)).toEqual(['paid', 'paid']);

    const toPrint = screen.getByRole('tab', { name: /^To print/ });
    expect(toPrint).toHaveAttribute('tabindex', '0');
    toPrint.focus();
    await user.keyboard('{ArrowRight}');
    const printing = screen.getByRole('tab', { name: /^Printing/ });
    expect(printing).toHaveFocus();
    expect(printing).toHaveAttribute('aria-selected', 'true');
    expect(rows().map((r) => r.dataset.status)).toEqual(['in_production']);
    await user.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: /^Open/ })).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: /^All/ })).toHaveFocus();
    expect(rows()).toHaveLength(8);
  });

  it('opens on the tab in the URL', async () => {
    renderAdmin('/admin/orders?status=cancelled');
    await waitFor(() => expect(rows().map((r) => r.dataset.testid)).toEqual(['order-row-JV-CANC22']));
    expect(screen.getByRole('tab', { name: /^Cancelled/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('shows each order with its id, customer, people, shirts, total, status and demo badge', async () => {
    renderAdmin('/admin/orders?status=all');
    const row = await screen.findByTestId('order-row-JV-PAID22');
    expect(within(row).getByRole('link', { name: 'Order JV-PAID22' })).toHaveAttribute('href', '/admin/orders/JV-PAID22');
    expect(row).toHaveTextContent('Pat Example');
    expect(row).toHaveTextContent('Mary Lou Allison Gardner Little, Edgar Amos Love');
    expect(row).toHaveTextContent('2 shirts');
    expect(row).toHaveTextContent('$74.95');
    expect(within(row).getByTestId('status-pill')).toHaveTextContent('To print');
    expect(within(row).getByTestId('demo-badge')).toBeInTheDocument();
    expect(within(screen.getByTestId('order-row-JV-PAID33')).queryByTestId('demo-badge')).not.toBeInTheDocument();
  });
});

describe('search', () => {
  it('sends the search to the API after a pause and filters the list', async () => {
    const user = userEvent.setup();
    const { router } = renderAdmin('/admin/orders?status=all');
    await waitFor(() => expect(rows()).toHaveLength(8));
    admin.orders.mockClear();
    await user.type(screen.getByRole('searchbox', { name: 'Search orders' }), 'douglass');
    // Debounced: one request for the whole word, not one per letter.
    await waitFor(() => expect(admin.orders).toHaveBeenCalledWith({ status: 'all', q: 'douglass' }));
    expect(admin.orders).toHaveBeenCalledTimes(1);
    expect(router.state.location.search).toBe('?status=all&q=douglass');
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(screen.getByTestId('orders-count')).toHaveTextContent('2 orders matching “douglass”');
  });

  it('has an empty state with Clear search, and one for an empty store', async () => {
    const user = userEvent.setup();
    renderAdmin('/admin/orders?q=nobody');
    expect(await screen.findByTestId('orders-empty')).toHaveTextContent('No open orders match “nobody”.');
    expect(screen.getByRole('searchbox')).toHaveValue('nobody');
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    await waitFor(() => expect(rows()).toHaveLength(6));
    expect(screen.getByRole('searchbox')).toHaveValue('');

    cleanup();
    admin.orders.mockResolvedValue({ orders: [] });
    renderAdmin('/admin/orders');
    expect(await screen.findByTestId('orders-empty')).toHaveTextContent('No orders yet. They show up here as soon as someone checks out.');
  });

  it('when 200 orders come back, asks the API for the selected tab and says counts are partial', async () => {
    const many = Array.from({ length: 200 }, (_, i) => summaryOf(makeOrder({ id: `JV-M${String(i).padStart(5, '0')}`, status: 'shipped' })));
    const printing = [summaryOf(makeOrder({ id: 'JV-PRNT22', status: 'in_production' }))];
    admin.orders.mockImplementation(async (params = {}) => ({ orders: params.status === 'in_production' ? printing : many }));
    renderAdmin('/admin/orders?status=in_production');
    await waitFor(() => expect(admin.orders).toHaveBeenCalledWith({ status: 'in_production' }));
    await waitFor(() => expect(rows().map((r) => r.dataset.testid)).toEqual(['order-row-JV-PRNT22']));
    expect(screen.getByText('Counts cover the 200 newest orders.')).toBeInTheDocument();
  });
});

describe('CSV export', () => {
  it('downloads the CSV as just-vintage-orders-YYYY-MM-DD.csv', async () => {
    const user = userEvent.setup();
    admin.exportCsv.mockResolvedValue('order_id,status\r\nJV-PAID22,paid');
    const created: Blob[] = [];
    // jsdom has no object URLs.
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: (blob: Blob) => {
        created.push(blob);
        return 'blob:test';
      },
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => {} });
    const clicks: HTMLAnchorElement[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(this);
    });

    renderAdmin('/admin/orders');
    await user.click(await screen.findByTestId('export-csv'));
    await waitFor(() => expect(clicks).toHaveLength(1));
    expect(clicks[0]!.download).toBe(csvFileName());
    expect(csvFileName(new Date(2026, 11, 1))).toBe('just-vintage-orders-2026-12-01.csv');
    expect(dateStamp(new Date(2027, 0, 9))).toBe('2027-01-09');
    // A byte order mark first, so spreadsheet apps read the Greek letters as UTF-8.
    const bytes = new Uint8Array(await created[0]!.arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toBe('order_id,status\r\nJV-PAID22,paid');
    expect(screen.getByTestId('export-message')).toHaveTextContent(`Downloaded ${csvFileName()}.`);
    click.mockRestore();
  });

  it('says so when the export fails', async () => {
    const user = userEvent.setup();
    const { ApiError } = await import('../../src/lib/api');
    admin.exportCsv.mockRejectedValue(new ApiError('Something broke on the server.', 500));
    renderAdmin('/admin/orders');
    await user.click(await screen.findByTestId('export-csv'));
    expect(await screen.findByTestId('export-message')).toHaveTextContent('Could not export orders. Something broke on the server.');
  });
});
