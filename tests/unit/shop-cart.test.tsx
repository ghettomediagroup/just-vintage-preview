/**
 * The cart page: lines, totals with the store's prices, free shipping, tax, size and quantity
 * changes, remove with undo, the empty state, and what checkout shows while the store config
 * loads, when it cannot be reached and when ordering is paused. The store API is mocked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';

vi.mock('../../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/api')>();
  return { ...actual, api: { ...actual.api, config: vi.fn(), checkout: vi.fn(), order: vi.fn(), lookup: vi.fn() } };
});

import { api, ApiError } from '../../src/lib/api';
import { __resetCartForTests, addToCart, CART_KEY, getCart } from '../../src/lib/cart';
import { DEFAULT_PRICING, cartTotals } from '../../src/lib/pricing';
import { CartPage, cartMoneyRows } from '../../src/features/shop/CartPage';
import { __resetOrderHistoryForTests } from '../../src/features/shop/orderHistory';
import { __resetStoreConfigForTests, isPublicConfig } from '../../src/features/shop/useStoreConfig';
import type { PaymentMode, PublicConfig } from '../../src/types/commerce';

const mockedApi = vi.mocked(api);

const EDGAR = { personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', garmentId: 'royal-purple' };
const BALDWIN = { personId: 'james-baldwin', quoteId: 'james-baldwin-see-what-you-do', garmentId: 'sand' };

function config(mode: PaymentMode = 'demo', extra: Partial<PublicConfig> = {}): PublicConfig {
  return { mode, acceptingOrders: true, pricing: DEFAULT_PRICING, stripeReady: mode === 'stripe', shipsTo: ['US'], ...extra };
}

function renderCart() {
  const router = createMemoryRouter(
    [
      { path: '/cart', element: <CartPage /> },
      { path: '*', element: <p>Other page</p> },
    ],
    { initialEntries: ['/cart'] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

/** Line wrapper for a person (lines carry data-person). */
const lineFor = (personId: string) => document.querySelector<HTMLElement>(`[data-testid="cart-line"][data-person="${personId}"]`)!;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  __resetCartForTests();
  __resetStoreConfigForTests();
  __resetOrderHistoryForTests();
  mockedApi.config.mockReset();
  mockedApi.config.mockResolvedValue(config());
});

afterEach(() => {
  cleanup();
});

describe('cart money rows', () => {
  it('shows subtotal, shipping and total, with tax only when the store collects it', () => {
    const totals = cartTotals([{ size: 'L', qty: 1 }], DEFAULT_PRICING);
    const rows = cartMoneyRows(totals, DEFAULT_PRICING);
    expect(rows.map((r) => [r.label, r.value])).toEqual([
      ['Subtotal (1 shirt)', '$34'],
      ['Shipping', '$6.95'],
      ['Total', '$40.95'],
    ]);
    const taxed = { ...DEFAULT_PRICING, taxBps: 725 };
    const taxRows = cartMoneyRows(cartTotals([{ size: '2XL', qty: 3 }], taxed), taxed);
    expect(taxRows.map((r) => [r.label, r.value])).toEqual([
      ['Subtotal (3 shirts)', '$111'],
      ['Shipping', 'Free'],
      ['Sales tax (7.25%)', '$8.05'],
      ['Total', '$119.05'],
    ]);
    const tenPercent = { ...DEFAULT_PRICING, taxBps: 1000 };
    expect(cartMoneyRows(cartTotals([{ size: 'L', qty: 1 }], tenPercent), tenPercent)[2]!.label).toBe('Sales tax (10%)');
  });
});

describe('cart page', () => {
  it('lists each design with its price and the order totals', async () => {
    addToCart({ ...EDGAR, size: 'XL' }, 2);
    addToCart({ ...BALDWIN, size: '3XL' });
    renderCart();
    await screen.findByTestId('checkout-form');

    expect(screen.getByRole('heading', { level: 1, name: 'Your cart' })).toBeInTheDocument();
    expect(screen.getAllByTestId('cart-line')).toHaveLength(2);
    const edgar = lineFor('edgar-amos-love');
    expect(edgar).toHaveTextContent('Edgar Amos Love');
    expect(edgar).toHaveTextContent('Omega Psi Phi');
    expect(edgar).toHaveTextContent('I want Omega to be a shining light');
    expect(edgar).toHaveTextContent('Royal Purple');
    expect(within(edgar).getByTestId('cart-line-total')).toHaveTextContent('$68');
    expect(edgar).toHaveTextContent('$34 each');
    expect(within(lineFor('james-baldwin')).getByTestId('cart-line-total')).toHaveTextContent('$39');
    expect(lineFor('james-baldwin')).not.toHaveTextContent('each');

    expect(screen.getByTestId('cart-subtotal')).toHaveTextContent('$107');
    expect(screen.getByTestId('cart-shipping')).toHaveTextContent('Free');
    expect(screen.getByTestId('cart-total')).toHaveTextContent('$107');
    expect(screen.queryByTestId('cart-tax')).not.toBeInTheDocument();
    expect(screen.getByTestId('free-shipping-note')).toHaveTextContent('Free shipping on this order.');

    // Sizes list their upcharges; Edit opens the customizer with that design.
    const size = within(edgar).getByLabelText(/Size for the Edgar Amos Love shirt/);
    expect(within(size).getByRole('option', { name: '2XL (+$3)' })).toBeInTheDocument();
    expect(within(size).getByRole('option', { name: 'L' })).toBeInTheDocument();
    expect(within(edgar).getByTestId('cart-edit')).toHaveAttribute(
      'href',
      '/design?person=edgar-amos-love&quote=edgar-amos-love-shining-light&color=royal-purple&size=XL',
    );
  });

  it('says how far the cart is from free shipping and uses the store’s own prices', async () => {
    mockedApi.config.mockResolvedValue(
      config('demo', { pricing: { ...DEFAULT_PRICING, basePriceCents: 4000, shippingFlatCents: 500, freeShippingThresholdCents: 12000 } }),
    );
    addToCart({ ...EDGAR, size: 'L' });
    renderCart();
    await waitFor(() => expect(screen.getByTestId('cart-subtotal')).toHaveTextContent('$40'));
    expect(screen.getByTestId('cart-shipping')).toHaveTextContent('$5');
    expect(screen.getByTestId('cart-total')).toHaveTextContent('$45');
    expect(screen.getByTestId('free-shipping-note')).toHaveTextContent('Add $80 more for free shipping.');
  });

  it('changes quantity and size, and keeps quantity between 1 and 20', async () => {
    const user = userEvent.setup();
    addToCart({ ...EDGAR, size: 'L' });
    renderCart();
    await screen.findByTestId('checkout-form');
    const line = lineFor('edgar-amos-love');
    const down = within(line).getByTestId('cart-qty-down');
    expect(down).toHaveAttribute('aria-disabled', 'true');
    await user.click(down);
    expect(getCart()[0]!.qty).toBe(1);

    await user.click(within(line).getByTestId('cart-qty-up'));
    expect(within(line).getByLabelText(/Quantity of the Edgar Amos Love shirt/)).toHaveValue(2);
    expect(screen.getByTestId('cart-page-status')).toHaveTextContent('Quantity 2.');
    expect(screen.getByTestId('cart-subtotal')).toHaveTextContent('$68');

    const qty = within(line).getByTestId('cart-qty');
    await user.clear(qty);
    await user.type(qty, '45');
    await user.tab();
    expect(getCart()[0]!.qty).toBe(20);
    expect(within(line).getByTestId('cart-qty-up')).toHaveAttribute('aria-disabled', 'true');
    expect(line).toHaveTextContent('Up to 20 of each design.');

    await user.selectOptions(within(line).getByTestId('cart-size'), '3XL');
    expect(getCart()[0]!.size).toBe('3XL');
    expect(screen.getByTestId('cart-page-status')).toHaveTextContent('Size changed to 3XL. $39 each.');
    expect(screen.getByTestId('cart-subtotal')).toHaveTextContent('$780');
  });

  it('removes a line with undo, which puts it back where it was', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(
      CART_KEY,
      JSON.stringify([
        { ...EDGAR, size: 'L', qty: 1, id: 'line-1', addedAt: '2026-12-01T10:00:00.000Z' },
        { ...BALDWIN, size: 'M', qty: 1, id: 'line-2', addedAt: '2026-12-01T10:05:00.000Z' },
      ]),
    );
    __resetCartForTests();
    renderCart();
    await screen.findByTestId('checkout-form');
    await user.click(within(lineFor('edgar-amos-love')).getByTestId('cart-remove'));
    expect(screen.getAllByTestId('cart-line')).toHaveLength(1);
    expect(screen.getByTestId('cart-page-status')).toHaveTextContent('Removed the Edgar Amos Love shirt from your cart.');
    const undo = screen.getByTestId('cart-undo');
    expect(undo).toHaveFocus();
    await user.click(undo);
    const lines = screen.getAllByTestId('cart-line');
    expect(lines.map((l) => l.dataset.person)).toEqual(['edgar-amos-love', 'james-baldwin']);
    expect(screen.queryByTestId('cart-undo')).not.toBeInTheDocument();
    expect(within(lines[0]!).getByRole('link', { name: 'Edgar Amos Love' })).toHaveFocus();
  });

  it('shows an empty cart with links to start a design', async () => {
    renderCart();
    expect(screen.getByTestId('cart-empty')).toHaveTextContent('Your cart is empty');
    expect(screen.getByRole('link', { name: 'Design your shirt' })).toHaveAttribute('href', '/design');
    expect(screen.queryByTestId('checkout-form')).not.toBeInTheDocument();
  });

  it('follows cart changes made elsewhere (another tab)', async () => {
    renderCart();
    expect(screen.getByTestId('cart-empty')).toBeInTheDocument();
    act(() => {
      addToCart({ ...EDGAR, size: 'M' });
    });
    expect(await screen.findByTestId('cart-line')).toHaveTextContent('Edgar Amos Love');
    expect(window.localStorage.getItem(CART_KEY)).toContain('edgar-amos-love');
  });
});

describe('checkout availability', () => {
  it('keeps prices showing while the store settings load', async () => {
    mockedApi.config.mockReturnValue(new Promise(() => {}));
    addToCart({ ...EDGAR, size: 'L' });
    renderCart();
    expect(screen.getByText('Checking that the store is open…')).toBeInTheDocument();
    expect(screen.getByTestId('cart-total')).toHaveTextContent('$40.95');
    expect(screen.queryByTestId('checkout-form')).not.toBeInTheDocument();
  });

  it('explains that ordering is unavailable when the API cannot be reached, and can try again', async () => {
    const user = userEvent.setup();
    mockedApi.config.mockRejectedValueOnce(new ApiError('We could not reach the store right now.', 0));
    addToCart({ ...EDGAR, size: '2XL' });
    renderCart();
    const banner = await screen.findByTestId('checkout-mode');
    expect(banner).toHaveAttribute('data-mode', 'offline');
    expect(banner).toHaveTextContent('Ordering is not available on this copy of the site.');
    expect(screen.getByTestId('cart-subtotal')).toHaveTextContent('$37');
    expect(screen.queryByTestId('checkout-form')).not.toBeInTheDocument();

    mockedApi.config.mockResolvedValueOnce(config('request'));
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('checkout-form')).toBeInTheDocument();
    expect(screen.getByTestId('checkout-mode')).toHaveAttribute('data-mode', 'request');
  });

  it('treats a non-store answer (a static host’s web page) as unreachable', async () => {
    mockedApi.config.mockResolvedValue('<!doctype html>' as unknown as PublicConfig);
    addToCart({ ...EDGAR, size: 'L' });
    renderCart();
    expect(await screen.findByTestId('checkout-mode')).toHaveAttribute('data-mode', 'offline');
    expect(isPublicConfig(null)).toBe(false);
    expect(isPublicConfig({ ...config(), pricing: { ...DEFAULT_PRICING, basePriceCents: -1 } })).toBe(false);
    expect(isPublicConfig(config('stripe'))).toBe(true);
  });

  it('closes checkout with a message when ordering is paused', async () => {
    mockedApi.config.mockResolvedValue(config('demo', { acceptingOrders: false }));
    addToCart({ ...EDGAR, size: 'L' });
    renderCart();
    const banner = await screen.findByTestId('checkout-mode');
    expect(banner).toHaveTextContent('Ordering is paused right now.');
    expect(screen.queryByTestId('checkout-form')).not.toBeInTheDocument();
    expect(screen.getByTestId('cart-total')).toHaveTextContent('$40.95');
  });

  it('asks the API once per visit and reuses the answer across pages', async () => {
    addToCart({ ...EDGAR, size: 'L' });
    renderCart();
    await screen.findByTestId('checkout-form');
    cleanup();
    renderCart();
    await screen.findByTestId('checkout-form');
    expect(mockedApi.config).toHaveBeenCalledTimes(1);
  });
});
