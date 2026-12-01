/**
 * Fixtures and helpers for the admin tests (tests/unit/admin-*.test.tsx). Each test file mocks
 * src/lib/api itself (vi.mock is per file); these build orders from the real catalog so item
 * snapshots match what the Worker stores.
 */
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { AdminApp } from '../../src/features/admin/AdminApp';
import { buildItemSnapshot } from '../../src/lib/productionSpec';
import { DEFAULT_PRICING } from '../../src/lib/pricing';
import type { DesignSelection } from '../../src/types/catalog';
import type { AdminOrder, AdminOrderSummary, AdminStats, OrderItemSnapshot, StoreSettings } from '../../src/types/commerce';

export function snapshot(selection: DesignSelection, qty = 1): OrderItemSnapshot {
  const item = buildItemSnapshot(selection, qty, DEFAULT_PRICING);
  if (!item) throw new Error(`Not a valid design: ${JSON.stringify(selection)}`);
  return item;
}

/** Divine Nine founder with the organization slogan, a portrait and sleeve marks. */
export const SLOGAN_ITEM = snapshot({ personId: 'mary-lou-allison-gardner-little', quoteId: 'sigma-gamma-rho-slogan', garmentId: 'royal-blue', size: 'M' });
/** Divine Nine founder with a personal quote and no portrait. */
export const OMEGA_ITEM = snapshot({ personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', garmentId: 'royal-purple', size: 'XL' });
/** Black History design: plain sleeves. */
export const BLACK_HISTORY_ITEM = snapshot(
  { personId: 'frederick-douglass', quoteId: 'frederick-douglass-power-concedes-nothing', garmentId: 'washed-black', size: 'L' },
  2,
);

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

export function makeOrder(over: Partial<AdminOrder> = {}): AdminOrder {
  const items = over.items ?? [OMEGA_ITEM];
  const subtotal = items.reduce((n, i) => n + i.qty * i.unitPriceCents, 0);
  const created = over.createdAt ?? hoursAgo(2);
  return {
    id: 'JV-TEST22',
    status: 'paid',
    mode: 'demo',
    isDemo: true,
    createdAt: created,
    updatedAt: created,
    paidAt: created,
    customerName: 'Pat Example',
    customerEmail: 'pat@example.com',
    customerPhone: '555-0100',
    shipping: { name: 'Pat Example', line1: '100 Example Street', line2: 'Apt 2', city: 'Springfield', state: 'IL', postalCode: '62701', country: 'US' },
    items,
    subtotalCents: subtotal,
    shippingCents: 695,
    taxCents: 0,
    discountCents: 0,
    totalCents: subtotal + 695,
    productionTimeText: 'Printed to order in 5 to 7 business days, then shipped.',
    timeline: [],
    events: [{ at: created, type: 'created', message: 'Order placed.', actor: 'customer' }],
    ...over,
  };
}

export function summaryOf(order: AdminOrder): AdminOrderSummary {
  return {
    id: order.id,
    status: order.status,
    isDemo: order.isDemo,
    createdAt: order.createdAt,
    customerName: order.customerName,
    customerEmail: order.customerEmail,
    itemCount: order.items.reduce((n, i) => n + i.qty, 0),
    totalCents: order.totalCents,
    peopleSummary: Array.from(new Set(order.items.map((i) => i.personName))).join(', '),
  };
}

export const STATS: AdminStats = {
  ordersToday: 3,
  revenueLast7DaysCents: 15985,
  toPrint: 2,
  inProduction: 1,
  awaitingPayment: 2,
  shippedLast7Days: 1,
};

export const SETTINGS: StoreSettings & { stripeConfigured: boolean; emailConfigured: boolean } = {
  mode: 'demo',
  acceptingOrders: true,
  pricing: { ...DEFAULT_PRICING, sizeUpchargeCents: { ...DEFAULT_PRICING.sizeUpchargeCents } },
  stripeConfigured: false,
  emailConfigured: true,
};

/** Orders across every status, newest first (as the API lists them). */
export function sampleOrders(): AdminOrder[] {
  return [
    makeOrder({ id: 'JV-REQ222', status: 'requested', mode: 'request', isDemo: false, paidAt: undefined, createdAt: hoursAgo(1), customerName: 'Casey Test', customerEmail: 'casey@example.com', items: [BLACK_HISTORY_ITEM] }),
    makeOrder({ id: 'JV-PEND22', status: 'pending_payment', mode: 'stripe', isDemo: false, paidAt: undefined, createdAt: hoursAgo(1.5), customerName: 'Jo Placeholder', customerEmail: 'jo@example.com' }),
    makeOrder({ id: 'JV-PAID22', status: 'paid', createdAt: hoursAgo(2), items: [SLOGAN_ITEM, OMEGA_ITEM] }),
    makeOrder({ id: 'JV-PAID33', status: 'paid', mode: 'stripe', isDemo: false, createdAt: hoursAgo(26), customerName: 'Lee Example', customerEmail: 'lee@example.com', stripeSessionId: 'cs_test_1' }),
    makeOrder({ id: 'JV-PROD22', status: 'in_production', mode: 'stripe', isDemo: false, createdAt: hoursAgo(30), customerName: 'Sam Sample', customerEmail: 'sam@example.com', items: [BLACK_HISTORY_ITEM] }),
    makeOrder({ id: 'JV-SHIP22', status: 'shipped', mode: 'stripe', isDemo: false, createdAt: hoursAgo(72), tracking: { carrier: 'USPS', number: '9400100000000000000000', url: 'https://tools.usps.com/x' } }),
    makeOrder({ id: 'JV-CANC22', status: 'cancelled', mode: 'request', isDemo: false, createdAt: hoursAgo(120) }),
    makeOrder({ id: 'JV-DELV22', status: 'delivered', mode: 'request', isDemo: false, createdAt: hoursAgo(200) }),
  ];
}

/** Mounts the admin the way App.tsx does (route /admin/*) at a path. */
export function renderAdmin(path = '/admin') {
  const router = createMemoryRouter(
    [
      { path: '/admin/*', element: <AdminApp /> },
      { path: '*', element: <p>Storefront</p> },
    ],
    { initialEntries: [path] },
  );
  const utils = render(<RouterProvider router={router} />);
  return { router, ...utils };
}
