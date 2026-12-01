/**
 * The shopper side of the store in a real browser: Add to cart in the customizer, the header count,
 * the cart (size, quantity, remove and undo, totals, free shipping), checkout in demo, request and
 * stripe modes, the confirmation page, order tracking, an unreachable API and phone layouts.
 *
 * Every /api/* call is answered by page.route() with fixtures, so the suite does not need the Worker.
 * Set SHOP_SHOTS_DIR to also save screenshots of each page for a visual review.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { expect, test, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const quotes = read('../../src/data/catalog/quotes.json') as Array<{ id: string; text: string; sourceUrl: string }>;
const quoteText = (id: string) => quotes.find((q) => q.id === id)!.text;

const EDGAR = { personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', garmentId: 'royal-purple' };
const BALDWIN = { personId: 'james-baldwin', quoteId: 'james-baldwin-see-what-you-do', garmentId: 'sand' };
const ORDER_ID = 'JV-7K2M9Q';
const TOKEN = '0123456789abcdef0123456789abcdef';

type Mode = 'demo' | 'request' | 'stripe';

const PRICING = {
  basePriceCents: 3400,
  sizeUpchargeCents: { S: 0, M: 0, L: 0, XL: 0, '2XL': 300, '3XL': 500 },
  shippingFlatCents: 695,
  freeShippingThresholdCents: 10000,
  taxBps: 0,
  productionTimeText: 'Printed to order in 5 to 7 business days, then shipped.',
  currency: 'usd',
};

function storeConfig(mode: Mode, extra: Record<string, unknown> = {}) {
  return { mode, acceptingOrders: true, pricing: PRICING, stripeReady: mode === 'stripe', shipsTo: ['US'], ...extra };
}

function edgarItem(size = 'XL', qty = 1) {
  return {
    ...EDGAR,
    size,
    qty,
    unitPriceCents: size === '2XL' ? 3700 : 3400,
    personName: 'Edgar Amos Love',
    collection: 'divine-nine',
    organizationName: 'Omega Psi Phi',
    greekLetters: 'ΩΨΦ',
    foundingYear: 1911,
    quoteText: quoteText(EDGAR.quoteId),
    quoteType: 'personal',
    attributionLine: 'Edgar Amos Love',
    sourceUrl: 'https://example.org/source',
    garmentName: 'Royal Purple',
    garmentHex: '#3A1846',
    inkName: 'Old Gold',
    inkHex: '#D6A84C',
    sleeves: { wearerRight: '1911', wearerLeft: 'ΩΨΦ' },
    collarLines: ['JUST VINTAGE', 'NOT FORGOTTEN', size],
  };
}

function order(status: string, extra: Record<string, unknown> = {}) {
  const created = '2026-12-01T15:04:00.000Z';
  const timeline: Array<{ status: string; at: string }> = [];
  const add = (s: string, at: string) => timeline.push({ status: s, at });
  if (['paid', 'in_production', 'shipped', 'delivered'].includes(status)) add('paid', created);
  if (['in_production', 'shipped', 'delivered'].includes(status)) add('in_production', '2026-12-02T10:00:00.000Z');
  if (['shipped', 'delivered'].includes(status)) add('shipped', '2026-12-04T12:00:00.000Z');
  if (status === 'delivered') add('delivered', '2026-12-07T12:00:00.000Z');
  if (status === 'cancelled') add('cancelled', '2026-12-01T16:04:00.000Z');
  return {
    id: ORDER_ID,
    status,
    mode: 'demo',
    isDemo: true,
    createdAt: created,
    paidAt: status === 'requested' || status === 'pending_payment' ? undefined : created,
    customerName: 'Test Shopper',
    shipToSummary: 'Chicago, IL',
    items: [edgarItem('XL', 2)],
    subtotalCents: 6800,
    shippingCents: 695,
    taxCents: 0,
    discountCents: 0,
    totalCents: 7495,
    productionTimeText: PRICING.productionTimeText,
    timeline: [{ status: 'created', at: created }, ...timeline],
    ...extra,
  };
}

interface Mock {
  config: Record<string, unknown> | 'down';
  order: Record<string, unknown> | 'down' | null;
  checkout: Record<string, unknown> | { status: number; error: string };
  lookup: { order: Record<string, unknown>; token: string } | null;
  checkouts: Array<Record<string, any>>;
  /** Milliseconds before /api/checkout answers. */
  checkoutDelay: number;
}

/** Answers every /api/* request from `mock`, which a test can change as it goes. */
async function mockApi(page: Page, initial: Partial<Mock> = {}): Promise<Mock> {
  const mock: Mock = {
    config: storeConfig('demo'),
    order: order('paid'),
    checkout: { orderId: ORDER_ID, token: TOKEN, status: 'paid', mode: 'demo', redirect: null },
    lookup: null,
    checkouts: [],
    checkoutDelay: 0,
    ...initial,
  };
  const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: 'application/json', headers: { 'cache-control': 'no-store' }, body: JSON.stringify(body) });

  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    if (pathname === '/api/config') {
      if (mock.config === 'down') return route.abort('connectionrefused');
      return json(route, 200, mock.config);
    }
    if (pathname === '/api/checkout' && request.method() === 'POST') {
      mock.checkouts.push(request.postDataJSON());
      if (mock.checkoutDelay) await new Promise((resolve) => setTimeout(resolve, mock.checkoutDelay));
      const answer = mock.checkout as { status?: number; error?: string };
      if (typeof answer.status === 'number' && answer.error) return json(route, answer.status, { error: answer.error });
      return json(route, 200, mock.checkout);
    }
    if (pathname === '/api/orders/lookup' && request.method() === 'POST') {
      if (!mock.lookup) return json(route, 404, { error: 'We could not find that order.' });
      return json(route, 200, mock.lookup);
    }
    const match = pathname.match(/^\/api\/orders\/([^/]+)$/);
    if (match) {
      if (mock.order === 'down') return route.abort('connectionrefused');
      if (!mock.order || decodeURIComponent(match[1]!) !== ORDER_ID || searchParams.get('t') !== TOKEN) {
        return json(route, 404, { error: 'We could not find that order.' });
      }
      return json(route, 200, mock.order);
    }
    return json(route, 404, { error: 'Not found.' });
  });
  return mock;
}

/** Puts designs in the cart (oldest first) before the page under test loads. */
async function seedCart(page: Page, lines: Array<Record<string, unknown>>) {
  await page.goto('/about');
  await page.evaluate((cart) => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.localStorage.setItem(
      'jvnf.v1.cart',
      JSON.stringify(cart.map((line, i) => ({ id: `line-${i + 1}`, addedAt: new Date(Date.UTC(2026, 11, 1, 12, i)).toISOString(), qty: 1, ...line }))),
    );
  }, lines);
}

async function fresh(page: Page) {
  await page.goto('/about');
  await page.evaluate(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
}

const headerCart = (page: Page) => page.getByTestId('header-cart');
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 1088;

async function fillAddressForm(page: Page) {
  await page.getByLabel('Full name').fill('Test Shopper');
  await page.getByLabel('Email').fill('shopper@example.com');
  await page.getByLabel('Street address').fill('123 Main Street');
  await page.getByLabel('City').fill('Chicago');
  await page.getByLabel('State').selectOption('IL');
  await page.getByLabel('ZIP code').fill('60615');
  await page.getByLabel('I understand each shirt is printed to order.').check();
}

async function horizontalOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

const shotsDir = process.env.SHOP_SHOTS_DIR;
async function shot(page: Page, name: string, fullPage = true) {
  if (!shotsDir) return;
  mkdirSync(shotsDir, { recursive: true });
  const project = test.info().project.name;
  await page.screenshot({ path: `${shotsDir}/${project}-${name}.png`, fullPage });
}

test.describe('add to cart', () => {
  test('adds a finished design from the customizer, with prices and a live header count', async ({ page }) => {
    await mockApi(page);
    await fresh(page);
    await page.goto(`/design?person=${EDGAR.personId}&quote=${EDGAR.quoteId}`);
    await expect(page.getByTestId('step-customize')).toBeVisible();

    // Not ready until a size is chosen; pressing it says what is missing.
    const add = page.getByTestId('add-to-cart');
    await expect(add).toHaveAttribute('aria-disabled', 'true');
    // aria-disabled (not disabled), so pressing it still explains what is missing.
    await add.click({ force: true });
    await expect(page.getByTestId('save-status')).toContainText('Choose a size');
    await expect(headerCart(page)).toHaveAttribute('aria-label', 'Cart, 0 items');

    // Prices: from $34, upcharges on the larger sizes, and the price for the chosen size.
    await expect(page.getByTestId('unit-price')).toContainText('$34');
    await expect(page.getByTestId('size-upcharge-2XL')).toContainText('+$3');
    await expect(page.getByTestId('size-upcharge-3XL')).toContainText('+$5');
    await expect(page.getByTestId('size-option-L').locator('.cz-size__extra')).toHaveCount(0);
    await page.getByTestId('size-option-2XL').click();
    await expect(page.getByTestId('unit-price')).toContainText('$37 per shirt in 2XL');

    await expect(add).not.toHaveAttribute('aria-disabled', 'true');
    await expect(add).toBeInViewport();
    await shot(page, 'customizer-ready', false);
    await add.click();
    await expect(page.getByTestId('cart-status')).toHaveText('Added to cart');
    await expect(page.getByTestId('view-cart')).toHaveText('View cart (1)');
    await expect(headerCart(page)).toHaveAttribute('aria-label', 'Cart, 1 item');
    await shot(page, 'customizer-added', false);

    // The same design and size again raises the quantity.
    await add.click();
    await expect(headerCart(page)).toHaveAttribute('aria-label', 'Cart, 2 items');
    await expect(page.getByTestId('save-design')).toBeVisible();

    await page.getByTestId('view-cart').click();
    await expect(page).toHaveURL(/\/cart$/);
    const line = page.getByTestId('cart-line');
    await expect(line).toHaveCount(1);
    await expect(line).toContainText('Edgar Amos Love');
    await expect(line.getByTestId('cart-qty')).toHaveValue('2');
    await expect(line.getByTestId('cart-size')).toHaveValue('2XL');
    await expect(page.getByTestId('cart-subtotal')).toHaveText('$74');
  });

  test('the cart link is in the mobile menu too', async ({ page }) => {
    test.skip(!isPhone(page), 'The menu button only shows below the desktop breakpoint.');
    await mockApi(page);
    await seedCart(page, [{ ...EDGAR, size: 'L', qty: 3 }]);
    await page.goto('/');
    await expect(headerCart(page)).toHaveAttribute('aria-label', 'Cart, 3 items');
    await page.getByRole('button', { name: 'Menu' }).click();
    const menuCart = page.getByTestId('menu-cart');
    await expect(menuCart).toBeVisible();
    await expect(menuCart).toHaveAttribute('aria-label', 'Cart, 3 items');
    await menuCart.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your cart');
  });

  test('saved designs can go straight to the cart', async ({ page }) => {
    await mockApi(page);
    await fresh(page);
    await page.evaluate((edgar) => {
      const now = new Date().toISOString();
      window.localStorage.setItem(
        'jvnf.v1.savedDesigns',
        JSON.stringify([{ id: 'saved-e2e', schemaVersion: 1, ...edgar, size: 'M', createdAt: now, updatedAt: now }]),
      );
    }, EDGAR);
    await page.goto('/saved');
    await page.getByTestId('saved-add-saved-e2e').click();
    await expect(page.getByTestId('saved-status')).toContainText('Added the Edgar Amos Love design to your cart.');
    await expect(headerCart(page)).toHaveAttribute('aria-label', 'Cart, 1 item');
    await page.getByRole('link', { name: 'View cart' }).click();
    await expect(page.getByTestId('cart-line')).toContainText('Edgar Amos Love');
  });

  test('the product page shows the starting price', async ({ page }) => {
    await mockApi(page);
    await page.goto('/people/edgar-amos-love');
    await expect(page.getByTestId('person-price')).toContainText('From $34');
    await expect(page.getByTestId('person-price')).toContainText('Printed to order');
  });
});

test.describe('cart', () => {
  test('changes size and quantity, removes with undo, and keeps the totals right', async ({ page }) => {
    await mockApi(page);
    await seedCart(page, [{ ...EDGAR, size: 'L' }]);
    await page.goto('/cart');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your cart');
    await expect(page.getByTestId('cart-subtotal')).toHaveText('$34');
    await expect(page.getByTestId('cart-shipping')).toHaveText('$6.95');
    await expect(page.getByTestId('cart-total')).toHaveText('$40.95');
    await expect(page.getByTestId('cart-tax')).toHaveCount(0);
    await expect(page.getByTestId('free-shipping-note')).toContainText('Add $66 more for free shipping.');
    await shot(page, 'cart');

    const line = page.getByTestId('cart-line');
    await line.getByTestId('cart-qty-up').click();
    await line.getByTestId('cart-qty-up').click();
    await expect(line.getByTestId('cart-qty')).toHaveValue('3');
    await expect(page.getByTestId('cart-page-status')).toHaveText('Quantity 3.');
    await expect(page.getByTestId('cart-subtotal')).toHaveText('$102');
    await expect(page.getByTestId('cart-shipping')).toHaveText('Free');
    await expect(page.getByTestId('cart-total')).toHaveText('$102');
    await expect(page.getByTestId('free-shipping-note')).toContainText('Free shipping on this order.');
    await expect(headerCart(page)).toHaveAttribute('aria-label', 'Cart, 3 items');

    // Typing a quantity works too, and stays within 1 to 20.
    await line.getByTestId('cart-qty').fill('25');
    await line.getByTestId('cart-qty').press('Enter');
    await expect(line.getByTestId('cart-qty')).toHaveValue('20');
    await line.getByTestId('cart-qty').fill('2');
    await line.getByTestId('cart-qty').blur();
    await expect(line.getByTestId('cart-qty')).toHaveValue('2');

    // A larger size costs more.
    await line.getByTestId('cart-size').selectOption('2XL');
    await expect(page.getByTestId('cart-page-status')).toContainText('Size changed to 2XL');
    await expect(line.getByTestId('cart-line-total')).toHaveText('$74');
    await expect(page.getByTestId('cart-subtotal')).toHaveText('$74');
    await expect(page.getByTestId('cart-total')).toHaveText('$80.95');

    // Remove, then undo.
    await line.getByTestId('cart-remove').click();
    await expect(page.getByTestId('cart-empty')).toBeVisible();
    await expect(page.getByTestId('cart-page-status')).toContainText('Removed the Edgar Amos Love shirt');
    await expect(page.getByTestId('cart-undo')).toBeFocused();
    await expect(headerCart(page)).toHaveAttribute('aria-label', 'Cart, 0 items');
    await page.getByTestId('cart-undo').click();
    await expect(page.getByTestId('cart-line')).toHaveCount(1);
    await expect(page.getByTestId('cart-line').getByTestId('cart-qty')).toHaveValue('2');
    await expect(page.getByTestId('cart-line').getByRole('link', { name: 'Edgar Amos Love', exact: true })).toBeFocused();
  });

  test('merges two lines when a size change makes them the same design', async ({ page }) => {
    await mockApi(page);
    await seedCart(page, [
      { ...EDGAR, size: 'L', qty: 1 },
      { ...BALDWIN, size: 'M', qty: 1 },
      { ...EDGAR, size: 'XL', qty: 2 },
    ]);
    await page.goto('/cart');
    await expect(page.getByTestId('cart-line')).toHaveCount(3);
    await page.getByTestId('cart-line').first().getByTestId('cart-size').selectOption('XL');
    await expect(page.getByTestId('cart-line')).toHaveCount(2);
    await expect(page.getByTestId('cart-page-status')).toContainText('combined');
    await expect(page.locator('[data-line-id="line-3"]').getByTestId('cart-qty')).toHaveValue('3');
    await expect(page.locator('[data-line-id="line-3"]').getByTestId('cart-qty')).toBeFocused();
  });

  test('Edit design opens the customizer and updates that cart line', async ({ page }) => {
    await mockApi(page);
    await seedCart(page, [{ ...EDGAR, size: 'L', qty: 2 }]);
    await page.goto('/cart');
    await page.getByTestId('cart-edit').click();
    await expect(page.getByTestId('customizer')).toBeVisible();
    await expect(page.getByTestId('size-option-L').getByRole('radio')).toBeChecked();
    const add = page.getByTestId('add-to-cart');
    await expect(add).toHaveText('Update cart');
    await page.getByTestId('size-option-3XL').click();
    await add.click();
    await expect(page.getByTestId('cart-status')).toHaveText('Cart updated');
    await page.getByTestId('view-cart').click();
    await expect(page.getByTestId('cart-line')).toHaveCount(1);
    await expect(page.getByTestId('cart-size')).toHaveValue('3XL');
    await expect(page.getByTestId('cart-qty')).toHaveValue('2');
    await expect(page.getByTestId('cart-subtotal')).toHaveText('$78');
  });

  test('shows an empty cart with a way to start designing', async ({ page }) => {
    await mockApi(page);
    await fresh(page);
    await page.goto('/cart');
    await expect(page.getByTestId('cart-empty')).toBeVisible();
    await expect(page.getByTestId('checkout-form')).toHaveCount(0);
    await page.getByTestId('cart-empty').getByRole('link', { name: 'Design your shirt' }).click();
    await expect(page.getByTestId('customizer')).toBeVisible();
  });
});

test.describe('checkout', () => {
  test('demo mode: points out problems, places a demo order, confirms it and empties the cart', async ({ page }) => {
    const mock = await mockApi(page);
    await seedCart(page, [{ ...EDGAR, size: 'XL', qty: 2 }]);
    await page.goto('/cart');
    await expect(page.getByTestId('checkout-mode')).toContainText('Preview store: no card is charged. Orders placed here are demo orders.');
    const submit = page.getByTestId('checkout-submit');
    await expect(submit).toHaveText('Place demo order');

    // Submitting empty moves focus to a list of what to fix, each linked to its field.
    await submit.click();
    const summary = page.getByTestId('checkout-error-summary');
    await expect(summary).toBeFocused();
    await expect(summary).toContainText('Enter your full name.');
    await expect(summary).toContainText('Enter the ZIP code.');
    await expect(summary).toContainText('Please confirm you understand each shirt is printed to order.');
    const name = page.getByLabel('Full name');
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveAttribute('aria-describedby', /co-name-error/);
    await shot(page, 'checkout-errors');
    await summary.getByRole('link', { name: 'Enter your full name.' }).click();
    await expect(name).toBeFocused();
    expect(mock.checkouts).toHaveLength(0);

    await fillAddressForm(page);
    await page.getByLabel('ZIP code').fill('6061');
    await submit.click();
    await expect(summary).toContainText('Enter a 5-digit ZIP code');
    await page.getByLabel('ZIP code').fill('60615');
    await expect(summary).toHaveCount(0);
    await submit.click();

    await expect(page).toHaveURL(new RegExp(`/ordered\\?ref=${ORDER_ID}&t=${TOKEN}$`));
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toContainText('Thank you');
    await expect(heading).toBeFocused();
    await expect(page.getByTestId('order-number')).toHaveText(ORDER_ID);
    await expect(page.getByTestId('demo-badge')).toBeVisible();
    await expect(page.getByTestId('order-confirmation')).toContainText(PRICING.productionTimeText);
    await expect(page.getByTestId('order-total')).toHaveText('$74.95');
    await expect(page.getByTestId('order-confirmation')).toContainText('Chicago, IL');
    await expect(headerCart(page)).toHaveAttribute('aria-label', 'Cart, 0 items');
    await shot(page, 'confirmation');

    // What was sent: the designs and address, never prices, and where to come back to.
    expect(mock.checkouts).toHaveLength(1);
    const sent = mock.checkouts[0]!;
    expect(sent.items).toEqual([{ ...EDGAR, size: 'XL', qty: 2 }]);
    expect(sent.customer).toEqual({ name: 'Test Shopper', email: 'shopper@example.com' });
    expect(sent.shipping).toEqual({
      name: 'Test Shopper',
      line1: '123 Main Street',
      city: 'Chicago',
      state: 'IL',
      postalCode: '60615',
      country: 'US',
    });
    expect(sent.returnOrigin).toBe(new URL(page.url()).origin + '/');
    expect(JSON.stringify(sent)).not.toMatch(/Cents/);

    // The order is remembered in this browser.
    await page.getByTestId('order-page-link').click();
    await expect(page.getByTestId('order-timeline')).toBeVisible();
    await page.goto('/orders');
    await expect(page.getByTestId(`device-order-${ORDER_ID}`)).toContainText('2 shirts');
    await expect(page.getByTestId(`device-order-${ORDER_ID}`)).toContainText('$74.95');
  });

  test('does not send the order twice and shows server errors', async ({ page }) => {
    const mock = await mockApi(page, {
      checkout: { status: 409, error: 'The quote on the Edgar Amos Love design is no longer offered.' },
      checkoutDelay: 800,
    });
    await seedCart(page, [{ ...EDGAR, size: 'XL' }]);
    await page.goto('/cart');
    await fillAddressForm(page);
    const submit = page.getByTestId('checkout-submit');
    await submit.click();
    // While the first request is on its way, the button says so and further presses do nothing.
    await expect(submit).toHaveText('Placing your demo order…');
    await submit.click({ force: true });
    await page.keyboard.press('Enter');
    const error = page.getByTestId('checkout-server-error');
    await expect(error).toContainText('The quote on the Edgar Amos Love design is no longer offered.');
    await expect(error).toBeFocused();
    expect(mock.checkouts).toHaveLength(1);
    await expect(page.getByTestId('cart-line')).toHaveCount(1);
  });

  test('request mode: asks for the order and promises a payment link', async ({ page }) => {
    const mock = await mockApi(page, {
      config: storeConfig('request'),
      checkout: { orderId: ORDER_ID, token: TOKEN, status: 'requested', mode: 'request', redirect: null },
      order: order('requested', { mode: 'request', isDemo: false }),
    });
    await seedCart(page, [{ ...BALDWIN, size: 'M' }]);
    await page.goto('/cart');
    await expect(page.getByTestId('checkout-mode')).toContainText('We will email you a secure payment link to confirm your order.');
    await expect(page.getByTestId('checkout-submit')).toHaveText('Request my order');
    await shot(page, 'cart-request');
    await fillAddressForm(page);
    await page.getByLabel('Phone').fill('312 555 0100');
    await page.getByLabel('Order notes').fill('A gift, please leave it at the door.');
    await page.getByTestId('checkout-submit').click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Thank you');
    await expect(page.getByTestId('order-confirmation')).toContainText('We will email you a secure payment link');
    await expect(page.getByTestId('demo-badge')).toHaveCount(0);
    expect(mock.checkouts[0]!.customer.phone).toBe('312 555 0100');
    expect(mock.checkouts[0]!.notes).toBe('A gift, please leave it at the door.');
    await expect(headerCart(page)).toHaveAttribute('aria-label', 'Cart, 0 items');
  });

  test('stripe mode: sends the shopper to the payment page and keeps the cart until the order is paid', async ({ page, baseURL }) => {
    const payUrl = `${baseURL}/__fake-stripe/pay?session=cs_test_1`;
    const mock = await mockApi(page, {
      config: storeConfig('stripe'),
      checkout: { orderId: ORDER_ID, token: TOKEN, status: 'pending_payment', mode: 'stripe', redirect: payUrl },
      order: order('pending_payment', { mode: 'stripe', isDemo: false }),
    });
    await page.route('**/__fake-stripe/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Fake Stripe</title><h1>Fake Stripe Checkout</h1>' }),
    );
    await seedCart(page, [{ ...EDGAR, size: 'XL' }]);
    await page.goto('/cart');
    await expect(page.getByTestId('checkout-mode')).toContainText('Secure card payment by Stripe.');
    // Stripe collects the address, so this form only asks for contact details.
    await expect(page.getByLabel('Street address')).toHaveCount(0);
    await expect(page.getByTestId('checkout-submit')).toHaveText('Continue to secure payment');
    await shot(page, 'cart-stripe');
    await page.getByLabel('Full name').fill('Test Shopper');
    await page.getByLabel('Email').fill('shopper@example.com');
    await page.getByLabel('I understand each shirt is printed to order.').check();
    await page.getByTestId('checkout-submit').click();
    await expect(page).toHaveURL(payUrl);
    await expect(page.getByRole('heading', { name: 'Fake Stripe Checkout' })).toBeVisible();
    expect(mock.checkouts[0]!.shipping).toBeUndefined();

    // Back from Stripe before the payment confirms: the cart is still there.
    await page.goto(`/ordered?ref=${ORDER_ID}&t=${TOKEN}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Payment not confirmed yet');
    await expect(headerCart(page)).toHaveAttribute('aria-label', 'Cart, 1 item');
    await shot(page, 'ordered-pending');

    // Paid now: Try again shows the confirmation and empties the cart.
    mock.order = order('paid', { mode: 'stripe', isDemo: false });
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Thank you');
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await expect(page.getByTestId('demo-badge')).toHaveCount(0);
    await expect(headerCart(page)).toHaveAttribute('aria-label', 'Cart, 0 items');
  });

  test('a paused store keeps the cart but closes checkout', async ({ page }) => {
    await mockApi(page, { config: storeConfig('demo', { acceptingOrders: false }) });
    await seedCart(page, [{ ...EDGAR, size: 'XL' }]);
    await page.goto('/cart');
    await expect(page.getByTestId('checkout-mode')).toContainText('Ordering is paused right now.');
    await expect(page.getByTestId('checkout-form')).toHaveCount(0);
    await expect(page.getByTestId('cart-total')).toHaveText('$40.95');
  });
});

test.describe('when the store cannot be reached', () => {
  test('prices still show, checkout explains, and Try again recovers', async ({ page }) => {
    const mock = await mockApi(page, { config: 'down' });
    await seedCart(page, [{ ...EDGAR, size: '2XL' }]);
    await page.goto('/cart');
    await expect(page.getByTestId('checkout-mode')).toContainText('Ordering is not available on this copy of the site.');
    await expect(page.getByTestId('cart-subtotal')).toHaveText('$37');
    await expect(page.getByTestId('checkout-form')).toHaveCount(0);
    await shot(page, 'cart-offline');
    mock.config = storeConfig('demo');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('checkout-form')).toBeVisible();
    await expect(page.getByTestId('checkout-submit')).toHaveText('Place demo order');
  });

  test('the confirmation page says it could not load the order', async ({ page }) => {
    await mockApi(page, { order: 'down' });
    await page.goto(`/ordered?ref=${ORDER_ID}&t=${TOKEN}`);
    await expect(page.getByTestId('order-unreachable')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We could not load your order');
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
});

test.describe('orders', () => {
  test('track your order finds an order by number and email and shows its progress', async ({ page }) => {
    const shipped = order('shipped', {
      tracking: { carrier: 'USPS', number: '9400111899223856925', url: 'https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111899223856925' },
    });
    const mock = await mockApi(page, { order: shipped, lookup: null });
    await fresh(page);
    await page.goto('/orders');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Track your order');
    await expect(page.getByTestId('device-orders')).toContainText('Orders you place in this browser are listed here');

    await page.getByTestId('track-submit').click();
    await expect(page.getByLabel('Order number')).toBeFocused();
    await expect(page.getByTestId('track-form')).toContainText('Enter your order number.');

    // Unknown order or wrong email: one friendly message.
    await page.getByLabel('Order number').fill('jv-7k2m9q');
    await page.getByLabel('Email').fill('shopper@example.com');
    await page.getByTestId('track-submit').click();
    await expect(page.getByTestId('track-error')).toContainText('We could not find an order with that number and email.');
    await shot(page, 'track');

    mock.lookup = { order: shipped, token: TOKEN };
    await page.getByTestId('track-submit').click();
    await expect(page).toHaveURL(new RegExp(`/orders/${ORDER_ID}\\?t=${TOKEN}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Order ${ORDER_ID}`);
    await expect(page.getByTestId('order-status')).toHaveText('Shipped');
    const timeline = page.getByTestId('order-timeline');
    await expect(timeline.locator('li')).toHaveText([/Order placed/, /Paid/, /Printing/, /Shipped/, /Delivered/]);
    await expect(timeline.locator('li[aria-current="step"]')).toContainText('Shipped');
    await expect(page.getByTestId('order-tracking')).toContainText('USPS');
    await expect(page.getByRole('link', { name: /Track the package/ })).toHaveAttribute('href', /usps\.com/);
    await expect(page.getByTestId('order-item')).toContainText('Edgar Amos Love');
    await expect(page.getByTestId('order-item')).toContainText('Qty 2');
    await shot(page, 'order-page');
  });

  test('order page: requested, cancelled, missing key and not found', async ({ page }) => {
    const mock = await mockApi(page, { order: order('requested', { mode: 'request', isDemo: false }) });
    await page.goto(`/orders/${ORDER_ID}?t=${TOKEN}`);
    const current = page.getByTestId('order-timeline').locator('li[aria-current="step"]');
    await expect(current).toContainText('Waiting for payment');
    await expect(current).toContainText('secure payment link');

    mock.order = order('cancelled');
    await page.reload();
    await expect(page.getByTestId('order-timeline').locator('li').last()).toContainText('Cancelled');
    await expect(page.getByTestId('order-page')).toContainText('will not be printed or shipped');

    await page.goto(`/orders/${ORDER_ID}`);
    await expect(page.getByTestId('order-missing-token')).toBeVisible();
    await page.getByRole('link', { name: 'Look up this order' }).click();
    await expect(page.getByLabel('Order number')).toHaveValue(ORDER_ID);

    await page.goto(`/orders/${ORDER_ID}?t=ffffffffffffffffffffffffffffffff`);
    await expect(page.getByTestId('order-not-found')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We could not find that order');
  });
});

test.describe('shop help pages', () => {
  test('footer links reach each page, with prices from the store settings', async ({ page }) => {
    await mockApi(page);
    await page.goto('/');
    const footer = page.locator('.site-footer');
    for (const [name, heading] of [
      ['Track your order', 'Track your order'],
      ['Size guide', 'Size guide'],
      ['Shipping and returns', 'Shipping and returns'],
      ['Privacy', 'Privacy'],
      ['Terms', 'Terms of sale'],
    ] as const) {
      await footer.getByRole('link', { name, exact: true }).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    }
    await expect(page.getByTestId('terms-independence')).toContainText('not affiliated with or endorsed by any Divine Nine organization');
    await page.goto('/shipping-returns');
    await expect(page.getByTestId('shipping-rate')).toHaveText('Shipping is a flat $6.95 per order. Orders of $100 or more ship free.');
    await expect(page.getByTestId('production-time')).toHaveText(PRICING.productionTimeText);
    await expect(page.locator('main')).toContainText('within 30 days');
    await page.goto('/size-guide');
    await expect(page.getByTestId('size-guide-note')).toHaveText(
      'Sample measurements for a heavyweight garment-dyed tee. Final measurements are confirmed when the garment supplier is chosen.',
    );
    await expect(page.locator('.size-table tbody tr')).toHaveCount(6);
    await shot(page, 'size-guide');
    const text = await page.locator('main').innerText();
    expect(text).not.toContain('—');
  });

  test('the customizer links to the size guide', async ({ page }) => {
    await mockApi(page);
    await page.goto(`/design?person=${EDGAR.personId}&quote=${EDGAR.quoteId}`);
    await page.getByTestId('size-guide-link').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Size guide');
  });
});

test.describe('accessibility and phones', () => {
  test('cart, confirmation and order pages have no serious accessibility problems', async ({ page }) => {
    await mockApi(page, { order: order('shipped', { tracking: { carrier: 'UPS', number: '1Z999', url: 'https://www.ups.com/track?tracknum=1Z999' } }) });
    await seedCart(page, [
      { ...EDGAR, size: 'XL', qty: 2 },
      { ...BALDWIN, size: '3XL' },
    ]);
    for (const path of ['/cart', `/ordered?ref=${ORDER_ID}&t=${TOKEN}`, `/orders/${ORDER_ID}?t=${TOKEN}`, '/orders', '/size-guide', '/privacy']) {
      await page.goto(path);
      await expect(page.locator('#main h1')).toBeVisible();
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(serious.map((v) => `${path} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    }
  });

  for (const width of [320, 390]) {
    test(`works at ${width}px wide with 44px touch targets`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      await mockApi(page, { order: order('shipped', { tracking: { carrier: 'USPS', number: '9400111899223856925' } }) });
      await seedCart(page, [
        { ...EDGAR, size: 'XL', qty: 2 },
        { ...BALDWIN, size: '3XL' },
      ]);
      for (const path of ['/cart', `/ordered?ref=${ORDER_ID}&t=${TOKEN}`, `/orders/${ORDER_ID}?t=${TOKEN}`, '/orders', '/size-guide', '/terms']) {
        await page.goto(path);
        await expect(page.locator('#main h1')).toBeVisible();
        expect(await horizontalOverflow(page), path).toBeLessThanOrEqual(0);
      }
      await page.goto('/cart');
      const small = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>('#main button, #main a[href], #main select, #main input'))
          .filter((el) => el.getClientRects().length > 0 && !el.closest('.cart-line__thumb'))
          .filter((el) => !(el.tagName === 'A' && getComputedStyle(el).display === 'inline'))
          // The checkbox's label is its touch target (checked below).
          .filter((el) => !(el instanceof HTMLInputElement && el.type === 'checkbox'))
          .map((el) => ({ el, box: el.getBoundingClientRect() }))
          .filter(({ el, box }) => box.height < 44 || (box.width < 44 && el.tagName !== 'INPUT'))
          .map(({ el, box }) => `${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}" ${Math.round(box.width)}x${Math.round(box.height)}`),
      );
      expect(small).toEqual([]);
      const ack = (await page.locator('.co-ack__label').boundingBox())!;
      expect(ack.height).toBeGreaterThanOrEqual(44);
      if (width === 320) await shot(page, 'cart-320');

      // The customizer's three buttons fit in the action bar.
      await page.goto(`/design?person=${EDGAR.personId}&quote=${EDGAR.quoteId}&size=L`);
      const buttons = ['add-to-cart', 'save-design'];
      for (const id of buttons) {
        const box = (await page.getByTestId(id).boundingBox())!;
        expect(box.x + box.width, id).toBeLessThanOrEqual(width);
        expect(box.height, id).toBeGreaterThanOrEqual(44);
      }
      await expect(page.getByRole('button', { name: 'Back' })).toBeInViewport();
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
      await page.getByTestId('add-to-cart').click();
      await expect(page.getByTestId('cart-status')).toHaveText('Added to cart');
      await expect(page.getByTestId('view-cart')).toBeInViewport();
      if (width === 320) await shot(page, 'customizer-320', false);
    });
  }
});
