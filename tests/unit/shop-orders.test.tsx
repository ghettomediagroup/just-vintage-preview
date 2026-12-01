/**
 * After checkout: the confirmation page in each state, the order page with its status timeline,
 * items read from the order snapshot, tracking, Track your order, and the order list kept in this
 * browser. The store API is mocked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';

vi.mock('../../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/api')>();
  return { ...actual, api: { ...actual.api, config: vi.fn(), checkout: vi.fn(), order: vi.fn(), lookup: vi.fn() } };
});

import { api, ApiError } from '../../src/lib/api';
import { __resetCartForTests, addToCart, getCart } from '../../src/lib/cart';
import { DEFAULT_PRICING } from '../../src/lib/pricing';
import { buildItemSnapshot } from '../../src/lib/productionSpec';
import { OrderedPage } from '../../src/features/shop/OrderedPage';
import { buildSteps, OrderPage } from '../../src/features/shop/OrderPage';
import {
  __resetOrderHistoryForTests,
  getPendingCheckout,
  getRememberedOrders,
  MAX_REMEMBERED_ORDERS,
  ORDERS_KEY,
  rememberOrder,
  setPendingCheckout,
} from '../../src/features/shop/orderHistory';
import { normalizeOrderNumber, TrackOrderPage } from '../../src/features/shop/TrackOrderPage';
import { __resetStoreConfigForTests } from '../../src/features/shop/useStoreConfig';
import type { OrderItemSnapshot, OrderStatus, PublicConfig, PublicOrder } from '../../src/types/commerce';

const mockedApi = vi.mocked(api);
const ID = 'JV-7K2M9Q';
const TOKEN = '0123456789abcdef0123456789abcdef';
const EDGAR = { personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', garmentId: 'royal-purple', size: 'XL' as const };

const CONFIG: PublicConfig = { mode: 'demo', acceptingOrders: true, pricing: DEFAULT_PRICING, stripeReady: false, shipsTo: ['US'] };

function snapshot(qty = 2): OrderItemSnapshot {
  return buildItemSnapshot(EDGAR, qty, DEFAULT_PRICING)!;
}

function order(status: OrderStatus, extra: Partial<PublicOrder> = {}): PublicOrder {
  const at = (day: number) => `2026-12-0${day}T15:00:00.000Z`;
  const reached: OrderStatus[] = [];
  if (['paid', 'in_production', 'shipped', 'delivered'].includes(status)) reached.push('paid');
  if (['in_production', 'shipped', 'delivered'].includes(status)) reached.push('in_production');
  if (['shipped', 'delivered'].includes(status)) reached.push('shipped');
  if (status === 'delivered') reached.push('delivered');
  if (status === 'cancelled') reached.push('cancelled');
  return {
    id: ID,
    status,
    mode: 'demo',
    isDemo: true,
    createdAt: at(1),
    paidAt: reached.includes('paid') ? at(1) : undefined,
    customerName: 'Test Shopper',
    shipToSummary: 'Chicago, IL',
    items: [snapshot()],
    subtotalCents: 6800,
    shippingCents: 695,
    taxCents: 0,
    discountCents: 0,
    totalCents: 7495,
    productionTimeText: 'Printed to order in 5 to 7 business days, then shipped.',
    timeline: reached.map((s, i) => ({ status: s, at: at(i + 1) })),
    ...extra,
  };
}

function renderAt(url: string) {
  const router = createMemoryRouter(
    [
      { path: '/ordered', element: <OrderedPage /> },
      { path: '/orders', element: <TrackOrderPage /> },
      { path: '/orders/:orderId', element: <OrderPage /> },
      { path: '*', element: <p>Other page</p> },
    ],
    { initialEntries: [url] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  __resetCartForTests();
  __resetStoreConfigForTests();
  __resetOrderHistoryForTests();
  for (const fn of [mockedApi.config, mockedApi.checkout, mockedApi.order, mockedApi.lookup]) fn.mockReset();
  mockedApi.config.mockResolvedValue(CONFIG);
});

afterEach(() => {
  cleanup();
});

describe('confirmation page', () => {
  it('thanks the shopper and shows the order number, demo badge, next steps, items and totals', async () => {
    mockedApi.order.mockResolvedValue(order('paid'));
    renderAt(`/ordered?ref=${ID}&t=${TOKEN}`);
    const heading = await screen.findByRole('heading', { level: 1, name: /Thank you/ });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(mockedApi.order).toHaveBeenCalledWith(ID, TOKEN);
    expect(screen.getByTestId('order-number')).toHaveTextContent(ID);
    expect(screen.getByTestId('demo-badge')).toHaveTextContent('Demo order · no card charged');
    expect(screen.getByTestId('order-confirmation')).toHaveTextContent('No card was charged, and nothing will be printed or shipped.');
    const next = screen.getByRole('region', { name: 'What happens next' });
    expect(next).toHaveTextContent('Printed to order in 5 to 7 business days, then shipped.');
    expect(screen.getByTestId('order-item')).toHaveTextContent('Edgar Amos Love');
    expect(screen.getByTestId('order-item')).toHaveTextContent('Qty 2');
    expect(screen.getByTestId('order-subtotal')).toHaveTextContent('$68');
    expect(screen.getByTestId('order-shipping')).toHaveTextContent('$6.95');
    expect(screen.getByTestId('order-total')).toHaveTextContent('$74.95');
    expect(screen.queryByTestId('order-tax')).not.toBeInTheDocument();
    expect(screen.getByTestId('order-confirmation')).toHaveTextContent('Shipping to Chicago, IL');
    expect(screen.getByTestId('order-page-link')).toHaveAttribute('href', `/orders/${ID}?t=${TOKEN}`);
    for (const link of screen.getAllByRole('link', { name: 'Track your order' })) expect(link).toHaveAttribute('href', '/orders');
  });

  it('a request order promises a payment link and shows no demo badge', async () => {
    mockedApi.order.mockResolvedValue(order('requested', { mode: 'request', isDemo: false, taxCents: 49, discountCents: 500 }));
    renderAt(`/ordered?ref=${ID}&t=${TOKEN}`);
    expect(await screen.findByRole('heading', { level: 1, name: /Thank you/ })).toBeInTheDocument();
    expect(screen.getByTestId('order-confirmation')).toHaveTextContent('We will email you a secure payment link to confirm your order.');
    expect(screen.queryByTestId('demo-badge')).not.toBeInTheDocument();
    expect(screen.getByTestId('order-tax')).toHaveTextContent('$0.49');
    expect(screen.getByTestId('order-discount')).toHaveTextContent('−$5');
  });

  it('waits for an unconfirmed Stripe payment, then clears the cart it kept once the order is paid', async () => {
    const user = userEvent.setup();
    addToCart(EDGAR);
    setPendingCheckout(ID);
    mockedApi.order.mockResolvedValueOnce(order('pending_payment', { mode: 'stripe', isDemo: false }));
    renderAt(`/ordered?ref=${ID}&t=${TOKEN}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Payment not confirmed yet' })).toBeInTheDocument();
    expect(getCart()).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Back to your cart' })).toHaveAttribute('href', '/cart');

    mockedApi.order.mockResolvedValueOnce(order('paid', { mode: 'stripe', isDemo: false }));
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    const heading = await screen.findByRole('heading', { level: 1, name: /Thank you/ });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.getByTestId('order-confirmation')).toHaveTextContent('Your payment went through.');
    expect(getCart()).toEqual([]);
    expect(getPendingCheckout()).toBeNull();
  });

  it('does not clear the cart for an order this browser did not start', async () => {
    addToCart(EDGAR);
    mockedApi.order.mockResolvedValue(order('paid'));
    renderAt(`/ordered?ref=${ID}&t=${TOKEN}`);
    await screen.findByRole('heading', { level: 1, name: /Thank you/ });
    expect(getCart()).toHaveLength(1);
  });

  it('explains a cancelled order', async () => {
    mockedApi.order.mockResolvedValue(order('cancelled', { mode: 'stripe', isDemo: false }));
    renderAt(`/ordered?ref=${ID}&t=${TOKEN}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'This order was cancelled' })).toBeInTheDocument();
  });

  it('handles a wrong link, an incomplete link and an unreachable store', async () => {
    const user = userEvent.setup();
    mockedApi.order.mockRejectedValueOnce(new ApiError('We could not find that order.', 404));
    renderAt(`/ordered?ref=${ID}&t=${TOKEN}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'We could not find that order' })).toBeInTheDocument();
    cleanup();

    renderAt('/ordered?ref=JV-7K2M9Q');
    expect(screen.getByRole('heading', { level: 1, name: 'This confirmation link is incomplete' })).toBeInTheDocument();
    expect(mockedApi.order).toHaveBeenCalledTimes(1);
    cleanup();

    mockedApi.order.mockRejectedValueOnce(new ApiError('We could not reach the store right now. Check your connection and try again.', 0));
    renderAt(`/ordered?ref=${ID}&t=${TOKEN}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'We could not load your order' })).toBeInTheDocument();
    expect(screen.getByTestId('order-unreachable')).toHaveTextContent('Check your connection');
    mockedApi.order.mockResolvedValueOnce(order('paid'));
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 1, name: /Thank you/ })).toBeInTheDocument();
  });

  it('updates a remembered order with the server’s totals', async () => {
    rememberOrder({ id: ID, token: TOKEN, createdAt: '2026-12-01T15:00:00.000Z', totalCents: 7495, itemCount: 2 });
    mockedApi.order.mockResolvedValue(order('paid', { totalCents: 6995, discountCents: 500 }));
    renderAt(`/ordered?ref=${ID}&t=${TOKEN}`);
    await screen.findByRole('heading', { level: 1, name: /Thank you/ });
    expect(getRememberedOrders()[0]!.totalCents).toBe(6995);
  });
});

describe('order page', () => {
  it('shows the status timeline as an ordered list, tracking once shipped, and the items', async () => {
    mockedApi.order.mockResolvedValue(
      order('shipped', { tracking: { carrier: 'USPS', number: '9400111899223856925', url: 'https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111899223856925' } }),
    );
    renderAt(`/orders/${ID}?t=${TOKEN}`);
    expect(await screen.findByRole('heading', { level: 1, name: `Order ${ID}` })).toBeInTheDocument();
    expect(screen.getByTestId('order-status')).toHaveTextContent('Shipped');
    const timeline = screen.getByTestId('order-timeline');
    expect(timeline.tagName).toBe('OL');
    const steps = within(timeline).getAllByRole('listitem');
    expect(steps.map((s) => s.querySelector('.timeline__label')!.textContent)).toEqual([
      'Order placed, Completed',
      'Paid, Completed',
      'Printing, Completed',
      'Shipped, Current step',
      'Delivered, Not yet',
    ]);
    expect(steps[3]).toHaveAttribute('aria-current', 'step');
    expect(screen.getByTestId('order-tracking')).toHaveTextContent('USPS · 9400111899223856925');
    const track = screen.getByRole('link', { name: /Track the package/ });
    expect(track).toHaveAttribute('href', expect.stringContaining('usps.com'));
    expect(track).toHaveAttribute('target', '_blank');
    expect(screen.getByTestId('order-item')).toHaveTextContent('I want Omega to be a shining light');
    expect(screen.getByTestId('order-total')).toHaveTextContent('$74.95');
    expect(screen.getByTestId('demo-badge')).toBeInTheDocument();
  });

  it('works out each step for every status', () => {
    const states = (status: OrderStatus, extra: Partial<PublicOrder> = {}) =>
      buildSteps(order(status, extra)).map((s) => `${s.label}:${s.state}`);
    expect(states('requested', { isDemo: false })).toEqual([
      'Order placed:done',
      'Waiting for payment:current',
      'Printing:upcoming',
      'Shipped:upcoming',
      'Delivered:upcoming',
    ]);
    expect(states('pending_payment', { isDemo: false })[1]).toBe('Payment not confirmed yet:current');
    expect(states('paid', { isDemo: false })).toEqual([
      'Order placed:done',
      'Paid:current',
      'Printing:upcoming',
      'Shipped:upcoming',
      'Delivered:upcoming',
    ]);
    expect(states('in_production')[2]).toBe('Printing:current');
    expect(states('delivered').every((s) => s.endsWith(':done'))).toBe(true);
    expect(states('cancelled')).toEqual(['Order placed:done', 'Cancelled:cancelled']);
    const paidThenCancelled = order('cancelled', {
      timeline: [
        { status: 'paid', at: '2026-12-01T15:00:00.000Z' },
        { status: 'cancelled', at: '2026-12-02T15:00:00.000Z' },
      ],
    });
    expect(buildSteps(paidThenCancelled).map((s) => s.label)).toEqual(['Order placed', 'Paid', 'Cancelled']);
    expect(buildSteps(order('paid', { isDemo: false }))[1]!.note).toMatch(/^Next up: printing\./);
  });

  it('shows the words that were sold when the catalog no longer has that design', async () => {
    const gone: OrderItemSnapshot = { ...snapshot(1), quoteId: 'retired-quote', quoteText: 'A line that was later retired.' };
    mockedApi.order.mockResolvedValue(order('paid', { items: [gone] }));
    renderAt(`/orders/${ID}?t=${TOKEN}`);
    const item = await screen.findByTestId('order-item');
    expect(item).toHaveTextContent('A line that was later retired.');
    expect(item.querySelector('.shop-tee')).not.toBeNull();
    expect(item.querySelector('[data-testid="shirt-front"]')).toBeNull();
  });

  it('labels an organization slogan and credits the founder as honored', async () => {
    const slogan = buildItemSnapshot(
      { personId: 'mary-lou-allison-gardner-little', quoteId: 'sigma-gamma-rho-slogan', garmentId: 'royal-blue', size: 'M' },
      1,
      DEFAULT_PRICING,
    )!;
    mockedApi.order.mockResolvedValue(order('paid', { items: [slogan] }));
    renderAt(`/orders/${ID}?t=${TOKEN}`);
    const item = await screen.findByTestId('order-item');
    expect(item).toHaveTextContent('Sigma Gamma Rho slogan');
    expect(item).toHaveTextContent('Honoring founder Mary Lou Allison Gardner Little');
  });

  it('is friendly about a missing key or an unknown order', async () => {
    renderAt(`/orders/${ID}`);
    expect(screen.getByTestId('order-missing-token')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Look up this order' })).toHaveAttribute('href', `/orders?order=${ID}`);
    cleanup();
    mockedApi.order.mockRejectedValue(new ApiError('We could not find that order.', 404));
    renderAt(`/orders/${ID}?t=${TOKEN}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'We could not find that order' })).toBeInTheDocument();
  });
});

describe('track your order', () => {
  it('normalizes order numbers', () => {
    expect(normalizeOrderNumber('jv-7k2m9q')).toBe('JV-7K2M9Q');
    expect(normalizeOrderNumber(' JV 7K2M9Q ')).toBe('JV-7K2M9Q');
    expect(normalizeOrderNumber('7k2m9q')).toBe('JV-7K2M9Q');
  });

  it('checks the form, looks the order up and opens its page', async () => {
    const user = userEvent.setup();
    const router = renderAt('/orders');
    await user.click(screen.getByTestId('track-submit'));
    expect(screen.getByLabelText('Order number')).toHaveFocus();
    expect(screen.getByLabelText('Order number')).toHaveAccessibleDescription('Enter your order number. It starts with JV-.');
    expect(mockedApi.lookup).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Order number'), 'jv-7k2m9q');
    await user.type(screen.getByLabelText('Email'), 'shopper@example.com');
    mockedApi.lookup.mockRejectedValueOnce(new ApiError('We could not find that order.', 404));
    await user.click(screen.getByTestId('track-submit'));
    const error = await screen.findByTestId('track-error');
    expect(error).toHaveTextContent('We could not find an order with that number and email.');
    expect(mockedApi.lookup).toHaveBeenCalledWith(ID, 'shopper@example.com');

    mockedApi.lookup.mockResolvedValueOnce({ order: order('in_production'), token: TOKEN });
    mockedApi.order.mockResolvedValue(order('in_production'));
    await user.click(screen.getByTestId('track-submit'));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/orders/${ID}`));
    expect(router.state.location.search).toBe(`?t=${TOKEN}`);
    expect(await screen.findByRole('heading', { level: 1, name: `Order ${ID}` })).toBeInTheDocument();
    expect(screen.getByTestId('order-status')).toHaveTextContent('Printing');
  });

  it('shows the rate limit message from the store', async () => {
    const user = userEvent.setup();
    renderAt(`/orders?order=${ID}`);
    expect(screen.getByLabelText('Order number')).toHaveValue(ID);
    await user.type(screen.getByLabelText('Email'), 'shopper@example.com');
    mockedApi.lookup.mockRejectedValueOnce(new ApiError('Too many lookups. Please wait a few minutes and try again.', 429));
    await user.click(screen.getByTestId('track-submit'));
    expect(await screen.findByTestId('track-error')).toHaveTextContent('Too many lookups.');
  });

  it('lists orders placed in this browser, newest first, and can clear the list', async () => {
    const user = userEvent.setup();
    rememberOrder({ id: 'JV-AAAAAA', token: TOKEN, createdAt: '2026-11-01T10:00:00.000Z', totalCents: 4095, itemCount: 1 });
    rememberOrder({ id: ID, token: TOKEN, createdAt: '2026-12-01T10:00:00.000Z', totalCents: 7495, itemCount: 2 });
    renderAt('/orders');
    const list = screen.getByTestId('device-orders');
    const links = within(list).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual([
      `${ID}Dec 1, 2026 · 2 shirts · $74.95`,
      'JV-AAAAAANov 1, 2026 · 1 shirt · $40.95',
    ]);
    expect(links[0]).toHaveAttribute('href', `/orders/${ID}?t=${TOKEN}`);
    await user.click(screen.getByRole('button', { name: 'Clear this list' }));
    expect(within(list).queryAllByRole('link').filter((l) => l.textContent?.startsWith('JV-'))).toHaveLength(0);
  });
});

describe('orders kept in this browser', () => {
  it('keeps the newest 20, without duplicates, and skips corrupt entries', () => {
    const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    for (let i = 0; i < 25; i += 1) {
      rememberOrder({
        id: `JV-AB${alphabet[i]}${alphabet[i]}CD`,
        token: TOKEN,
        createdAt: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(),
        totalCents: 100 * i,
        itemCount: 1,
      });
    }
    const list = getRememberedOrders();
    expect(list).toHaveLength(MAX_REMEMBERED_ORDERS);
    expect(list[0]!.createdAt > list[1]!.createdAt).toBe(true);
    rememberOrder({ ...list[3]!, totalCents: 1 });
    expect(getRememberedOrders()).toHaveLength(MAX_REMEMBERED_ORDERS);
    expect(getRememberedOrders().filter((o) => o.id === list[3]!.id)).toHaveLength(1);

    window.localStorage.setItem(ORDERS_KEY, JSON.stringify([{ id: 'nope' }, 'x', null, { id: ID, token: TOKEN, createdAt: 'bad', totalCents: 1, itemCount: 1 }]));
    __resetOrderHistoryForTests();
    expect(getRememberedOrders()).toEqual([]);
    window.localStorage.setItem(ORDERS_KEY, '{not json');
    __resetOrderHistoryForTests();
    expect(getRememberedOrders()).toEqual([]);
  });
});
