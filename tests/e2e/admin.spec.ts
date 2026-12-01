/**
 * Store admin end to end, against a stateful fake of the admin API (page.route on /api/**) that
 * follows docs/COMMERCE-API.md: sign-in (wrong password, rate limit), dashboard, orders tabs and
 * search, order actions (start printing, ship with tracking, cancel with the Stripe refund warning),
 * notes, CSV export, settings, session expiry, the print view, phone layout and the panel shown on
 * the static GitHub Pages copy.
 *
 * Optional: PAGES_ADMIN_URL points at a build made with VITE_API_BASE set to the store server
 * (like the GitHub Pages copy). ADMIN_SCREENSHOTS=<folder> saves review screenshots.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Request } from '@playwright/test';

// ---------------------------------------------------------------------------
// Fixtures (item snapshots match src/lib/productionSpec.ts for these designs)
// ---------------------------------------------------------------------------

type Status = 'pending_payment' | 'requested' | 'paid' | 'in_production' | 'shipped' | 'delivered' | 'cancelled';
type Json = Record<string, unknown>;

const PASSWORD = 'correct horse battery';
const STORE_ADMIN_URL = 'https://just-vintage.ghettomediagroup.workers.dev/admin';

const ITEM = {
  edgar: {
    personId: 'edgar-amos-love',
    quoteId: 'edgar-amos-love-shining-light',
    garmentId: 'royal-purple',
    size: 'XL',
    qty: 1,
    unitPriceCents: 3400,
    personName: 'Edgar Amos Love',
    collection: 'divine-nine',
    organizationName: 'Omega Psi Phi',
    greekLetters: 'ΩΨΦ',
    foundingYear: 1911,
    quoteText: 'I want Omega to be a shining light among all the fraternities among us.',
    quoteType: 'personal',
    attributionLine: 'Edgar Amos Love',
    sourceUrl: 'https://stoppf7dorgmedia.blob.core.windows.net/media/documents/56f5e04783ba02c9bf21965aa09334eb.pdf',
    garmentName: 'Royal Purple',
    garmentHex: '#3A1846',
    inkName: 'Old Gold',
    inkHex: '#D6A84C',
    sleeves: { wearerRight: '1911', wearerLeft: 'ΩΨΦ' },
    collarLines: ['JUST VINTAGE', 'NOT FORGOTTEN', 'XL'],
  },
  maryLou: {
    personId: 'mary-lou-allison-gardner-little',
    quoteId: 'sigma-gamma-rho-slogan',
    garmentId: 'royal-blue',
    size: 'M',
    qty: 1,
    unitPriceCents: 3400,
    personName: 'Mary Lou Allison Gardner Little',
    collection: 'divine-nine',
    organizationName: 'Sigma Gamma Rho',
    greekLetters: 'ΣΓΡ',
    foundingYear: 1922,
    quoteText: 'Greater Service, Greater Progress',
    quoteType: 'organization-slogan',
    quoteLabel: 'Sigma Gamma Rho slogan',
    attributionLine: 'Honoring founder Mary Lou Allison Gardner Little',
    sourceUrl: 'https://sgrho1922.org/',
    garmentName: 'Royal Blue',
    garmentHex: '#17318C',
    inkName: 'Gold',
    inkHex: '#E6B95E',
    portraitInkName: 'Pure White',
    portraitInkHex: '#F6F4EF',
    portrait: {
      light: '/portraits/mary-lou-allison-gardner-little-light.webp',
      dark: '/portraits/mary-lou-allison-gardner-little-dark.webp',
      mode: 'light-on-dark',
    },
    sleeves: { wearerRight: '1922', wearerLeft: 'ΣΓΡ' },
    collarLines: ['JUST VINTAGE', 'NOT FORGOTTEN', 'M'],
  },
  douglass: {
    personId: 'frederick-douglass',
    quoteId: 'frederick-douglass-power-concedes-nothing',
    garmentId: 'washed-black',
    size: 'L',
    qty: 2,
    unitPriceCents: 3400,
    personName: 'Frederick Douglass',
    collection: 'black-history',
    quoteText: 'Power concedes nothing without a demand.',
    quoteType: 'personal',
    attributionLine: 'Frederick Douglass',
    sourceUrl: 'https://frederickdouglasspapersproject.com/s/digitaledition/item/10509',
    garmentName: 'Washed Black',
    garmentHex: '#2A2A2C',
    inkName: 'Vintage Cream',
    inkHex: '#EFE3CA',
    portraitInkName: 'Vintage Cream',
    portraitInkHex: '#EFE3CA',
    portrait: {
      light: '/portraits/frederick-douglass-light.webp',
      dark: '/portraits/frederick-douglass-dark.webp',
      mode: 'light-on-dark',
    },
    collarLines: ['JUST VINTAGE', 'NOT FORGOTTEN', 'L'],
  },
  ida: {
    personId: 'ida-b-wells',
    quoteId: 'ida-b-wells-light-of-truth',
    garmentId: 'sand',
    size: '2XL',
    qty: 1,
    unitPriceCents: 3700,
    personName: 'Ida B. Wells',
    collection: 'black-history',
    quoteText: 'The way to right wrongs is to turn the light of truth upon them.',
    quoteType: 'personal',
    attributionLine: 'Ida B. Wells',
    sourceUrl: 'https://archive.org/details/idabwellsbarnett0000sche?q=%22Light+of+Truth+upon+Them%22',
    garmentName: 'Sand',
    garmentHex: '#D2BA9F',
    inkName: 'Brick Red',
    inkHex: '#8A2A22',
    portraitInkName: 'Near Black',
    portraitInkHex: '#252220',
    portrait: { light: '/portraits/ida-b-wells-light.webp', dark: '/portraits/ida-b-wells-dark.webp', mode: 'dark-on-light' },
    collarLines: ['JUST VINTAGE', 'NOT FORGOTTEN', '2XL'],
  },
} as const;

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const address = (name: string, line1: string) => ({ name, line1, city: 'Springfield', state: 'IL', postalCode: '62701', country: 'US' });

interface FakeOrder extends Json {
  id: string;
  status: Status;
  mode: 'demo' | 'request' | 'stripe';
  isDemo: boolean;
  createdAt: string;
  customerName: string;
  customerEmail: string;
  items: Json[];
  totalCents: number;
  events: Json[];
  tracking?: { carrier: string; number: string; url?: string };
}

function order(o: {
  id: string;
  status: Status;
  mode: FakeOrder['mode'];
  hoursAgo: number;
  name: string;
  email: string;
  items: Json[];
  paid?: boolean;
  phone?: string;
  notes?: string;
  tracking?: FakeOrder['tracking'];
}): FakeOrder {
  const subtotal = o.items.reduce((n, i) => n + (i.qty as number) * (i.unitPriceCents as number), 0);
  const shipping = subtotal >= 10000 ? 0 : 695;
  const created = ago(o.hoursAgo);
  return {
    id: o.id,
    status: o.status,
    mode: o.mode,
    isDemo: o.mode === 'demo',
    createdAt: created,
    updatedAt: created,
    ...(o.paid ? { paidAt: ago(o.hoursAgo - 0.1) } : {}),
    customerName: o.name,
    customerEmail: o.email,
    ...(o.phone ? { customerPhone: o.phone } : {}),
    shipping: address(o.name, `${100 + o.hoursAgo} Example Street`),
    ...(o.notes ? { notes: o.notes } : {}),
    ...(o.mode === 'stripe' ? { stripeSessionId: `cs_test_${o.id.slice(3).toLowerCase()}` } : {}),
    items: o.items,
    subtotalCents: subtotal,
    shippingCents: shipping,
    taxCents: 0,
    discountCents: 0,
    totalCents: subtotal + shipping,
    productionTimeText: 'Printed to order in 5 to 7 business days, then shipped.',
    timeline: [],
    ...(o.tracking ? { tracking: o.tracking } : {}),
    events: [{ at: created, type: 'created', message: 'Order placed.', actor: 'customer' }],
  };
}

function seedOrders(): FakeOrder[] {
  return [
    order({ id: 'JV-Q5H7JK', status: 'requested', mode: 'request', hoursAgo: 1, name: 'Casey Test', email: 'casey@example.com', items: [ITEM.douglass] }),
    order({ id: 'JV-A3C8EF', status: 'pending_payment', mode: 'stripe', hoursAgo: 1.5, name: 'Jo Placeholder', email: 'jo@example.com', items: [ITEM.ida] }),
    order({
      id: 'JV-P7K2QM',
      status: 'paid',
      mode: 'demo',
      hoursAgo: 2,
      paid: true,
      name: 'Pat Example',
      email: 'pat@example.com',
      phone: '555-0100',
      notes: 'Gift, please no receipt in the box.',
      items: [ITEM.maryLou, ITEM.edgar],
    }),
    order({ id: 'JV-M8V4NP', status: 'paid', mode: 'stripe', hoursAgo: 26, paid: true, name: 'Lee Example', email: 'lee@example.com', items: [ITEM.ida] }),
    order({ id: 'JV-R4T8WX', status: 'in_production', mode: 'stripe', hoursAgo: 30, paid: true, name: 'Sam Sample', email: 'sam@example.com', items: [ITEM.douglass] }),
    order({
      id: 'JV-S9N3BV',
      status: 'shipped',
      mode: 'stripe',
      hoursAgo: 72,
      paid: true,
      name: 'Robin Sample',
      email: 'robin@example.com',
      items: [ITEM.edgar],
      tracking: { carrier: 'USPS', number: '9400100000000000000000', url: 'https://tools.usps.com/go/TrackConfirmAction?tLabels=9400100000000000000000' },
    }),
    order({ id: 'JV-C6Z9YL', status: 'cancelled', mode: 'request', hoursAgo: 120, name: 'Alex Example', email: 'alex@example.com', items: [ITEM.ida] }),
    order({ id: 'JV-D2F6GH', status: 'delivered', mode: 'request', hoursAgo: 200, paid: true, name: 'Kim Test', email: 'kim@example.com', items: [ITEM.edgar] }),
  ];
}

const TRANSITIONS: Record<Status, Status[]> = {
  requested: ['paid', 'cancelled'],
  pending_payment: ['cancelled'],
  paid: ['in_production', 'cancelled'],
  in_production: ['shipped', 'paid', 'cancelled'],
  shipped: ['delivered', 'in_production'],
  delivered: ['shipped'],
  cancelled: [],
};

interface FakeApi {
  signedIn: boolean;
  orders: FakeOrder[];
  settings: Json;
  stripeConfigured: boolean;
  emailConfigured: boolean;
  requests: Array<{ method: string; path: string; search: string; body: unknown }>;
  /** Paths (method + path prefix) that answer 401 once, to simulate an expired session. */
  expireNext: string | null;
  failedLogins: number;
}

const DEFAULT_SETTINGS = {
  mode: 'demo',
  acceptingOrders: true,
  pricing: {
    basePriceCents: 3400,
    sizeUpchargeCents: { S: 0, M: 0, L: 0, XL: 0, '2XL': 300, '3XL': 500 },
    shippingFlatCents: 695,
    freeShippingThresholdCents: 10000,
    taxBps: 0,
    productionTimeText: 'Printed to order in 5 to 7 business days, then shipped.',
    currency: 'usd',
  },
};

function summary(o: FakeOrder) {
  return {
    id: o.id,
    status: o.status,
    isDemo: o.isDemo,
    createdAt: o.createdAt,
    customerName: o.customerName,
    customerEmail: o.customerEmail,
    itemCount: o.items.reduce((n, i) => n + (i.qty as number), 0),
    totalCents: o.totalCents,
    peopleSummary: Array.from(new Set(o.items.map((i) => i.personName as string))).join(', '),
  };
}

async function mockApi(page: Page, init: Partial<Pick<FakeApi, 'signedIn' | 'stripeConfigured' | 'emailConfigured'>> & { settings?: Json } = {}): Promise<FakeApi> {
  const api: FakeApi = {
    signedIn: init.signedIn ?? false,
    orders: seedOrders(),
    settings: structuredClone(init.settings ?? DEFAULT_SETTINGS),
    stripeConfigured: init.stripeConfigured ?? false,
    emailConfigured: init.emailConfigured ?? true,
    requests: [],
    expireNext: null,
    failedLogins: 0,
  };

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^.*?(\/api\/)/, '/api/');
    const method = req.method();
    let body: unknown = null;
    try {
      body = req.postDataJSON();
    } catch {
      body = req.postData();
    }
    api.requests.push({ method, path, search: url.search, body });
    const reply = (status: number, json: unknown) =>
      route.fulfill({ status, contentType: 'application/json', headers: { 'cache-control': 'no-store' }, body: JSON.stringify(json) });
    const find = (id: string) => api.orders.find((o) => o.id === decodeURIComponent(id));

    if (!path.startsWith('/api/admin/')) return reply(404, { error: 'Not found.' });
    if (path === '/api/admin/session') return reply(200, { signedIn: api.signedIn });
    if (path === '/api/admin/logout') {
      api.signedIn = false;
      return reply(200, { signedIn: false });
    }
    if (path === '/api/admin/login') {
      if (api.failedLogins >= 5) return reply(429, { error: 'Too many sign-in attempts. Please wait 15 minutes and try again.' });
      if ((body as Json | null)?.password === PASSWORD) {
        api.signedIn = true;
        api.failedLogins = 0;
        return reply(200, { signedIn: true });
      }
      api.failedLogins += 1;
      return reply(401, { error: 'That password is not right.' });
    }
    if (api.expireNext && `${method} ${path}`.startsWith(api.expireNext)) {
      api.expireNext = null;
      api.signedIn = false;
    }
    if (!api.signedIn) return reply(401, { error: 'Please sign in.' });

    if (path === '/api/admin/stats') {
      const now = Date.now();
      const within = (iso: string | undefined, days: number) => Boolean(iso) && now - Date.parse(iso!) <= days * 86_400_000;
      const today = new Date().toISOString().slice(0, 10);
      return reply(200, {
        ordersToday: api.orders.filter((o) => o.createdAt.slice(0, 10) === today).length,
        revenueLast7DaysCents: api.orders
          .filter((o) => o.paidAt && !o.isDemo && o.status !== 'cancelled' && within(o.paidAt as string, 7))
          .reduce((n, o) => n + o.totalCents, 0),
        toPrint: api.orders.filter((o) => o.status === 'paid').length,
        inProduction: api.orders.filter((o) => o.status === 'in_production').length,
        awaitingPayment: api.orders.filter((o) => o.status === 'pending_payment' || o.status === 'requested').length,
        shippedLast7Days: api.orders.filter((o) => o.status === 'shipped' && within(o.createdAt, 7)).length,
      });
    }
    if (path === '/api/admin/orders.csv') {
      const rows = api.orders.flatMap((o) => o.items.map((i) => [o.id, o.status, o.customerName, i.personName, i.size, i.qty].join(',')));
      return route.fulfill({ status: 200, contentType: 'text/csv; charset=utf-8', body: ['order_id,status,customer,person,size,qty', ...rows].join('\r\n') });
    }
    if (path === '/api/admin/orders') {
      const status = url.searchParams.get('status') ?? 'all';
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      const list = api.orders
        .filter((o) => (status === 'all' ? true : status === 'open' ? !['delivered', 'cancelled'].includes(o.status) : o.status === status))
        .filter(
          (o) =>
            !q ||
            [o.id, o.customerName, o.customerEmail, ...o.items.map((i) => i.personName as string)].some((v) => v.toLowerCase().includes(q)),
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(summary);
      return reply(200, { orders: list });
    }
    const note = path.match(/^\/api\/admin\/orders\/([^/]+)\/notes$/);
    if (note && method === 'POST') {
      const o = find(note[1]!);
      if (!o) return reply(404, { error: 'Order not found.' });
      const text = String((body as Json).text ?? '').trim();
      if (!text) return reply(400, { error: 'Please write a note first.' });
      o.events.push({ at: new Date().toISOString(), type: 'note', message: text, actor: 'admin' });
      return reply(200, o);
    }
    const one = path.match(/^\/api\/admin\/orders\/([^/]+)$/);
    if (one) {
      const o = find(one[1]!);
      if (!o) return reply(404, { error: 'Order not found.' });
      if (method === 'GET') return reply(200, o);
      if (method === 'PATCH') {
        const patch = body as { status?: Status; carrier?: string; trackingNumber?: string; trackingUrl?: string };
        if (patch.status && patch.status !== o.status && !TRANSITIONS[o.status].includes(patch.status)) {
          return reply(409, { error: `An order that is ${o.status} cannot be marked ${patch.status}.` });
        }
        const touched = patch.carrier !== undefined || patch.trackingNumber !== undefined;
        if ((patch.status === 'shipped' || touched) && (!patch.carrier || !patch.trackingNumber)) {
          return reply(400, { error: 'Add the carrier and tracking number before marking this order shipped.' });
        }
        const now = new Date().toISOString();
        if (touched) {
          const url =
            patch.trackingUrl ??
            (patch.carrier === 'USPS' ? `https://tools.usps.com/go/TrackConfirmAction?tLabels=${patch.trackingNumber}` : undefined);
          o.tracking = { carrier: patch.carrier!, number: patch.trackingNumber!, ...(url ? { url } : {}) };
          o.events.push({ at: now, type: 'tracking', message: `Tracking saved: ${patch.carrier} ${patch.trackingNumber}.`, actor: 'admin' });
        }
        if (patch.status && patch.status !== o.status) {
          o.status = patch.status;
          o.events.push({ at: now, type: 'status', status: patch.status, message: `Marked ${patch.status}.`, actor: 'admin' });
        }
        o.updatedAt = now;
        return reply(200, o);
      }
    }
    if (path === '/api/admin/settings') {
      if (method === 'GET') return reply(200, { ...api.settings, stripeConfigured: api.stripeConfigured, emailConfigured: api.emailConfigured });
      if (method === 'PUT') {
        const next = body as { pricing: { basePriceCents: number } };
        if (!Number.isInteger(next.pricing.basePriceCents) || next.pricing.basePriceCents < 100) {
          return reply(400, { error: 'Shirt price must be at least $1.00.' });
        }
        api.settings = next as unknown as Json;
        return reply(200, next);
      }
    }
    return reply(404, { error: 'Not found.' });
  });
  return api;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 640;
const SHOTS = process.env.ADMIN_SCREENSHOTS;

async function shot(page: Page, name: string, fullPage = true) {
  if (!SHOTS) return;
  const project = test.info().project.name;
  await page.screenshot({ path: `${SHOTS}/${project}-${name}.png`, fullPage });
}

async function signIn(page: Page, path = '/admin') {
  await page.goto(path);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByTestId('admin-shell')).toBeVisible();
}

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

function lastRequest(api: FakeApi, method: string, pathPart: string) {
  return [...api.requests].reverse().find((r) => r.method === method && r.path.includes(pathPart));
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe('admin sign-in', () => {
  test('signs in with the password, rejects a wrong one, and keeps search engines out', async ({ page }) => {
    await mockApi(page);
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Sign in to the store admin' })).toBeVisible();
    await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(1);
    // No username, only a password.
    await expect(page.locator('form input:not([type="password"]):not([type="checkbox"])')).toHaveCount(0);
    const password = page.getByLabel('Password', { exact: true });
    await expect(password).toBeFocused();
    await shot(page, 'signin');

    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByTestId('signin-error')).toHaveText('Enter the store password.');

    await password.fill('not the password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByTestId('signin-error')).toHaveText('That password is not right.');
    await expect(password).toBeFocused();

    await password.fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeFocused();
    await expect(page).toHaveTitle(/Dashboard · Admin/);
  });

  test('shows the rate limit message after too many wrong passwords', async ({ page }) => {
    const api = await mockApi(page);
    api.failedLogins = 5;
    await page.goto('/admin');
    await page.getByLabel('Password', { exact: true }).fill('guess');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByTestId('signin-error')).toHaveText('Too many sign-in attempts. Please wait 15 minutes and try again.');
  });

  test('an expired session returns to sign-in with "Please sign in again."', async ({ page }) => {
    const api = await mockApi(page);
    await signIn(page);
    api.expireNext = 'GET /api/admin/orders';
    await page.getByRole('link', { name: /^Orders/ }).first().click();
    await expect(page.getByTestId('signin-notice')).toHaveText('Please sign in again.');
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    // Back on the page the owner was opening.
    await expect(page.getByRole('heading', { level: 1, name: 'Orders' })).toBeVisible();
  });

  test('signs out', async ({ page }) => {
    const api = await mockApi(page, { signedIn: true });
    await page.goto('/admin');
    await page.getByTestId('sign-out').click();
    await expect(page.getByTestId('signin-notice')).toHaveText('You are signed out.');
    expect(api.signedIn).toBe(false);
  });
});

test.describe('dashboard', () => {
  test('shows the numbers, the demo banner, orders ready to print and the latest orders', async ({ page }) => {
    await mockApi(page, { signedIn: true });
    await page.goto('/admin');
    await expect(page.getByTestId('demo-banner')).toHaveText(
      'Demo mode: orders are not charged. Switch to request or Stripe in Settings.',
    );
    await expect(page.getByTestId('stat-toPrint')).toHaveText('2');
    await expect(page.getByTestId('stat-inProduction')).toHaveText('1');
    await expect(page.getByTestId('stat-awaitingPayment')).toHaveText('2');
    await expect(page.getByTestId('stat-revenueLast7DaysCents')).toHaveText(/^\$\d/);
    // Badge on Orders: paid orders waiting to print.
    await expect(page.getByTestId('to-print-badge')).toContainText('2');

    const ready = page.getByTestId('ready-list');
    await expect(ready.locator('[data-testid^="order-row-"]')).toHaveCount(2);
    // Oldest first.
    await expect(ready.locator('[data-testid^="order-row-"]').first()).toHaveAttribute('data-testid', 'order-row-JV-M8V4NP');
    await expect(page.getByTestId('print-all')).toHaveText(/Print all 2 sheets/);
    await expect(page.getByTestId('latest-list').locator('[data-testid^="order-row-"]')).toHaveCount(6);
    await expect(page.getByTestId('requests-list')).toContainText('JV-Q5H7JK');
    await shot(page, 'dashboard');

    await page.getByTestId('stat-toPrint').click();
    await expect(page).toHaveURL(/\/admin\/orders\?status=paid/);
    await expect(page.getByTestId('tab-paid')).toHaveAttribute('aria-selected', 'true');
  });
});

test.describe('orders', () => {
  test('status tabs filter with counts and work by keyboard', async ({ page }) => {
    await mockApi(page, { signedIn: true });
    await page.goto('/admin/orders');
    await expect(page.getByTestId('tab-open')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('tab-count-open')).toHaveText('6');
    await expect(page.getByTestId('tab-count-all')).toHaveText('8');
    await expect(page.getByTestId('tab-count-paid')).toHaveText('2');
    await expect(page.getByTestId('tab-count-cancelled')).toHaveText('1');
    await expect(page.locator('[data-testid^="order-row-"]')).toHaveCount(6);
    await shot(page, 'orders');

    await page.getByTestId('tab-paid').click();
    await expect(page).toHaveURL(/status=paid/);
    await expect(page.locator('[data-testid^="order-row-"]')).toHaveCount(2);
    for (const row of await page.locator('[data-testid^="order-row-"]').all()) await expect(row).toHaveAttribute('data-status', 'paid');

    // Arrow keys move along the tabs (and select them).
    await page.getByTestId('tab-paid').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('tab-in_production')).toBeFocused();
    await expect(page.getByTestId('tab-in_production')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-testid^="order-row-"]')).toHaveCount(1);
    await page.keyboard.press('End');
    await expect(page.getByTestId('tab-all')).toBeFocused();
    await expect(page.locator('[data-testid^="order-row-"]')).toHaveCount(8);

    await page.getByTestId('tab-delivered').click();
    await expect(page.getByTestId('order-row-JV-D2F6GH')).toBeVisible();
  });

  test('search is sent to the API, filters the list and has an empty state', async ({ page }) => {
    const api = await mockApi(page, { signedIn: true });
    await page.goto('/admin/orders?status=all');
    await page.getByTestId('order-search').fill('Douglass');
    await expect(page).toHaveURL(/q=Douglass/);
    await expect(page.locator('[data-testid^="order-row-"]')).toHaveCount(2);
    expect(lastRequest(api, 'GET', '/api/admin/orders')?.search).toContain('q=Douglass');
    await expect(page.getByTestId('orders-count')).toHaveText('2 orders matching “Douglass”');

    await page.getByTestId('order-search').fill('nobody at all');
    await expect(page.getByTestId('orders-empty')).toContainText('No orders match “nobody at all”.');
    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(page.getByTestId('order-search')).toHaveValue('');
    await expect(page.locator('[data-testid^="order-row-"]')).toHaveCount(8);
  });

  test('exports a CSV named with today’s date', async ({ page }) => {
    await mockApi(page, { signedIn: true });
    await page.goto('/admin/orders');
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('export-csv').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^just-vintage-orders-\d{4}-\d{2}-\d{2}\.csv$/);
    const today = await page.evaluate(() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    expect(download.suggestedFilename()).toBe(`just-vintage-orders-${today}.csv`);
    const file = await download.path();
    const text = readFileSync(file, 'utf8').replace(/^﻿/, '');
    expect(text.split('\r\n')[0]).toBe('order_id,status,customer,person,size,qty');
    await expect(page.getByTestId('export-message')).toHaveText(`Downloaded just-vintage-orders-${today}.csv.`);
  });
});

test.describe('order page', () => {
  test('shows the customer, address, items and production spec', async ({ page }) => {
    await mockApi(page, { signedIn: true });
    await page.goto('/admin/orders');
    await page.getByTestId('order-link-JV-P7K2QM').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Order JV-P7K2QM' })).toBeFocused();
    await expect(page.getByTestId('status-pill').first()).toHaveText('To print');
    await expect(page.getByTestId('demo-badge').first()).toBeVisible();
    await expect(page.getByTestId('customer-email')).toHaveAttribute('href', /^mailto:pat@example\.com/);
    await expect(page.getByTestId('customer-phone')).toHaveAttribute('href', 'tel:5550100');
    await expect(page.getByTestId('customer-notes')).toContainText('Gift, please no receipt in the box.');
    await expect(page.getByTestId('ship-address')).toContainText('Springfield, IL 62701');

    const slogan = page.getByTestId('order-item-0');
    await expect(slogan.getByTestId('shirt-front')).toBeVisible();
    await expect(slogan.getByTestId('spec-quote')).toHaveText('Greater Service, Greater Progress');
    await expect(slogan.getByTestId('spec-label')).toContainText('Sigma Gamma Rho slogan');
    await expect(slogan.getByTestId('spec-attribution')).toHaveText('Honoring founder Mary Lou Allison Gardner Little');
    await expect(slogan.getByTestId('spec-sleeve-right')).toContainText('1922');
    await expect(slogan.getByTestId('spec-sleeve-left')).toContainText('ΣΓΡ');
    await expect(slogan.getByRole('link', { name: /Light ink mask \(use this one\)/ })).toHaveAttribute(
      'href',
      '/portraits/mary-lou-allison-gardner-little-light.webp',
    );
    await expect(slogan.getByTestId('spec-collar')).toHaveText(/JUST VINTAGE\s*NOT FORGOTTEN\s*M/);
    await shot(page, 'order');

    // Back link returns to the list.
    await page.getByTestId('back-link').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Orders' })).toBeVisible();
  });

  test('start printing, then mark shipped with a tracking number', async ({ page }) => {
    const api = await mockApi(page, { signedIn: true });
    await page.goto('/admin/orders/JV-M8V4NP');
    const actions = page.getByTestId('order-actions');
    // Only the allowed next steps for a paid order.
    await expect(actions.getByRole('button')).toHaveText(['Start printing', 'Cancel order']);

    await page.getByTestId('action-in_production').click();
    const dialog = page.getByRole('dialog', { name: 'Start printing JV-M8V4NP?' });
    await expect(dialog).toBeVisible();
    await shot(page, 'confirm-start', false);
    await dialog.getByRole('button', { name: 'Start printing' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('order-flash')).toHaveText('Printing started.');
    await expect(page.getByTestId('order-page')).toHaveAttribute('data-status', 'in_production');
    expect(lastRequest(api, 'PATCH', 'JV-M8V4NP')?.body).toEqual({ status: 'in_production' });
    await expect(actions.getByRole('button')).toHaveText(['Mark shipped', 'Move back to To print', 'Cancel order']);

    await page.getByTestId('action-shipped').click();
    const ship = page.getByRole('dialog', { name: 'Mark JV-M8V4NP shipped' });
    await expect(ship).toBeVisible();
    await ship.getByRole('button', { name: 'Mark shipped' }).click();
    await expect(ship.getByText('Enter the tracking number.')).toBeVisible();
    await expect(ship.getByLabel(/Tracking number/)).toBeFocused();
    await ship.getByLabel('Carrier', { exact: true }).selectOption('USPS');
    await ship.getByLabel(/Tracking number/).fill('9400 1000 0000 0000 0000 01');
    await shot(page, 'ship-form', false);
    await ship.getByRole('button', { name: 'Mark shipped' }).click();
    await expect(ship).toBeHidden();
    await expect(page.getByTestId('order-page')).toHaveAttribute('data-status', 'shipped');
    expect(lastRequest(api, 'PATCH', 'JV-M8V4NP')?.body).toEqual({ status: 'shipped', carrier: 'USPS', trackingNumber: '9400100000000000000001' });
    await expect(page.getByTestId('tracking-number')).toHaveText('9400100000000000000001');
    await expect(page.getByTestId('tracking-link')).toHaveAttribute('href', /usps\.com/);
    await expect(page.getByTestId('timeline-event').first()).toContainText('Shipped');

    // Edit tracking later.
    await page.getByTestId('edit-tracking').click();
    const edit = page.getByRole('dialog', { name: 'Edit tracking for JV-M8V4NP' });
    await edit.getByLabel('Carrier', { exact: true }).selectOption('Other');
    await edit.getByLabel('Carrier name').fill('Local courier');
    await edit.getByLabel(/Tracking number/).fill('LC-1234');
    await edit.getByLabel(/Tracking link/).fill('http://not-secure.example.com');
    await edit.getByRole('button', { name: 'Save tracking' }).click();
    await expect(edit.getByText('Enter a full web address starting with https://, or leave it blank.')).toBeVisible();
    await edit.getByLabel(/Tracking link/).fill('https://courier.example.com/t/LC-1234');
    await edit.getByRole('button', { name: 'Save tracking' }).click();
    await expect(edit).toBeHidden();
    expect(lastRequest(api, 'PATCH', 'JV-M8V4NP')?.body).toEqual({
      carrier: 'Local courier',
      trackingNumber: 'LC-1234',
      trackingUrl: 'https://courier.example.com/t/LC-1234',
    });
    await expect(page.getByTestId('tracking-carrier')).toHaveText('Local courier');
  });

  test('cancelling a paid card order warns that it does not refund the card', async ({ page }) => {
    const api = await mockApi(page, { signedIn: true });
    await page.goto('/admin/orders/JV-R4T8WX');
    await page.getByTestId('action-cancelled').click();
    const dialog = page.getByRole('alertdialog', { name: 'Cancel order JV-R4T8WX?' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('confirm-warning')).toHaveText('This does not refund the card. Refund the customer in your Stripe dashboard.');
    // The safe choice has focus; Escape closes without cancelling.
    await expect(dialog.getByRole('button', { name: 'Keep order' })).toBeFocused();
    await shot(page, 'confirm-cancel', false);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('action-cancelled')).toBeFocused();
    expect(lastRequest(api, 'PATCH', 'JV-R4T8WX')).toBeUndefined();

    await page.getByTestId('action-cancelled').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel order' }).click();
    await expect(page.getByTestId('order-page')).toHaveAttribute('data-status', 'cancelled');
    await expect(page.getByTestId('order-flash')).toHaveText('Order cancelled.');
    await expect(page.getByTestId('order-actions').getByRole('button')).toHaveCount(0);
  });

  test('demo orders cancel without the card warning; requests can be marked paid', async ({ page }) => {
    await mockApi(page, { signedIn: true });
    await page.goto('/admin/orders/JV-P7K2QM');
    await page.getByTestId('action-cancelled').click();
    await expect(page.getByRole('alertdialog')).toContainText('This is a demo order, so no card was charged.');
    await expect(page.getByTestId('confirm-warning')).toHaveCount(0);
    await page.getByRole('button', { name: 'Keep order' }).click();

    await page.goto('/admin/orders/JV-Q5H7JK');
    await expect(page.getByTestId('order-actions').getByRole('button')).toHaveText(['Mark paid', 'Cancel order']);
    await page.getByTestId('action-paid').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Mark paid' }).click();
    await expect(page.getByTestId('order-page')).toHaveAttribute('data-status', 'paid');
  });

  test('adds an internal note to the history', async ({ page }) => {
    const api = await mockApi(page, { signedIn: true });
    await page.goto('/admin/orders/JV-S9N3BV');
    await page.getByTestId('note-submit').click();
    await expect(page.getByText('Write a note first.')).toBeVisible();
    await page.getByLabel('Add an internal note').fill('Customer asked to hold until Friday.');
    await page.getByTestId('note-submit').click();
    await expect(page.getByText('Note added.')).toBeVisible();
    await expect(page.getByLabel('Add an internal note')).toHaveValue('');
    const first = page.getByTestId('timeline-event').first();
    await expect(first).toHaveAttribute('data-type', 'note');
    await expect(first).toContainText('Customer asked to hold until Friday.');
    await expect(first).toContainText('Admin');
    expect(lastRequest(api, 'POST', '/notes')?.body).toEqual({ text: 'Customer asked to hold until Friday.' });
  });

  test('prints a production sheet with the drawings and ship-to address', async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { __prints: number }).__prints = 0;
      window.print = () => {
        (window as unknown as { __prints: number }).__prints += 1;
      };
    });
    await mockApi(page, { signedIn: true });
    await page.goto('/admin/orders/JV-P7K2QM');
    await page.getByTestId('print-sheet').click();
    await expect(page).toHaveURL(/\/admin\/print\?ids=JV-P7K2QM/);
    const sheet = page.getByTestId('sheet-JV-P7K2QM');
    await expect(sheet).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __prints: number }).__prints)).toBe(1);
    await expect(page).not.toHaveURL(/auto=1/);
    await expect(sheet.getByTestId('sheet-item')).toHaveCount(2);
    await expect(sheet.getByTestId('shirt-preview-front')).toHaveCount(2);
    await expect(sheet.getByTestId('shirt-preview-sleeves')).toHaveCount(2);
    await expect(sheet.getByTestId('shirt-preview-collar')).toHaveCount(2);
    await expect(sheet).toContainText('Springfield, IL 62701');
    await expect(sheet.getByTestId('sleeve-wearer-right').first()).toHaveText('1922');
    await expect(page.locator('.adm-bar')).toHaveCount(0);
    await shot(page, 'print-screen');
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.adm-print-toolbar')).toBeHidden();
    await shot(page, 'print-media');
    await page.emulateMedia({ media: 'screen' });

    await page.getByTestId('back-link').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Order JV-P7K2QM' })).toBeVisible();
  });
});

test.describe('settings', () => {
  test('saves prices in cents, validates, and explains what is missing on the server', async ({ page }) => {
    const api = await mockApi(page, { signedIn: true, stripeConfigured: false, emailConfigured: false });
    await page.goto('/admin/settings');
    await expect(page.getByTestId('price-example')).toHaveText(
      'A 2XL shirt costs $37.00; an order of two L shirts totals $74.95 with shipping $6.95.',
    );
    await expect(page.getByTestId('server-status')).toContainText('Card payments (Stripe): Not connected');
    await expect(page.getByTestId('server-status')).toContainText('STRIPE_SECRET_KEY');
    await shot(page, 'settings');

    await page.getByTestId('mode-stripe').click();
    await expect(page.getByTestId('stripe-warning')).toBeVisible();
    await page.getByTestId('mode-request').click();

    await page.getByTestId('price-base').fill('abc');
    await page.getByTestId('settings-save').click();
    await expect(page.getByTestId('price-base')).toBeFocused();
    await expect(page.getByText('Enter the shirt price in dollars, like 34.00.')).toBeVisible();
    expect(lastRequest(api, 'PUT', '/api/admin/settings')).toBeUndefined();

    await page.getByTestId('price-base').fill('36');
    await page.getByTestId('price-upcharge-3XL').fill('6.50');
    await page.getByTestId('price-free-shipping').fill('');
    await page.getByTestId('price-tax').fill('7.25');
    await page.getByTestId('accepting-orders').click();
    await expect(page.getByTestId('price-example')).toHaveText(
      // (72.00 + 6.95) × 7.25% = 5.72; 72.00 + 6.95 + 5.72 = 84.67
      'A 2XL shirt costs $39.00; an order of two L shirts totals $84.67 with shipping $6.95 and tax $5.72.',
    );
    await page.getByTestId('settings-save').click();
    await expect(page.getByTestId('settings-status')).toHaveText('Settings saved. The store uses them right away.');
    const sent = lastRequest(api, 'PUT', '/api/admin/settings')?.body as {
      mode: string;
      acceptingOrders: boolean;
      pricing: Record<string, unknown>;
    };
    expect(sent.mode).toBe('request');
    expect(sent.acceptingOrders).toBe(false);
    expect(sent.pricing).toEqual({
      basePriceCents: 3600,
      sizeUpchargeCents: { S: 0, M: 0, L: 0, XL: 0, '2XL': 300, '3XL': 650 },
      shippingFlatCents: 695,
      freeShippingThresholdCents: null,
      taxBps: 725,
      productionTimeText: 'Printed to order in 5 to 7 business days, then shipped.',
      currency: 'usd',
    });

    // The dashboard follows: no demo banner, ordering paused.
    await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await expect(page.getByTestId('paused-banner')).toBeVisible();
    await expect(page.getByTestId('demo-banner')).toHaveCount(0);
  });
});

test.describe('phone layout', () => {
  test('every admin page fits a 320px screen without sideways scrolling', async ({ page }) => {
    await mockApi(page, { signedIn: true });
    await page.setViewportSize({ width: 320, height: 700 });
    for (const path of ['/admin', '/admin/orders?status=all', '/admin/orders/JV-P7K2QM', '/admin/settings', '/admin/print?ids=JV-P7K2QM']) {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await horizontalOverflow(page), `sideways scroll on ${path}`).toBeLessThanOrEqual(0);
    }
    await page.goto('/admin');
    const nav = page.getByRole('navigation', { name: 'Admin' });
    for (const name of ['Dashboard', 'Settings']) await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'View store (opens in a new tab)' })).toBeVisible();
    await expect(page.getByTestId('nav-orders')).toBeVisible();
    await expect(page.getByTestId('sign-out')).toBeVisible();
    // Touch targets in the bar are at least 44px tall.
    for (const target of await page.locator('.adm-bar a, .adm-bar button').all()) {
      const box = await target.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });

  test('orders show as cards on phones and a table on wide screens', async ({ page }) => {
    await mockApi(page, { signedIn: true });
    await page.goto('/admin/orders');
    await expect(page.locator('[data-testid^="order-row-"]').first()).toBeVisible();
    if (isPhone(page)) {
      await expect(page.locator('table.adm-table')).toHaveCount(0);
      await expect(page.locator('.adm-ocard').first()).toBeVisible();
    } else {
      await expect(page.locator('table.adm-table')).toBeVisible();
      await expect(page.getByRole('columnheader', { name: 'People on the shirts' })).toBeVisible();
    }
  });
});

test.describe('where the admin cannot sign in', () => {
  test('a copy of the site without a store server points to the store admin', async ({ page }) => {
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>404</h1>' }));
    await page.goto('/admin');
    const panel = page.getByTestId('admin-elsewhere');
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('link', { name: 'Open the store admin' })).toHaveAttribute('href', STORE_ADMIN_URL);
    await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  });

  test('the GitHub Pages copy shows the store server panel without trying to sign in', async ({ page }) => {
    const pagesUrl = process.env.PAGES_ADMIN_URL;
    test.skip(!pagesUrl, 'Set PAGES_ADMIN_URL to a build made with VITE_API_BASE pointing at the store server.');
    const calls: Request[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/admin/')) calls.push(r);
    });
    await page.goto(pagesUrl!);
    const panel = page.getByTestId('admin-elsewhere');
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'The store admin lives on the store server' })).toBeVisible();
    await expect(panel.getByRole('link', { name: 'Open the store admin' })).toHaveAttribute('href', STORE_ADMIN_URL);
    await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(1);
    expect(calls).toHaveLength(0);
    await shot(page, 'pages-panel');
  });
});
