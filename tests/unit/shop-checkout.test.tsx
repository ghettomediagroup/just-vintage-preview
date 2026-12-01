/**
 * Checkout: the validation rules (mirroring the API), the request that is sent, the banner and
 * button for each payment mode, field errors and the error summary, a successful demo order, server
 * errors and the guard against following a payment link that is not a web address.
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
import { CartPage } from '../../src/features/shop/CartPage';
import {
  buildCheckoutRequest,
  cleanZip,
  EMPTY_FIELDS,
  siteRoot,
  validateCheckout,
  validateField,
  type CheckoutFields,
} from '../../src/features/shop/checkout';
import { __resetOrderHistoryForTests, getPendingCheckout, getRememberedOrders, ORDERS_KEY } from '../../src/features/shop/orderHistory';
import { __resetStoreConfigForTests } from '../../src/features/shop/useStoreConfig';
import type { CartLine, PaymentMode, PublicConfig } from '../../src/types/commerce';

const mockedApi = vi.mocked(api);
const EDGAR = { personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', garmentId: 'royal-purple' };

const FILLED: CheckoutFields = {
  ...EMPTY_FIELDS,
  name: 'Test Shopper',
  email: 'shopper@example.com',
  shipName: 'Test Shopper',
  line1: '123 Main Street',
  city: 'Chicago',
  state: 'IL',
  postalCode: '60615',
  acknowledged: true,
};

function config(mode: PaymentMode = 'demo', extra: Partial<PublicConfig> = {}): PublicConfig {
  return { mode, acceptingOrders: true, pricing: DEFAULT_PRICING, stripeReady: mode === 'stripe', shipsTo: ['US'], ...extra };
}

function renderCart() {
  const router = createMemoryRouter(
    [
      { path: '/cart', element: <CartPage /> },
      { path: '/ordered', element: <p>Confirmation page</p> },
      { path: '*', element: <p>Other page</p> },
    ],
    { initialEntries: ['/cart'] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

async function fillForm(user: ReturnType<typeof userEvent.setup>, address = true) {
  await user.type(screen.getByLabelText('Full name'), 'Test Shopper');
  await user.type(screen.getByLabelText(/^Email/), 'shopper@example.com');
  if (address) {
    await user.type(screen.getByLabelText('Street address'), '123 Main Street');
    await user.type(screen.getByLabelText('City'), 'Chicago');
    await user.selectOptions(screen.getByLabelText('State'), 'IL');
    await user.type(screen.getByLabelText('ZIP code'), '60615');
  }
  await user.click(screen.getByLabelText('I understand each shirt is printed to order.'));
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  __resetCartForTests();
  __resetStoreConfigForTests();
  __resetOrderHistoryForTests();
  for (const fn of [mockedApi.config, mockedApi.checkout, mockedApi.order, mockedApi.lookup]) fn.mockReset();
  mockedApi.config.mockResolvedValue(config());
  addToCart({ ...EDGAR, size: 'XL' }, 2);
});

afterEach(() => {
  cleanup();
});

describe('checkout rules', () => {
  it('requires name, email, a US address and the printed-to-order acknowledgement in demo and request modes', () => {
    for (const mode of ['demo', 'request'] as const) {
      expect(Object.keys(validateCheckout(EMPTY_FIELDS, mode))).toEqual([
        'name',
        'email',
        'shipName',
        'line1',
        'city',
        'state',
        'postalCode',
        'acknowledged',
      ]);
      expect(validateCheckout(FILLED, mode)).toEqual({});
    }
  });

  it('asks only for contact details in stripe mode (Stripe collects the address)', () => {
    expect(Object.keys(validateCheckout(EMPTY_FIELDS, 'stripe'))).toEqual(['name', 'email', 'acknowledged']);
  });

  it('mirrors the API limits and formats', () => {
    const check = (patch: Partial<CheckoutFields>, field: keyof CheckoutFields) => validateField(field, { ...FILLED, ...patch }, 'demo');
    expect(check({ name: 'x'.repeat(80) }, 'name')).toBeUndefined();
    expect(check({ name: 'x'.repeat(81) }, 'name')).toMatch(/80 characters/);
    expect(check({ name: '   ' }, 'name')).toBe('Enter your full name.');
    expect(check({ email: 'not-an-email' }, 'email')).toMatch(/like name@example.com/);
    expect(check({ email: 'a@b.co' }, 'email')).toBeUndefined();
    expect(check({ phone: '' }, 'phone')).toBeUndefined();
    expect(check({ phone: '312 555 0100 ext 4' }, 'phone')).toBeUndefined();
    expect(check({ phone: '1'.repeat(31) }, 'phone')).toMatch(/30 characters/);
    expect(check({ line1: 'x'.repeat(101) }, 'line1')).toMatch(/100 characters/);
    expect(check({ line2: 'x'.repeat(101) }, 'line2')).toMatch(/100 characters/);
    expect(check({ city: 'x'.repeat(61) }, 'city')).toMatch(/60 characters/);
    expect(check({ notes: 'x'.repeat(501) }, 'notes')).toMatch(/500 characters/);
    expect(check({ state: 'XX' }, 'state')).toBe('Choose a state.');
    expect(check({ state: 'PR' }, 'state')).toBeUndefined();
    expect(check({ state: 'AE' }, 'state')).toBeUndefined();
    for (const zip of ['60615', '60615-1234', '606151234', ' 60615 ']) expect(check({ postalCode: zip }, 'postalCode')).toBeUndefined();
    for (const zip of ['6061', '606155', 'ABCDE', '60615-12']) expect(check({ postalCode: zip }, 'postalCode')).toMatch(/5-digit ZIP/);
    expect(cleanZip('606151234')).toBe('60615-1234');
    expect(check({ acknowledged: false }, 'acknowledged')).toMatch(/printed to order/);
  });

  it('sends designs and contact details only, never prices, with the site address for Stripe to return to', () => {
    const lines: CartLine[] = [{ ...EDGAR, size: 'XL', qty: 2, id: 'line-1', addedAt: '2026-12-01T00:00:00Z' }];
    const demo = buildCheckoutRequest(lines, { ...FILLED, name: ' Test Shopper ', phone: '  ', line2: 'Apt 2', notes: ' Gift ' }, 'demo');
    expect(demo).toEqual({
      items: [{ ...EDGAR, size: 'XL', qty: 2 }],
      customer: { name: 'Test Shopper', email: 'shopper@example.com' },
      shipping: { name: 'Test Shopper', line1: '123 Main Street', line2: 'Apt 2', city: 'Chicago', state: 'IL', postalCode: '60615', country: 'US' },
      notes: 'Gift',
      returnOrigin: `${window.location.origin}/`,
    });
    const stripe = buildCheckoutRequest(lines, { ...FILLED, phone: '312 555 0100' }, 'stripe');
    expect(stripe.shipping).toBeUndefined();
    expect(stripe.customer.phone).toBe('312 555 0100');
    expect(siteRoot('https://ghettomediagroup.github.io')).toBe('https://ghettomediagroup.github.io/');
  });
});

describe('checkout modes', () => {
  it.each([
    ['demo', config('demo'), 'Preview store: no card is charged.', 'Orders placed here are demo orders.', 'Place demo order'],
    ['request', config('request'), 'We will email you a secure payment link to confirm your order.', 'Nothing is charged today.', 'Request my order'],
    ['stripe', config('stripe'), 'Secure card payment by Stripe.', 'enter your shipping address and card', 'Continue to secure payment'],
    ['stripe without a key', config('stripe', { stripeReady: false }), 'We will email you a secure payment link', 'Nothing is charged today.', 'Request my order'],
  ])('%s: banner and button', async (_name, storeConfig, title, body, button) => {
    mockedApi.config.mockResolvedValue(storeConfig);
    renderCart();
    const banner = await screen.findByTestId('checkout-mode');
    expect(banner).toHaveTextContent(title);
    expect(banner).toHaveTextContent(body);
    expect(screen.getByTestId('checkout-submit')).toHaveTextContent(button);
    const stripe = storeConfig.mode === 'stripe' && storeConfig.stripeReady;
    if (stripe) expect(screen.queryByLabelText('Street address')).not.toBeInTheDocument();
    else expect(screen.getByLabelText('Street address')).toBeInTheDocument();
  });
});

describe('checkout form', () => {
  it('lists the problems, moves focus to them and links each error to its field', async () => {
    const user = userEvent.setup();
    renderCart();
    await user.click(await screen.findByTestId('checkout-submit'));
    const summary = screen.getByTestId('checkout-error-summary');
    expect(summary).toHaveFocus();
    expect(within(summary).getByRole('heading', { name: 'Please check 8 details' })).toBeInTheDocument();
    const name = screen.getByLabelText('Full name');
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription('Enter your full name.');
    expect(screen.getByLabelText(/^Email/)).toHaveAccessibleDescription(/For your order confirmation and updates\. Enter your email address/);
    expect(screen.getByLabelText(/^Phone/)).not.toHaveAttribute('aria-invalid');
    expect(mockedApi.checkout).not.toHaveBeenCalled();

    await user.click(within(summary).getByRole('link', { name: 'Enter the city.' }));
    expect(screen.getByLabelText('City')).toHaveFocus();

    // Errors clear as fields are fixed (the full name also fills the package name).
    await user.type(screen.getByLabelText('Full name'), 'Test Shopper');
    expect(screen.getByLabelText('Full name')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByLabelText('Name on the package')).not.toHaveAttribute('aria-invalid');
    expect(within(summary).getByRole('heading')).toHaveTextContent('Please check 6 details');
  });

  it('fills the package name from the full name until it is changed', async () => {
    const user = userEvent.setup();
    renderCart();
    await user.type(await screen.findByLabelText('Full name'), 'Test Shopper');
    expect(screen.getByLabelText('Name on the package')).toHaveValue('Test Shopper');
    await user.clear(screen.getByLabelText('Name on the package'));
    await user.type(screen.getByLabelText('Name on the package'), 'Gift Recipient');
    await user.type(screen.getByLabelText('Full name'), ' Jr');
    expect(screen.getByLabelText('Name on the package')).toHaveValue('Gift Recipient');
  });

  it('places a demo order, clears the cart, remembers the order and opens the confirmation', async () => {
    const user = userEvent.setup();
    mockedApi.checkout.mockResolvedValue({ orderId: 'JV-7K2M9Q', token: 'a'.repeat(32), status: 'paid', mode: 'demo', redirect: null });
    const router = renderCart();
    await screen.findByTestId('checkout-form');
    await fillForm(user);
    await user.click(screen.getByTestId('checkout-submit'));

    await waitFor(() => expect(router.state.location.pathname).toBe('/ordered'));
    expect(router.state.location.search).toBe(`?ref=JV-7K2M9Q&t=${'a'.repeat(32)}`);
    expect(mockedApi.checkout).toHaveBeenCalledTimes(1);
    expect(mockedApi.checkout.mock.calls[0]![0]).toMatchObject({
      items: [{ ...EDGAR, size: 'XL', qty: 2 }],
      customer: { name: 'Test Shopper', email: 'shopper@example.com' },
      shipping: { state: 'IL', postalCode: '60615', country: 'US' },
    });
    expect(getCart()).toEqual([]);
    expect(getRememberedOrders()).toEqual([
      expect.objectContaining({ id: 'JV-7K2M9Q', token: 'a'.repeat(32), totalCents: 7495, itemCount: 2 }),
    ]);
    expect(window.localStorage.getItem(ORDERS_KEY)).toContain('JV-7K2M9Q');
    expect(window.sessionStorage.getItem('jvnf.v1.checkoutDraft')).toBeNull();
  });

  it('sends once even when pressed again while sending, and shows the server’s message', async () => {
    const user = userEvent.setup();
    let reject!: (error: unknown) => void;
    mockedApi.checkout.mockReturnValue(new Promise((_, r) => (reject = r)));
    renderCart();
    await screen.findByTestId('checkout-form');
    await fillForm(user);
    const submit = screen.getByTestId('checkout-submit');
    await user.click(submit);
    expect(submit).toHaveTextContent('Placing your demo order…');
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    await user.click(submit);
    await user.click(submit);
    expect(mockedApi.checkout).toHaveBeenCalledTimes(1);

    reject(new ApiError('Ordering is paused right now.', 409));
    const error = await screen.findByTestId('checkout-server-error');
    expect(error).toHaveAttribute('role', 'alert');
    expect(error).toHaveTextContent('We could not place your order.');
    expect(error).toHaveTextContent('Ordering is paused right now.');
    await waitFor(() => expect(error).toHaveFocus());
    expect(submit).toHaveTextContent('Place demo order');
    expect(getCart()).toHaveLength(1);
  });

  it('never follows a payment link that is not a web address, and keeps the cart', async () => {
    const user = userEvent.setup();
    mockedApi.config.mockResolvedValue(config('stripe'));
    mockedApi.checkout.mockResolvedValue({
      orderId: 'JV-7K2M9Q',
      token: 'b'.repeat(32),
      status: 'pending_payment',
      mode: 'stripe',
      redirect: 'javascript:alert(1)',
    });
    renderCart();
    await screen.findByTestId('checkout-form');
    await fillForm(user, false);
    await user.click(screen.getByTestId('checkout-submit'));
    expect(await screen.findByTestId('checkout-server-error')).toHaveTextContent('We could not start the payment.');
    expect(mockedApi.checkout.mock.calls[0]![0].shipping).toBeUndefined();
    expect(getCart()).toHaveLength(1);
    expect(getPendingCheckout()).toBeNull();
  });

  it('keeps what was typed for this tab, without the acknowledgement', async () => {
    const user = userEvent.setup();
    renderCart();
    await user.type(await screen.findByLabelText('Full name'), 'Test Shopper');
    await user.click(screen.getByLabelText('I understand each shirt is printed to order.'));
    cleanup();
    renderCart();
    expect(await screen.findByLabelText('Full name')).toHaveValue('Test Shopper');
    expect(screen.getByLabelText('I understand each shirt is printed to order.')).not.toBeChecked();
  });
});
