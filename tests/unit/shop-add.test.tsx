/**
 * Adding to the cart from the customizer (prices in step 3, Add to cart, Update cart from the
 * cart's Edit design), from saved designs, and the header's live cart count. The store API is mocked.
 */
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';

vi.mock('../../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/api')>();
  return { ...actual, api: { ...actual.api, config: vi.fn(), checkout: vi.fn(), order: vi.fn(), lookup: vi.fn() } };
});

import { api } from '../../src/lib/api';
import { __resetCartForTests, getCart } from '../../src/lib/cart';
import { DEFAULT_PRICING } from '../../src/lib/pricing';
import { __resetStorageForTests, saveDesign } from '../../src/lib/storage';
import { SiteHeader } from '../../src/components/SiteHeader';
import { DesignPage } from '../../src/features/customizer/DesignPage';
import { SavedPage } from '../../src/features/customizer/SavedPage';
import { __resetStoreConfigForTests } from '../../src/features/shop/useStoreConfig';
import type { PublicConfig } from '../../src/types/commerce';

const mockedApi = vi.mocked(api);
const EDGAR = { personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', garmentId: 'royal-purple' };
const CONFIG: PublicConfig = { mode: 'demo', acceptingOrders: true, pricing: DEFAULT_PRICING, stripeReady: false, shipsTo: ['US'] };

function renderAt(url: string, state?: unknown) {
  const withHeader = (page: ReactNode) => (
    <>
      <SiteHeader />
      {page}
    </>
  );
  const router = createMemoryRouter(
    [
      { path: '/design', element: withHeader(<DesignPage />) },
      { path: '/saved', element: withHeader(<SavedPage />) },
      { path: '*', element: withHeader(<p>Other page</p>) },
    ],
    { initialEntries: [state ? { pathname: url.split('?')[0]!, search: `?${url.split('?')[1] ?? ''}`, state } : url] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const radioIn = (testId: string) => within(screen.getByTestId(testId)).getByRole('radio');
const headerCart = () => screen.getByTestId('header-cart');

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  __resetCartForTests();
  __resetStorageForTests();
  __resetStoreConfigForTests();
  mockedApi.config.mockReset();
  mockedApi.config.mockResolvedValue(CONFIG);
});

afterEach(() => {
  cleanup();
});

describe('customizer', () => {
  it('shows prices in step 3 and adds the finished design to the cart', async () => {
    const user = userEvent.setup();
    renderAt(`/design?person=${EDGAR.personId}&quote=${EDGAR.quoteId}`);
    expect(screen.getByTestId('step-customize')).toBeInTheDocument();
    expect(screen.getByTestId('unit-price')).toHaveTextContent('From $34 per shirt');
    expect(screen.getByTestId('size-upcharge-2XL')).toHaveTextContent('+$3');
    expect(screen.getByTestId('size-upcharge-3XL')).toHaveTextContent('+$5');
    expect(screen.queryByTestId('size-upcharge-XL')).not.toBeInTheDocument();
    expect(radioIn('size-option-2XL')).toHaveAccessibleName('2XL, 2X large, $3 more');
    expect(screen.getByTestId('size-guide-link')).toHaveAttribute('href', '/size-guide');

    // Not complete without a size: it explains instead of adding.
    const add = screen.getByTestId('add-to-cart');
    expect(add).toHaveAttribute('aria-disabled', 'true');
    await user.click(add);
    expect(screen.getByTestId('save-status')).toHaveTextContent('Choose a size');
    expect(getCart()).toEqual([]);
    expect(headerCart()).toHaveAccessibleName('Cart, 0 items');

    await user.click(radioIn('size-option-2XL'));
    expect(screen.getByTestId('unit-price')).toHaveTextContent('Price $37 per shirt in 2XL');
    expect(add).not.toHaveAttribute('aria-disabled');
    await user.click(add);
    expect(screen.getByTestId('cart-status')).toHaveTextContent('Added to cart');
    expect(screen.getByTestId('cart-status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByRole('link', { name: 'View cart (1)' })).toHaveAttribute('href', '/cart');
    expect(getCart()).toEqual([expect.objectContaining({ ...EDGAR, size: '2XL', qty: 1 })]);
    expect(headerCart()).toHaveAccessibleName('Cart, 1 item');

    await user.click(add);
    expect(getCart()[0]!.qty).toBe(2);
    expect(headerCart()).toHaveAccessibleName('Cart, 2 items');

    // Saving still works beside it, and a new choice clears the cart message.
    await user.click(screen.getByTestId('save-design'));
    expect(screen.getByTestId('save-status')).toHaveTextContent('Design saved');
    expect(screen.getByTestId('cart-status')).toBeEmptyDOMElement();
    expect(screen.getByTestId('save-design')).toHaveAccessibleName('Update design');
  });

  it('opened from the cart’s Edit design, it updates that cart line and keeps its quantity', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(
      'jvnf.v1.cart',
      JSON.stringify([{ ...EDGAR, size: 'L', qty: 3, id: 'line-1', addedAt: '2026-12-01T10:00:00.000Z' }]),
    );
    __resetCartForTests();
    renderAt(`/design?person=${EDGAR.personId}&quote=${EDGAR.quoteId}&color=${EDGAR.garmentId}&size=L`, { cartLineId: 'line-1' });
    const add = screen.getByTestId('add-to-cart');
    expect(add).toHaveTextContent('Update cart');
    await user.click(radioIn('size-option-XL'));
    await user.click(add);
    expect(screen.getByTestId('cart-status')).toHaveTextContent('Cart updated');
    expect(getCart()).toEqual([expect.objectContaining({ ...EDGAR, size: 'XL', qty: 3 })]);
    // Changing it again updates the same (new) line rather than adding another.
    await user.click(radioIn('size-option-M'));
    await user.click(add);
    expect(getCart()).toEqual([expect.objectContaining({ size: 'M', qty: 3 })]);
  });
});

describe('saved designs', () => {
  it('adds a saved design to the cart', async () => {
    const user = userEvent.setup();
    const { design } = saveDesign({ ...EDGAR, size: 'M' });
    renderAt('/saved');
    await user.click(screen.getByTestId(`saved-add-${design.id}`));
    expect(screen.getByTestId('saved-status')).toHaveTextContent('Added the Edgar Amos Love design to your cart.');
    expect(screen.getByRole('link', { name: 'View cart' })).toHaveAttribute('href', '/cart');
    expect(getCart()).toEqual([expect.objectContaining({ ...EDGAR, size: 'M', qty: 1 })]);
    expect(headerCart()).toHaveAccessibleName('Cart, 1 item');
    expect(screen.getByTestId(`saved-open-${design.id}`)).toBeInTheDocument();
  });
});
