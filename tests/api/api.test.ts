/**
 * Store API (worker/) end to end: runs the real Worker in `wrangler dev --local` against a
 * fake Stripe and a fake Resend, and checks the behavior in docs/COMMERCE-API.md.
 *
 * Run: npm run test:api   (uses port 8787)
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DEFAULT_PRICING } from '../../src/lib/pricing.ts';
import type { AdminOrder, AdminOrderSummary, PublicOrder, StoreSettings } from '../../src/types/commerce.ts';
import {
  BASE,
  call,
  ensureDist,
  nextIp,
  parseCsv,
  sleep,
  startFakes,
  startWorker,
  waitFor,
  type CallOptions,
  type CallResult,
  type FakeSession,
  type Fakes,
  type Worker,
} from './harness.ts';

const ADMIN_PASSWORD = 'test-admin-password-7Q';
const PRODUCTION_PASSWORD = 'test-production-password-3K';
const OWNER_NAME = 'Owner Tester';
const PRODUCTION_NAME = 'Print Partner';
const APP_URL = 'https://shop.example.com';
const ALLOWED = 'http://localhost:5173,https://preview.example.com';
const SELF = BASE; // the Worker's own origin in local dev

const BALDWIN = { personId: 'james-baldwin', quoteId: 'james-baldwin-see-what-you-do', garmentId: 'sand', size: 'L' };
const OMEGA = { personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', garmentId: 'royal-purple', size: 'XL' };
const LITTLE = { personId: 'mary-lou-allison-gardner-little', quoteId: 'sigma-gamma-rho-slogan', garmentId: 'royal-blue', size: 'M' };
const WELLS = { personId: 'ida-b-wells', quoteId: 'ida-b-wells-people-must-know', garmentId: 'sand', size: 'S' };
const ADDRESS = { name: 'Test Shopper', line1: '100 Example Ave', city: 'Springfield', state: 'IL', postalCode: '62701', country: 'US' };

type Body = Record<string, unknown>;

function orderBody(overrides: Body = {}): Body {
  return {
    items: [{ ...BALDWIN, qty: 1 }],
    customer: { name: 'Test Shopper', email: 'shopper@example.com' },
    shipping: ADDRESS,
    ...overrides,
  };
}

function checkout(body: Body, opts: CallOptions = {}) {
  return call('/api/checkout', { json: body, ip: nextIp(), ...opts });
}

let fakes: Fakes;
let worker: Worker;
let cookie = '';
let demoId = '';
const created: string[] = [];
const tokens = new Map<string, string>();

async function placeOrder(body: Body = orderBody()): Promise<{ id: string; token: string; res: CallResult }> {
  const res = await checkout(body);
  assert.equal(res.status, 201, res.text);
  created.push(res.body.orderId);
  tokens.set(res.body.orderId, res.body.token);
  return { id: res.body.orderId, token: res.body.token, res };
}

const admin = (path: string, opts: CallOptions = {}) =>
  call(`/api/admin${path}`, { cookie, ...(opts.method && opts.method !== 'GET' ? { origin: SELF } : {}), ...opts });

async function saveSettings(patch: Partial<Omit<StoreSettings, 'pricing'>> & { pricing?: Partial<StoreSettings['pricing']> }): Promise<StoreSettings> {
  const current = (await admin('/settings')).body as StoreSettings;
  const next = { mode: current.mode, acceptingOrders: current.acceptingOrders, ...patch, pricing: { ...current.pricing, ...(patch.pricing ?? {}) } };
  const res = await admin('/settings', { method: 'PUT', json: next });
  assert.equal(res.status, 200, res.text);
  return res.body as StoreSettings;
}

async function viewOrder(id: string): Promise<PublicOrder> {
  const res = await call(`/api/orders/${id}?t=${tokens.get(id)}`);
  assert.equal(res.status, 200, res.text);
  return res.body as PublicOrder;
}

async function adminOrder(id: string): Promise<AdminOrder> {
  const res = await admin(`/orders/${id}`);
  assert.equal(res.status, 200, res.text);
  return res.body as AdminOrder;
}

async function list(query = ''): Promise<AdminOrderSummary[]> {
  const res = await admin(`/orders${query}`);
  assert.equal(res.status, 200, res.text);
  return res.body.orders as AdminOrderSummary[];
}

const emailsFor = (id: string) => fakes.emails.filter((e) => String(e.body.subject).includes(id));

describe('store API (wrangler dev, fake Stripe)', { timeout: 300_000 }, () => {
  before(async () => {
    ensureDist();
    fakes = await startFakes();
    worker = await startWorker({
      vars: {
        APP_URL,
        ALLOWED_ORIGINS: ALLOWED,
        ADMIN_PASSWORD,
        PRODUCTION_PASSWORD,
        OWNER_NAME,
        PRODUCTION_NAME,
        SESSION_SECRET: 'test-session-secret-0123456789abcdef',
        STRIPE_SECRET_KEY: 'sk_test_fake',
        STRIPE_API_BASE: fakes.url,
        RESEND_KEY: 're_test_fake',
        OWNER_EMAIL: 'owner@example.com',
        EMAIL_FROM: 'Just Vintage, Not Forgotten <orders@example.com>',
        RESEND_API_BASE: fakes.url,
      },
    });
    const login = await call('/api/admin/login', { json: { password: ADMIN_PASSWORD }, ip: nextIp(), origin: SELF });
    assert.equal(login.status, 200, login.text);
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0] as string;
  });

  after(async () => {
    await worker?.stop();
    await fakes?.close();
  });

  describe('config, routing and static assets', () => {
    it('GET /api/config returns the default settings', async () => {
      const res = await call('/api/config');
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.deepEqual(res.body, { mode: 'demo', acceptingOrders: true, pricing: DEFAULT_PRICING, stripeReady: false, shipsTo: ['US'] });
    });

    it('unknown API routes return 404 JSON, wrong methods 405', async () => {
      const nope = await call('/api/nope');
      assert.equal(nope.status, 404);
      assert.equal(typeof nope.body.error, 'string');
      assert.equal((await call('/api/admin/nope', { cookie: 'x=1' })).status, 401);
      const wrong = await call('/api/checkout');
      assert.equal(wrong.status, 405);
      assert.equal(typeof wrong.body.error, 'string');
    });

    it('serves the built site for non-API paths', async () => {
      const home = await call('/');
      assert.equal(home.status, 200);
      assert.match(home.headers.get('content-type') ?? '', /text\/html/);
      assert.match(home.text, /<div id="root"/);
      const deep = await call('/people/james-baldwin');
      assert.equal(deep.status, 200);
      assert.match(deep.text, /<div id="root"/);
      const icon = await call('/favicon.svg');
      assert.equal(icon.status, 200);
      assert.match(icon.headers.get('content-type') ?? '', /svg/);
    });
  });

  describe('checkout validation', () => {
    const expectError = async (body: Body, status: number, pattern: RegExp) => {
      const res = await checkout(body);
      assert.equal(res.status, status, `${res.status} ${res.text}`);
      assert.match(String(res.body?.error), pattern);
    };

    it('requires a JSON body', async () => {
      const res = await call('/api/checkout', { body: 'items=1', ip: nextIp(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
      assert.equal(res.status, 415);
      const broken = await call('/api/checkout', { body: '{not json', ip: nextIp(), headers: { 'content-type': 'application/json' } });
      assert.equal(broken.status, 400);
    });

    it('refuses an empty cart and too many lines', async () => {
      await expectError(orderBody({ items: [] }), 400, /empty/i);
      await expectError(orderBody({ items: undefined }), 400, /empty/i);
      await expectError(orderBody({ items: Array.from({ length: 26 }, () => ({ ...BALDWIN, qty: 1 })) }), 400, /up to 25/);
    });

    it('refuses bad quantities', async () => {
      for (const qty of [0, 21, 1.5, '2', -1]) await expectError(orderBody({ items: [{ ...BALDWIN, qty }] }), 400, /Quantity/);
    });

    it('refuses unknown people, quotes of another person, the wrong slogan, unoffered garments and missing sizes', async () => {
      await expectError(orderBody({ items: [{ ...BALDWIN, personId: 'nobody-at-all', qty: 1 }] }), 409, /no longer available/);
      await expectError(
        orderBody({ items: [{ ...BALDWIN, quoteId: 'frederick-douglass-power-concedes-nothing', qty: 1 }] }),
        409,
        /James Baldwin/,
      );
      await expectError(
        orderBody({ items: [{ ...LITTLE, quoteId: 'alpha-phi-alpha-motto', qty: 1 }] }),
        409,
        /Alpha Phi Alpha motto cannot be printed on a design for Mary Lou Allison Gardner Little/,
      );
      await expectError(orderBody({ items: [{ ...BALDWIN, quoteId: '', qty: 1 }] }), 409, /choose a quote for James Baldwin/);
      await expectError(
        orderBody({ items: [{ ...BALDWIN, garmentId: 'royal-purple', qty: 1 }] }),
        409,
        /Royal Purple is not offered for James Baldwin/,
      );
      await expectError(orderBody({ items: [{ ...BALDWIN, size: undefined, qty: 1 }] }), 409, /size for James Baldwin/);
      await expectError(orderBody({ items: [{ ...BALDWIN, size: 'XXL', qty: 1 }] }), 409, /size for James Baldwin/);
    });

    it('checks the customer', async () => {
      await expectError(orderBody({ customer: { name: '', email: 'shopper@example.com' } }), 400, /name/);
      await expectError(orderBody({ customer: { name: 'x'.repeat(81), email: 'shopper@example.com' } }), 400, /80/);
      for (const email of ['', 'not-an-email', 'a@b', 'a b@example.com']) {
        await expectError(orderBody({ customer: { name: 'Test Shopper', email } }), 400, /email/);
      }
      await expectError(orderBody({ customer: { name: 'Test Shopper', email: 'shopper@example.com', phone: '1'.repeat(31) } }), 400, /phone/);
      await expectError(orderBody({ notes: 'n'.repeat(501) }), 400, /500/);
    });

    it('requires a valid US shipping address in demo mode', async () => {
      await expectError(orderBody({ shipping: undefined }), 400, /shipping address/);
      await expectError(orderBody({ shipping: { ...ADDRESS, country: 'CA' } }), 400, /US addresses only/);
      await expectError(orderBody({ shipping: { ...ADDRESS, line1: '  ' } }), 400, /street address/);
      await expectError(orderBody({ shipping: { ...ADDRESS, city: '' } }), 400, /city/);
      await expectError(orderBody({ shipping: { ...ADDRESS, line1: 'x'.repeat(101) } }), 400, /100/);
      for (const postalCode of ['1234', '123456', 'ABCDE', '12345-12']) {
        await expectError(orderBody({ shipping: { ...ADDRESS, postalCode } }), 400, /ZIP/);
      }
      for (const state of ['ZZ', 'Illinois', '']) await expectError(orderBody({ shipping: { ...ADDRESS, state } }), 400, /state/);
    });
  });

  describe('demo orders, order page and lookup', () => {

    it('ignores prices in the request and stores a paid demo order', async () => {
      const { id, token, res } = await placeOrder(
        orderBody({
          items: [
            { ...BALDWIN, qty: 2, unitPriceCents: 1, priceCents: 1 },
            { ...OMEGA, size: '2XL', qty: 1, unitPriceCents: 1 },
          ],
          customer: { name: '  Test Shopper  ', email: 'Shopper.Demo@Example.com', phone: '555-0100' },
          shipping: { ...ADDRESS, state: 'il', postalCode: '62701-1234' },
          totalCents: 1,
          subtotalCents: 1,
          notes: 'Please pack carefully.',
        }),
      );
      demoId = id;
      assert.match(id, /^JV-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);
      assert.match(token, /^[0-9a-f]{32}$/);
      assert.deepEqual({ ...res.body, orderId: undefined, token: undefined }, {
        orderId: undefined,
        token: undefined,
        status: 'paid',
        mode: 'demo',
        redirect: null,
      });
      const order = await viewOrder(id);
      assert.equal(order.status, 'paid');
      assert.equal(order.isDemo, true);
      assert.ok(order.paidAt);
      assert.equal(order.customerName, 'Test Shopper');
      assert.equal(order.shipToSummary, 'Springfield, IL');
      assert.equal(order.items.length, 2);
      assert.equal(order.items[0]?.unitPriceCents, 3400);
      assert.equal(order.items[1]?.unitPriceCents, 3700);
      assert.equal(order.subtotalCents, 3400 * 2 + 3700);
      assert.equal(order.shippingCents, 0); // over the free shipping threshold
      assert.equal(order.taxCents, 0);
      assert.equal(order.totalCents, 10500);
      assert.equal(order.productionTimeText, DEFAULT_PRICING.productionTimeText);
      assert.deepEqual(order.timeline.map((t) => t.status), ['paid']);
      const omega = order.items[1];
      assert.deepEqual(omega?.collarLines, ['JUST VINTAGE', 'NOT FORGOTTEN', '2XL']);
      assert.equal(omega?.organizationName, 'Omega Psi Phi');
      assert.ok(omega?.sleeves?.wearerLeft);
      assert.equal(order.items[0]?.attributionLine, 'James Baldwin');
      assert.equal('events' in order, false);
      assert.equal('customerEmail' in order, false);

      const full = await adminOrder(id);
      assert.equal(full.customerEmail, 'Shopper.Demo@Example.com');
      assert.equal(full.customerPhone, '555-0100');
      assert.deepEqual(full.shipping, { ...ADDRESS, postalCode: '62701-1234' });
      assert.equal(full.notes, 'Please pack carefully.');
      assert.ok(full.events.some((e) => e.message === 'Demo order, no card charged'));
    });

    it('labels a slogan as the founder honored, not the author', async () => {
      const { id } = await placeOrder(orderBody({ items: [{ ...LITTLE, qty: 1 }] }));
      const item = (await viewOrder(id)).items[0];
      assert.equal(item?.quoteType, 'organization-slogan');
      assert.equal(item?.quoteLabel, 'Sigma Gamma Rho slogan');
      assert.equal(item?.attributionLine, 'Honoring founder Mary Lou Allison Gardner Little');
    });

    it('emails the owner once for a demo order', async () => {
      const [mail] = await waitFor(() => (emailsFor(demoId).length ? emailsFor(demoId) : undefined));
      assert.equal(mail?.auth, 'Bearer re_test_fake');
      assert.deepEqual(mail?.body.to, ['owner@example.com']);
      assert.equal(mail?.body.reply_to, 'Shopper.Demo@Example.com');
      assert.match(String(mail?.body.subject), /Demo order/);
      assert.match(String(mail?.body.text), /James Baldwin/);
      await sleep(300);
      assert.equal(emailsFor(demoId).length, 1);
    });

    it('order page needs the right token', async () => {
      const otherId = created.find((id) => id !== demoId) as string;
      assert.equal((await call(`/api/orders/${demoId}`)).status, 404);
      assert.equal((await call(`/api/orders/${demoId}?t=${'0'.repeat(32)}`)).status, 404);
      assert.equal((await call(`/api/orders/${demoId}?t=${tokens.get(otherId)}`)).status, 404);
      assert.equal((await call(`/api/orders/JV-NOPE?t=${tokens.get(demoId)}`)).status, 404);
      const res = await call(`/api/orders/${demoId}?t=${tokens.get(demoId)}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('cache-control'), 'no-store');
    });

    it('looks up an order by number and email, ignoring case', async () => {
      const res = await call('/api/orders/lookup', { json: { orderId: demoId.toLowerCase(), email: ' shopper.demo@EXAMPLE.com ' }, ip: nextIp() });
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.token, tokens.get(demoId));
      assert.equal(res.body.order.id, demoId);
      const short = await call('/api/orders/lookup', { json: { orderId: demoId.slice(3), email: 'shopper.demo@example.com' }, ip: nextIp() });
      assert.equal(short.status, 200);
    });

    it('answers the same 404 for a wrong email and an unknown order', async () => {
      const wrongEmail = await call('/api/orders/lookup', { json: { orderId: demoId, email: 'someone@example.com' }, ip: nextIp() });
      const unknown = await call('/api/orders/lookup', { json: { orderId: 'JV-ZZZZZZ', email: 'shopper.demo@example.com' }, ip: nextIp() });
      assert.equal(wrongEmail.status, 404);
      assert.equal(unknown.status, 404);
      assert.equal(wrongEmail.text, unknown.text);
      assert.equal((await call('/api/orders/lookup', { json: { orderId: '', email: '' }, ip: nextIp() })).status, 400);
    });
  });

  describe('rate limits', () => {
    const window = (sec: number) => Math.floor(Date.now() / 1000 / sec);

    async function hammer(send: (ip: string) => Promise<number>, allowed: number, windowSec: number): Promise<number[]> {
      for (let attempt = 0; attempt < 2; attempt++) {
        const ip = nextIp();
        const start = window(windowSec);
        const codes: number[] = [];
        for (let i = 0; i <= allowed; i++) codes.push(await send(ip));
        if (window(windowSec) === start) return codes;
      }
      throw new Error('rate limit window rolled over twice');
    }

    it('10 checkouts per IP per 10 minutes', async () => {
      const codes = await hammer(async (ip) => (await call('/api/checkout', { json: orderBody({ items: [] }), ip })).status, 10, 600);
      assert.deepEqual(codes.slice(0, 10), Array(10).fill(400));
      assert.equal(codes[10], 429);
      const blocked = await call('/api/checkout', { json: orderBody(), ip: '10.99.99.99' });
      assert.notEqual(blocked.status, 429); // other addresses are unaffected
      if (blocked.status === 201) created.push(blocked.body.orderId);
    });

    it('10 lookups per IP per 10 minutes', async () => {
      const codes = await hammer(
        async (ip) => (await call('/api/orders/lookup', { json: { orderId: 'JV-ZZZZZZ', email: 'a@example.com' }, ip })).status,
        10,
        600,
      );
      assert.deepEqual(codes.slice(0, 10), Array(10).fill(404));
      assert.equal(codes[10], 429);
    });

    it('5 failed admin sign-ins per IP per 15 minutes, then even the right password waits', async () => {
      const ip = nextIp();
      for (let i = 0; i < 5; i++) {
        const res = await call('/api/admin/login', { json: { password: 'wrong' }, ip, origin: SELF });
        assert.equal(res.status, 401);
      }
      const blocked = await call('/api/admin/login', { json: { password: ADMIN_PASSWORD }, ip, origin: SELF });
      assert.equal(blocked.status, 429);
      assert.match(blocked.body.error, /15 minutes/);
    });
  });

  describe('admin sign-in and protection', () => {
    it('admin routes need the cookie', async () => {
      for (const path of ['/stats', '/orders', '/orders.csv', '/settings', `/orders/${created[0]}`]) {
        const res = await call(`/api/admin${path}`);
        assert.equal(res.status, 401, path);
        assert.deepEqual(res.body, { error: 'Please sign in.' });
      }
      assert.deepEqual((await call('/api/admin/session')).body, { signedIn: false });
    });

    it('refuses a wrong password and requests from other origins', async () => {
      const wrong = await call('/api/admin/login', { json: { password: 'nope' }, ip: nextIp(), origin: SELF });
      assert.equal(wrong.status, 401);
      assert.equal(wrong.headers.get('set-cookie'), null);
      const noOrigin = await call('/api/admin/login', { json: { password: ADMIN_PASSWORD }, ip: nextIp() });
      assert.equal(noOrigin.status, 403);
      const evil = await call('/api/admin/login', { json: { password: ADMIN_PASSWORD }, ip: nextIp(), origin: 'https://evil.example' });
      assert.equal(evil.status, 403);
      assert.equal(evil.headers.get('set-cookie'), null);
    });

    it('signs in with an HttpOnly, Secure, SameSite=Strict cookie', async () => {
      const res = await call('/api/admin/login', { json: { password: ADMIN_PASSWORD }, ip: nextIp(), origin: SELF });
      assert.equal(res.status, 200, res.text);
      assert.deepEqual(res.body, { signedIn: true, role: 'owner', name: OWNER_NAME });
      const setCookie = res.headers.get('set-cookie') ?? '';
      assert.match(setCookie, /^jv_admin=owner\.\d+\.[A-Za-z0-9_-]{43};/);
      assert.match(setCookie, /HttpOnly/);
      assert.match(setCookie, /Secure/);
      assert.match(setCookie, /SameSite=Strict/);
      assert.match(setCookie, /Path=\/api\/admin/);
      assert.match(setCookie, /Max-Age=43200/);
      assert.equal(setCookie.includes(ADMIN_PASSWORD), false);
      cookie = setCookie.split(';')[0] as string;
      assert.deepEqual((await admin('/session')).body, { signedIn: true, role: 'owner', name: OWNER_NAME });
    });

    it('rejects a tampered or expired cookie', async () => {
      const [name, value] = cookie.split('=') as [string, string];
      const [role, expiry, sig] = value.split('.') as [string, string, string];
      assert.equal(role, 'owner');
      const flip = (s: string, i: number) => `${s.slice(0, i)}${s[i] === 'A' ? 'B' : 'A'}${s.slice(i + 1)}`;
      assert.equal((await call('/api/admin/stats', { cookie: `${name}=${role}.${expiry}.${flip(sig, 10)}` })).status, 401);
      // The last character carries two unused bits; a non-canonical spelling is refused too.
      assert.equal((await call('/api/admin/stats', { cookie: `${name}=${role}.${expiry}.${flip(sig, 42)}` })).status, 401);
      assert.equal((await call('/api/admin/stats', { cookie: `${name}=${role}.${expiry}.${sig}` })).status, 200);
      const longer = `${name}=${role}.${Number(expiry) + 3600}.${sig}`;
      assert.equal((await call('/api/admin/stats', { cookie: longer })).status, 401);
      const past = `${name}=${role}.1000000000.${sig}`;
      assert.equal((await call('/api/admin/stats', { cookie: past })).status, 401);
      // The role is signed: an owner signature does not pass as production, and the old format is refused.
      assert.equal((await call('/api/admin/stats', { cookie: `${name}=production.${expiry}.${sig}` })).status, 401);
      assert.equal((await call('/api/admin/stats', { cookie: `${name}=${expiry}.${sig}` })).status, 401);
    });

    it('refuses cross-origin state changes even with a valid cookie', async () => {
      const id = created[0] as string;
      const patch = await call(`/api/admin/orders/${id}`, { method: 'PATCH', json: { status: 'in_production' }, cookie, origin: 'https://evil.example' });
      assert.equal(patch.status, 403);
      assert.equal(patch.headers.get('access-control-allow-origin'), null);
      const allowedButNotSelf = await call('/api/admin/settings', {
        method: 'PUT',
        json: { mode: 'demo', acceptingOrders: false, pricing: DEFAULT_PRICING },
        cookie,
        origin: 'http://localhost:5173',
      });
      assert.equal(allowedButNotSelf.status, 403);
      const noOrigin = await call(`/api/admin/orders/${id}/notes`, { json: { text: 'hi' }, cookie });
      assert.equal(noOrigin.status, 403);
      assert.equal((await adminOrder(id)).status, 'paid');
    });
  });

  describe('request and stripe modes', () => {
    let paidId = '';

    it('request mode stores a request and alerts the owner', async () => {
      await saveSettings({ mode: 'request' });
      assert.equal((await call('/api/config')).body.mode, 'request');
      const { id, res } = await placeOrder();
      assert.equal(res.body.status, 'requested');
      assert.equal(res.body.mode, 'request');
      assert.equal(res.body.redirect, null);
      const order = await viewOrder(id);
      assert.equal(order.isDemo, false);
      assert.equal(order.paidAt, undefined);
      assert.deepEqual(order.timeline.map((t) => t.status), ['requested']);
      const [mail] = await waitFor(() => (emailsFor(id).length ? emailsFor(id) : undefined));
      assert.match(String(mail?.body.subject), /Order request/);
    });

    it('stripe mode creates a Checkout Session with server prices and returns its URL', async () => {
      await saveSettings({ mode: 'stripe' });
      assert.equal((await call('/api/config')).body.stripeReady, true);
      const before = fakes.creates.length;
      const { id, token, res } = await placeOrder(
        orderBody({
          items: [{ ...BALDWIN, qty: 1, unitPriceCents: 1 }, { ...WELLS, qty: 2 }],
          shipping: undefined,
          customer: { name: 'Card Buyer', email: 'card.buyer@example.com' },
          returnOrigin: 'http://localhost:5173',
        }),
      );
      assert.equal(res.body.status, 'pending_payment');
      assert.equal(res.body.mode, 'stripe');
      assert.equal(fakes.creates.length, before + 1);
      const { form, auth } = fakes.creates.at(-1) as { form: URLSearchParams; auth: string };
      const session = [...fakes.sessions.values()].at(-1);
      assert.equal(res.body.redirect, session?.url);
      assert.equal(auth, 'Bearer sk_test_fake');
      const f = (k: string) => form.get(k);
      assert.equal(f('mode'), 'payment');
      assert.equal(f('line_items[0][quantity]'), '1');
      assert.equal(f('line_items[0][price_data][currency]'), 'usd');
      assert.equal(f('line_items[0][price_data][unit_amount]'), '3400');
      assert.equal(f('line_items[0][price_data][product_data][name]'), 'Custom T-shirt: James Baldwin');
      assert.match(f('line_items[0][price_data][product_data][description]') ?? '', /^Sand, size L: I can.t believe what you say/);
      assert.equal(f('line_items[1][quantity]'), '2');
      assert.equal(f('line_items[1][price_data][product_data][name]'), 'Custom T-shirt: Ida B. Wells');
      const wellsDesc = f('line_items[1][price_data][product_data][description]') ?? '';
      assert.ok(wellsDesc.startsWith('Sand, size S: '));
      assert.ok(wellsDesc.length <= 'Sand, size S: '.length + 80, wellsDesc);
      assert.ok(wellsDesc.endsWith('…'));
      assert.equal(f('line_items[2][quantity]'), null); // no tax line when tax is 0
      assert.equal(f('shipping_options[0][shipping_rate_data][type]'), 'fixed_amount');
      assert.equal(f('shipping_options[0][shipping_rate_data][fixed_amount][amount]'), '0'); // 3 shirts, free shipping
      assert.equal(f('shipping_options[0][shipping_rate_data][fixed_amount][currency]'), 'usd');
      assert.equal(f('shipping_options[0][shipping_rate_data][display_name]'), 'Standard shipping');
      assert.equal(f('shipping_address_collection[allowed_countries][0]'), 'US');
      assert.equal(f('phone_number_collection[enabled]'), 'true');
      assert.equal(f('allow_promotion_codes'), 'true');
      assert.equal(f('customer_email'), 'card.buyer@example.com');
      assert.equal(f('client_reference_id'), id);
      assert.equal(f('metadata[order_id]'), id);
      assert.match(f('payment_intent_data[description]') ?? '', new RegExp(`^${id} \\| 1x James Baldwin`));
      assert.equal(f('payment_intent_data[receipt_email]'), 'card.buyer@example.com');
      const expires = Number(f('expires_at'));
      assert.ok(Math.abs(expires - (Date.now() / 1000 + 3600)) < 120, `expires_at ${expires}`);
      assert.equal(f('success_url'), `http://localhost:5173/ordered?ref=${id}&t=${token}`);
      assert.equal(f('cancel_url'), 'http://localhost:5173/cart');

      const order = await viewOrder(id);
      assert.equal(order.status, 'pending_payment');
      assert.equal(order.totalCents, 3400 + 2 * 3400);
      assert.equal(order.shipToSummary, undefined);
      paidId = id;
    });

    it('keeps a base path in returnOrigin and falls back to APP_URL for other origins', async () => {
      const withBase = await placeOrder(orderBody({ shipping: undefined, returnOrigin: 'http://localhost:5173/just-vintage-preview/' }));
      assert.equal(
        fakes.creates.at(-1)?.form.get('success_url'),
        `http://localhost:5173/just-vintage-preview/ordered?ref=${withBase.id}&t=${withBase.token}`,
      );
      assert.equal(fakes.creates.at(-1)?.form.get('cancel_url'), 'http://localhost:5173/just-vintage-preview/cart');
      const evil = await placeOrder(orderBody({ shipping: undefined, returnOrigin: 'https://evil.example' }));
      assert.equal(fakes.creates.at(-1)?.form.get('success_url'), `${APP_URL}/ordered?ref=${evil.id}&t=${evil.token}`);
      assert.equal(fakes.creates.at(-1)?.form.get('cancel_url'), `${APP_URL}/cart`);
      const none = await placeOrder(orderBody({ shipping: undefined }));
      assert.equal(fakes.creates.at(-1)?.form.get('cancel_url'), `${APP_URL}/cart`);
      assert.equal(fakes.creates.at(-1)?.form.get('shipping_options[0][shipping_rate_data][fixed_amount][amount]'), '695');
      assert.ok(none.id);
    });

    it('reconciles a paid session: copies address, contact, amount and discount, then emails once', async () => {
      const order = await adminOrder(paidId);
      const session = fakes.sessions.get(order.stripeSessionId as string) as FakeSession;
      Object.assign(session, {
        status: 'complete',
        payment_status: 'paid',
        amount_total: 9200,
        total_details: { amount_discount: 1000, amount_tax: 0, amount_shipping: 0 },
        customer_details: { email: 'card.buyer+stripe@example.com', name: 'Card Buyer', phone: '+1 312 555 0100' },
        collected_information: {
          shipping_details: {
            name: 'Card Buyer',
            address: { line1: '200 Example Blvd', line2: 'Apt 4', city: 'Chicago', state: 'IL', postal_code: '60601', country: 'US' },
          },
        },
      });
      const view = await viewOrder(paidId);
      assert.equal(view.status, 'paid');
      assert.ok(view.paidAt);
      assert.equal(view.totalCents, 9200);
      assert.equal(view.discountCents, 1000);
      assert.equal(view.shipToSummary, 'Chicago, IL');
      assert.deepEqual(view.timeline.map((t) => t.status), ['pending_payment', 'paid']);
      const full = await adminOrder(paidId);
      assert.deepEqual(full.shipping, {
        name: 'Card Buyer',
        line1: '200 Example Blvd',
        line2: 'Apt 4',
        city: 'Chicago',
        state: 'IL',
        postalCode: '60601',
        country: 'US',
      });
      assert.equal(full.customerEmail, 'card.buyer+stripe@example.com');
      assert.equal(full.customerPhone, '+1 312 555 0100');
      assert.ok(full.events.some((e) => e.type === 'payment' && e.status === 'paid'));
      await waitFor(() => emailsFor(paidId).length > 0);
      assert.match(String(emailsFor(paidId)[0]?.body.subject), /New order .*paid/);
      await viewOrder(paidId);
      await list();
      await sleep(300);
      assert.equal(emailsFor(paidId).length, 1);
      assert.equal(full.events.filter((e) => e.type === 'payment').length, 1);
    });

    it('an expired session cancels the order when the admin lists orders', async () => {
      const { id } = await placeOrder(orderBody({ shipping: undefined, customer: { name: 'Gone Away', email: 'gone@example.com' } }));
      const order = await adminOrder(id);
      const session = fakes.sessions.get(order.stripeSessionId as string);
      assert.ok(session);
      session.status = 'expired';
      const rows = await list('?status=all&q=gone@example.com');
      assert.equal(rows[0]?.status, 'cancelled');
      const full = await adminOrder(id);
      assert.ok(full.events.some((e) => e.status === 'cancelled' && /expired/i.test(e.message)));
      assert.equal((await viewOrder(id)).timeline.at(-1)?.status, 'cancelled');
    });

    it('a Stripe error answers 502 and leaves the order pending_payment', async () => {
      fakes.failNextCreate = 1;
      const res = await checkout(orderBody({ shipping: undefined, customer: { name: 'Stripe Down', email: 'stripe-down@example.com' } }));
      assert.equal(res.status, 502);
      assert.deepEqual(res.body, { error: 'We could not start the payment. Please try again.' });
      assert.equal(JSON.stringify(res.body).includes('sk_test'), false);
      const rows = await list('?q=stripe-down@example.com');
      assert.equal(rows.length, 1);
      assert.equal(rows[0]?.status, 'pending_payment');
      created.push(rows[0]?.id as string);
      const full = await adminOrder(rows[0]?.id as string);
      assert.equal(full.stripeSessionId, undefined);
      assert.ok(full.events.some((e) => e.type === 'system' && /Stripe/.test(e.message)));
    });

    it('adds a tax line when tax is set', async () => {
      await saveSettings({ pricing: { taxBps: 1000 } });
      await placeOrder(orderBody({ shipping: undefined }));
      const form = fakes.creates.at(-1)?.form as URLSearchParams;
      assert.equal(form.get('line_items[1][price_data][product_data][name]'), 'Sales tax');
      assert.equal(form.get('line_items[1][price_data][unit_amount]'), String(Math.round((3400 + 695) * 0.1)));
      assert.equal(form.get('line_items[1][quantity]'), '1');
      await saveSettings({ mode: 'demo', pricing: { taxBps: 0 } });
    });
  });

  describe('production sign-in (the partner who prints and ships)', () => {
    let production = '';
    const asProduction = (path: string, opts: CallOptions = {}) =>
      call(`/api/admin${path}`, { cookie: production, ...(opts.method && opts.method !== 'GET' ? { origin: SELF } : {}), ...opts });

    before(async () => {
      const res = await call('/api/admin/login', { json: { password: PRODUCTION_PASSWORD }, ip: nextIp(), origin: SELF });
      assert.equal(res.status, 200, res.text);
      assert.deepEqual(res.body, { signedIn: true, role: 'production', name: PRODUCTION_NAME });
      const setCookie = res.headers.get('set-cookie') ?? '';
      assert.match(setCookie, /^jv_admin=production\.\d+\.[A-Za-z0-9_-]{43};/);
      production = setCookie.split(';')[0] as string;
    });

    it('reports the production role and name', async () => {
      assert.deepEqual((await asProduction('/session')).body, { signedIn: true, role: 'production', name: PRODUCTION_NAME });
    });

    it('a production signature does not pass as the owner', async () => {
      const [name, value] = production.split('=') as [string, string];
      const [, expiry, sig] = value.split('.') as [string, string, string];
      assert.equal((await call('/api/admin/settings', { cookie: `${name}=owner.${expiry}.${sig}` })).status, 401);
    });

    it('works orders: list, detail, stats, export, status, tracking and notes, each signed with the name', async () => {
      const { id } = await placeOrder();
      assert.equal((await asProduction('/stats')).status, 200);
      assert.equal((await asProduction('/orders?status=all')).status, 200);
      assert.equal((await asProduction(`/orders/${id}`)).status, 200);
      assert.equal((await asProduction('/orders.csv')).status, 200);

      const printing = await asProduction(`/orders/${id}`, { method: 'PATCH', json: { status: 'in_production' } });
      assert.equal(printing.status, 200, printing.text);
      const shipped = await asProduction(`/orders/${id}`, {
        method: 'PATCH',
        json: { status: 'shipped', carrier: 'USPS', trackingNumber: '9400 1000 0000 0000 0000 00' },
      });
      assert.equal(shipped.status, 200, shipped.text);
      const noted = await asProduction(`/orders/${id}/notes`, { method: 'POST', json: { text: 'Shipped in a poly mailer.' } });
      assert.equal(noted.status, 200, noted.text);

      const events = (noted.body as AdminOrder).events;
      const mine = events.filter((e) => e.actor === 'admin');
      assert.deepEqual(
        mine.map((e) => [e.type, e.actorName]),
        [
          ['status', PRODUCTION_NAME],
          ['tracking', PRODUCTION_NAME],
          ['status', PRODUCTION_NAME],
          ['note', PRODUCTION_NAME],
        ],
      );
      // Customers never see who did it.
      const pub = await call(`/api/orders/${id}?t=${tokens.get(id)}`);
      assert.equal(pub.status, 200);
      assert.equal(pub.text.includes(PRODUCTION_NAME), false);
    });

    it('can read store settings but only the owner can change them', async () => {
      const current = await asProduction('/settings');
      assert.equal(current.status, 200);
      const before = current.body as StoreSettings;
      const res = await asProduction('/settings', {
        method: 'PUT',
        json: { mode: before.mode, acceptingOrders: before.acceptingOrders, pricing: { ...before.pricing, basePriceCents: 100 } },
      });
      assert.equal(res.status, 403);
      assert.deepEqual(res.body, { error: 'Only the owner can change store settings.' });
      assert.deepEqual(((await admin('/settings')).body as StoreSettings).pricing, before.pricing);
    });

    it('signs out on its own without touching the owner session', async () => {
      const out = await asProduction('/logout', { method: 'POST' });
      assert.equal(out.status, 200);
      assert.deepEqual((await admin('/session')).body, { signedIn: true, role: 'owner', name: OWNER_NAME });
    });
  });

  describe('settings', () => {
    it('reports what is configured, without secrets', async () => {
      const res = await admin('/settings');
      assert.equal(res.body.stripeConfigured, true);
      assert.equal(res.body.emailConfigured, true);
      assert.equal(res.text.includes('sk_test_fake'), false);
      assert.equal(res.text.includes('re_test_fake'), false);
    });

    it('validates settings with pricingError', async () => {
      const current = (await admin('/settings')).body as StoreSettings;
      const base = { mode: current.mode, acceptingOrders: current.acceptingOrders, pricing: current.pricing };
      const bad = async (body: unknown, pattern: RegExp) => {
        const res = await admin('/settings', { method: 'PUT', json: body });
        assert.equal(res.status, 400, res.text);
        assert.match(res.body.error, pattern);
      };
      await bad({ ...base, mode: 'free' }, /mode/);
      await bad({ ...base, acceptingOrders: 'yes' }, /taking orders/);
      await bad({ ...base, pricing: { ...base.pricing, basePriceCents: 50 } }, /at least/);
      await bad({ ...base, pricing: { ...base.pricing, taxBps: 5000 } }, /tax/i);
      await bad({ ...base, pricing: { ...base.pricing, shippingFlatCents: -1 } }, /Shipping/);
      await bad({ ...base, pricing: { ...base.pricing, sizeUpchargeCents: { S: 0, M: 0, L: 0, XL: 0, '2XL': 300 } } }, /3XL/);
      await bad({ ...base, pricing: { ...base.pricing, productionTimeText: 'x'.repeat(161) } }, /too long/);
      await bad({ ...base, pricing: { ...base.pricing, currency: 'eur' } }, /US dollars/);
      await bad({ ...base, pricing: undefined }, /Pricing/);
    });

    it('new prices change checkout totals', async () => {
      const saved = await saveSettings({
        mode: 'demo',
        pricing: {
          basePriceCents: 4000,
          sizeUpchargeCents: { S: 0, M: 0, L: 0, XL: 0, '2XL': 500, '3XL': 900 },
          shippingFlatCents: 800,
          freeShippingThresholdCents: null,
          productionTimeText: 'Printed to order in 3 to 5 business days.',
        },
      });
      assert.equal(saved.pricing.basePriceCents, 4000);
      assert.equal((await call('/api/config')).body.pricing.basePriceCents, 4000);
      const { id } = await placeOrder(orderBody({ items: [{ ...BALDWIN, qty: 1 }, { ...OMEGA, size: '2XL', qty: 1, unitPriceCents: 3400 }] }));
      const order = await viewOrder(id);
      assert.equal(order.subtotalCents, 4000 + 4500);
      assert.equal(order.shippingCents, 800);
      assert.equal(order.totalCents, 9300);
      assert.equal(order.productionTimeText, 'Printed to order in 3 to 5 business days.');
      await saveSettings({ pricing: DEFAULT_PRICING });
    });

    it('acceptingOrders false closes checkout', async () => {
      await saveSettings({ acceptingOrders: false });
      assert.equal((await call('/api/config')).body.acceptingOrders, false);
      const res = await checkout(orderBody());
      assert.equal(res.status, 409);
      assert.deepEqual(res.body, { error: 'Ordering is paused right now.' });
      await saveSettings({ acceptingOrders: true });
      assert.equal((await checkout(orderBody({ items: [] }))).status, 400);
    });
  });

  describe('admin orders', () => {
    it('lists newest first with summaries, filters and search', async () => {
      const all = await list('?status=all');
      assert.equal(all.length, created.length);
      assert.deepEqual(new Set(all.map((o) => o.id)), new Set(created));
      const times = all.map((o) => o.createdAt);
      assert.deepEqual([...times].sort().reverse(), times);
      const demo = all.find((o) => o.id === demoId);
      assert.ok(demo, 'demo order summary');
      assert.equal(demo.peopleSummary, 'James Baldwin, Edgar Amos Love');
      assert.equal(demo.itemCount, 3);
      assert.equal(demo.isDemo, true);
      assert.equal(demo.customerEmail, 'Shopper.Demo@Example.com');

      const open = await list('?status=open');
      assert.ok(open.every((o) => o.status !== 'delivered' && o.status !== 'cancelled'));
      assert.ok(all.some((o) => o.status === 'cancelled'));
      assert.equal(open.length, all.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled').length);
      const requested = await list('?status=requested');
      assert.ok(requested.length >= 1 && requested.every((o) => o.status === 'requested'));
      assert.equal((await list()).length, all.length);

      assert.deepEqual((await list(`?q=${demo.id.toLowerCase()}`)).map((o) => o.id), [demo.id]);
      assert.ok((await list('?q=shopper.demo@example')).some((o) => o.id === demo.id));
      assert.ok((await list('?q=card buyer')).length >= 1);
      const love = await list('?q=amos love');
      assert.ok(love.length >= 1 && love.every((o) => o.peopleSummary.includes('Edgar Amos Love')));
      assert.equal((await list('?q=%25')).length, 0);
      assert.equal((await list('?q=_')).length, 0);
      assert.equal((await admin('/orders?status=bogus')).status, 400);
    });

    it('allows the documented status transitions and refuses the rest', async () => {
      const { id } = await placeOrder();
      const patch = (body: Body) => admin(`/orders/${id}`, { method: 'PATCH', json: body });
      const refused = await patch({ status: 'shipped' });
      assert.equal(refused.status, 409);
      assert.match(refused.body.error, /paid cannot be marked shipped/);
      assert.equal((await patch({ status: 'delivered' })).status, 409);
      assert.equal((await patch({ status: 'bogus' })).status, 400);

      const inProd = await patch({ status: 'in_production' });
      assert.equal(inProd.status, 200, inProd.text);
      assert.equal(inProd.body.status, 'in_production');

      const noTracking = await patch({ status: 'shipped' });
      assert.equal(noTracking.status, 400);
      assert.match(noTracking.body.error, /carrier and tracking number/);
      assert.equal((await patch({ status: 'shipped', carrier: 'USPS' })).status, 400);

      const shipped = await patch({ status: 'shipped', carrier: 'usps', trackingNumber: '9400 1000 0000 0000 0000 00' });
      assert.equal(shipped.status, 200, shipped.text);
      assert.deepEqual(shipped.body.tracking, {
        carrier: 'USPS',
        number: '9400100000000000000000',
        url: 'https://tools.usps.com/go/TrackConfirmAction?tLabels=9400100000000000000000',
      });
      const pub = await viewOrder(id);
      assert.equal(pub.tracking?.carrier, 'USPS');
      assert.deepEqual(pub.timeline.map((t) => t.status), ['paid', 'in_production', 'shipped']);

      const ups = await patch({ carrier: 'UPS', trackingNumber: '1Z999AA10123456784' });
      assert.equal(ups.status, 200, ups.text);
      assert.match(ups.body.tracking.url, /^https:\/\/www\.ups\.com\/track\?.*tracknum=1Z999AA10123456784/);
      const fedex = await patch({ carrier: 'FedEx', trackingNumber: '123456789012' });
      assert.match(fedex.body.tracking.url, /^https:\/\/www\.fedex\.com\/fedextrack\/\?trknbr=123456789012/);
      const other = await patch({ carrier: 'Local Courier', trackingNumber: 'LC-1234', trackingUrl: 'https://courier.example.com/t/LC-1234' });
      assert.equal(other.body.tracking.url, 'https://courier.example.com/t/LC-1234');
      assert.equal((await patch({ trackingUrl: 'javascript:alert(1)' })).status, 400);
      assert.equal((await patch({ trackingNumber: 'bad number!' })).status, 400);

      assert.equal((await patch({ status: 'delivered' })).body.status, 'delivered');
      assert.equal((await patch({ status: 'in_production' })).status, 409);
      assert.equal((await patch({ status: 'shipped' })).body.status, 'shipped'); // tracking already saved
      const back = await patch({ status: 'in_production' });
      assert.equal(back.body.status, 'in_production');
      assert.deepEqual((await viewOrder(id)).timeline.map((t) => t.status), ['paid', 'in_production']);
      assert.equal((await viewOrder(id)).tracking, undefined); // tracking shows to customers only once shipped
      assert.equal((await patch({ status: 'paid' })).body.status, 'paid');
      const cancelled = await patch({ status: 'cancelled' });
      assert.equal(cancelled.body.status, 'cancelled');
      assert.equal((await patch({ status: 'paid' })).status, 409);
      assert.equal((await patch({ carrier: 'USPS', trackingNumber: '9400100000000000000001' })).status, 409);

      const full = await adminOrder(id);
      const statusEvents = full.events.filter((e) => e.type === 'status').map((e) => e.status);
      assert.deepEqual(statusEvents, ['in_production', 'shipped', 'delivered', 'shipped', 'in_production', 'paid', 'cancelled']);
      assert.ok(full.events.filter((e) => e.type === 'tracking').length >= 4);
      assert.ok(full.events.every((e) => e.actor && e.at && e.message));
    });

    it('marks a request paid, cancels a pending payment, refuses paying a pending payment', async () => {
      await saveSettings({ mode: 'request' });
      const req = await placeOrder();
      const paid = await admin(`/orders/${req.id}`, { method: 'PATCH', json: { status: 'paid' } });
      assert.equal(paid.status, 200);
      assert.ok(paid.body.paidAt);
      await saveSettings({ mode: 'stripe' });
      const pending = await placeOrder(orderBody({ shipping: undefined }));
      assert.equal((await admin(`/orders/${pending.id}`, { method: 'PATCH', json: { status: 'paid' } })).status, 409);
      assert.equal((await admin(`/orders/${pending.id}`, { method: 'PATCH', json: { status: 'cancelled' } })).body.status, 'cancelled');
      await saveSettings({ mode: 'demo' });
      assert.equal((await admin('/orders/JV-ZZZZZZ')).status, 404);
      assert.equal((await admin('/orders/JV-ZZZZZZ', { method: 'PATCH', json: { status: 'paid' } })).status, 404);
    });

    it('adds internal notes that customers never see', async () => {
      const id = created[0] as string;
      const res = await admin(`/orders/${id}/notes`, { method: 'POST', json: { text: '  Customer asked for gift wrap.  ' } });
      assert.equal(res.status, 200, res.text);
      const note = (res.body as AdminOrder).events.find((e) => e.type === 'note');
      assert.equal(note?.message, 'Customer asked for gift wrap.');
      assert.equal(note?.actor, 'admin');
      assert.equal(note?.actorName, OWNER_NAME);
      assert.equal((await admin(`/orders/${id}/notes`, { method: 'POST', json: { text: '   ' } })).status, 400);
      assert.equal((await admin(`/orders/${id}/notes`, { method: 'POST', json: { text: 'n'.repeat(1001) } })).status, 400);
      const pub = await call(`/api/orders/${id}?t=${tokens.get(id)}`);
      assert.equal(pub.text.includes('gift wrap'), false);
    });

    it('exports CSV with one row per item and RFC 4180 quoting', async () => {
      const tricky = await placeOrder(
        orderBody({
          items: [{ ...BALDWIN, qty: 1 }, { ...LITTLE, qty: 2 }],
          customer: { name: 'Smith, "Junior"', email: 'csv@example.com', phone: '+1 555 0100' },
          notes: 'Line one\nLine two, with comma\n=HYPERLINK("x")',
        }),
      );
      const res = await admin('/orders.csv');
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') ?? '', /^text\/csv/);
      assert.match(res.headers.get('content-disposition') ?? '', /attachment; filename="just-vintage-orders-\d{4}-\d{2}-\d{2}\.csv"/);
      assert.ok(res.text.includes('\r\n'));
      assert.ok(res.text.includes('"Smith, ""Junior"""'));
      const rows = parseCsv(res.text);
      const header = rows[0] as string[];
      const col = (name: string) => header.indexOf(name);
      const mine = rows.filter((r) => r[col('order_id')] === tricky.id);
      assert.equal(mine.length, 2);
      assert.equal(mine[0]?.[col('customer_name')], 'Smith, "Junior"');
      assert.equal(mine[0]?.[col('customer_note')], 'Line one\nLine two, with comma\n=HYPERLINK("x")');
      assert.equal(mine[0]?.[col('customer_phone')], "'+1 555 0100");
      assert.equal(mine[0]?.[col('person')], 'James Baldwin');
      assert.equal(mine[1]?.[col('person')], 'Mary Lou Allison Gardner Little');
      assert.equal(mine[1]?.[col('quote_label')], 'Sigma Gamma Rho slogan');
      assert.equal(mine[1]?.[col('qty')], '2');
      assert.equal(mine[1]?.[col('unit_price')], '34.00');
      assert.equal(mine[0]?.[col('order_total')], (DEFAULT_PRICING.basePriceCents * 3 / 100).toFixed(2));
      const totalItems = (await list()).length;
      assert.ok(rows.length - 1 >= totalItems);
      assert.ok(rows.slice(1).every((r) => r.length === header.length));
    });

    it('stats match the orders', async () => {
      const all = await list('?status=all');
      const stats = (await admin('/stats')).body;
      const today = new Date().toISOString().slice(0, 10);
      const count = (s: string) => all.filter((o) => o.status === s).length;
      assert.equal(stats.toPrint, count('paid'));
      assert.equal(stats.inProduction, count('in_production'));
      assert.equal(stats.awaitingPayment, count('pending_payment') + count('requested'));
      assert.equal(stats.shippedLast7Days, count('shipped') + count('delivered'));
      assert.equal(
        stats.ordersToday,
        all.filter((o) => o.createdAt.startsWith(today) && o.status !== 'pending_payment' && o.status !== 'cancelled').length,
      );
      let revenue = 0;
      for (const o of all.filter((x) => !x.isDemo && x.status !== 'cancelled')) {
        const full = await adminOrder(o.id);
        if (full.paidAt) revenue += full.totalCents;
      }
      assert.ok(revenue > 0);
      assert.equal(stats.revenueLast7DaysCents, revenue);
    });
  });

  describe('CORS', () => {
    it('public routes answer allowed origins only', async () => {
      const ok = await call('/api/config', { origin: 'http://localhost:5173' });
      assert.equal(ok.headers.get('access-control-allow-origin'), 'http://localhost:5173');
      assert.match(ok.headers.get('vary') ?? '', /Origin/);
      const other = await call('/api/config', { origin: 'https://evil.example' });
      assert.equal(other.status, 200);
      assert.equal(other.headers.get('access-control-allow-origin'), null);
      const none = await call('/api/config');
      assert.equal(none.headers.get('access-control-allow-origin'), null);
    });

    it('answers preflight for allowed origins', async () => {
      const pre = await call('/api/checkout', {
        method: 'OPTIONS',
        origin: 'https://preview.example.com',
        headers: { 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
      });
      assert.equal(pre.status, 204);
      assert.equal(pre.headers.get('access-control-allow-origin'), 'https://preview.example.com');
      assert.match(pre.headers.get('access-control-allow-methods') ?? '', /POST/);
      assert.match(pre.headers.get('access-control-allow-headers') ?? '', /content-type/);
      const denied = await call('/api/orders/lookup', { method: 'OPTIONS', origin: 'https://evil.example' });
      assert.equal(denied.headers.get('access-control-allow-origin'), null);
      const errors = await checkout(orderBody({ items: [] }), { origin: 'http://localhost:5173' });
      assert.equal(errors.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    });

    it('admin routes never send CORS headers', async () => {
      for (const res of [
        await call('/api/admin/session', { origin: 'http://localhost:5173' }),
        await call('/api/admin/stats', { origin: 'http://localhost:5173', cookie }),
        await call('/api/admin/login', { method: 'OPTIONS', origin: 'http://localhost:5173' }),
      ]) {
        assert.equal(res.headers.get('access-control-allow-origin'), null);
        assert.equal(res.headers.get('access-control-allow-credentials'), null);
      }
    });
  });

  describe('sign out', () => {
    it('logout clears the cookie', async () => {
      const res = await admin('/logout', { method: 'POST' });
      assert.equal(res.status, 200);
      assert.deepEqual(res.body, { signedIn: false });
      assert.match(res.headers.get('set-cookie') ?? '', /^jv_admin=; Max-Age=0; Path=\/api\/admin; HttpOnly; Secure; SameSite=Strict/);
    });
  });
});

describe('store API without Stripe, email or admin secrets', { timeout: 180_000 }, () => {
  let bare: Worker;

  before(async () => {
    ensureDist();
    bare = await startWorker({
      vars: { APP_URL, ALLOWED_ORIGINS: ALLOWED },
      seedSql: `INSERT INTO settings (key, value) VALUES ('store', '${JSON.stringify({ mode: 'stripe', acceptingOrders: true, pricing: DEFAULT_PRICING })}')`,
    });
  });

  after(async () => {
    await bare?.stop();
  });

  it('stripe mode without a key behaves like request mode', async () => {
    const config = (await call('/api/config')).body;
    assert.equal(config.mode, 'stripe');
    assert.equal(config.stripeReady, false);
    const noAddress = await checkout(orderBody({ shipping: undefined }));
    assert.equal(noAddress.status, 400);
    const res = await checkout(orderBody());
    assert.equal(res.status, 201, res.text);
    assert.equal(res.body.status, 'requested');
    assert.equal(res.body.mode, 'request');
    assert.equal(res.body.redirect, null);
  });

  it('admin sign-in is closed until the secrets are set', async () => {
    const res = await call('/api/admin/login', { json: { password: 'anything' }, ip: nextIp(), origin: SELF });
    assert.equal(res.status, 503);
    assert.deepEqual((await call('/api/admin/session')).body, { signedIn: false });
    assert.equal((await call('/api/admin/stats')).status, 401);
  });
});
