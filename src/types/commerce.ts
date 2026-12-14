/**
 * Commerce types shared by the storefront (cart, checkout, order pages), the admin
 * and the Worker API. Money is always integer cents. See docs/COMMERCE-API.md.
 */
import type { DesignSelection, SizeId } from './catalog';

/** How checkout behaves. Set by the owner in the admin. */
export type PaymentMode =
  /** Preview mode: the order is recorded and marked paid, no card is taken. Clearly labeled as a demo. */
  | 'demo'
  /** The order is recorded as a request; the owner follows up with a payment link. */
  | 'request'
  /** Real card payment through Stripe Checkout (test or live, depending on the key). */
  | 'stripe';

export type OrderStatus =
  | 'pending_payment' // Stripe Checkout started, not paid yet
  | 'requested' // request mode: waiting for the owner to send a payment link
  | 'paid' // paid (or demo-paid); ready to print
  | 'in_production' // being printed
  | 'shipped' // handed to the carrier, tracking added
  | 'delivered'
  | 'cancelled';

export interface PricingSettings {
  /** Price of one printed shirt in sizes without an upcharge. */
  basePriceCents: number;
  /** Extra per shirt by size (usually 2XL and 3XL). */
  sizeUpchargeCents: Record<SizeId, number>;
  /** Flat shipping per order. */
  shippingFlatCents: number;
  /** Subtotal at or above which shipping is free. null = never free. */
  freeShippingThresholdCents: number | null;
  /** Sales tax in basis points (725 = 7.25%). 0 = not collected. */
  taxBps: number;
  /** Shown to shoppers, e.g. "Printed to order in 5 to 7 business days". */
  productionTimeText: string;
  currency: 'usd';
}

/** One line in the browser cart. A design plus quantity. */
export interface CartLine extends DesignSelection {
  /** Stable line id (local only). */
  id: string;
  qty: number;
  addedAt: string;
}

export interface CartTotals {
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  itemCount: number;
}

export interface ShippingAddress {
  name: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: 'US';
}

export interface CheckoutRequest {
  items: Array<DesignSelection & { qty: number }>;
  customer: { name: string; email: string; phone?: string };
  /** Required in demo and request modes. In stripe mode Stripe Checkout collects it. */
  shipping?: ShippingAddress;
  notes?: string;
  /** Origin the shopper is on, so Stripe returns them to the same site. Must be allowed by the API. */
  returnOrigin?: string;
}

export interface CheckoutResponse {
  orderId: string;
  /** Secret for viewing this order without signing in (put in the order link). */
  token: string;
  status: OrderStatus;
  mode: PaymentMode;
  /** Stripe Checkout URL in stripe mode, otherwise null. */
  redirect: string | null;
}

/**
 * Everything production needs to print one item, copied at the time of sale so an order
 * still reads correctly after the catalog changes (renamed person, edited quote, new ink).
 */
export interface OrderItemSnapshot extends DesignSelection {
  qty: number;
  unitPriceCents: number;
  personName: string;
  collection: 'black-history' | 'divine-nine';
  organizationName?: string;
  greekLetters?: string;
  foundingYear?: number;
  quoteText: string;
  quoteType: 'personal' | 'excerpt' | 'organization-slogan';
  /** For slogans, e.g. "Sigma Gamma Rho slogan". */
  quoteLabel?: string;
  /** Line printed under the quote: the person's name, or "Honoring founder <name>" for slogans. */
  attributionLine: string;
  sourceUrl: string;
  garmentName: string;
  garmentHex: string;
  inkName: string;
  inkHex: string;
  portraitInkName?: string;
  portraitInkHex?: string;
  /** Portrait print masks (site paths) when the design has a portrait. */
  portrait?: { light: string; dark: string; mode: 'light-on-dark' | 'dark-on-light' };
  /** Divine Nine only. */
  sleeves?: { wearerRight: string; wearerLeft: string };
  /** Inside back collar, top to bottom. */
  collarLines: [string, string, string];
}

export interface OrderEvent {
  at: string;
  type: 'created' | 'status' | 'note' | 'tracking' | 'payment' | 'system';
  /** For status events, the new status. */
  status?: OrderStatus;
  message: string;
  actor: 'customer' | 'admin' | 'system';
  /** For admin events: who was signed in (the owner's or the production partner's name). */
  actorName?: string;
}

/**
 * Who is signed in to the admin. The owner can do everything; production (the partner who
 * prints and ships) works orders but cannot change store settings.
 */
export type AdminRole = 'owner' | 'production';

export interface AdminSession {
  signedIn: boolean;
  role?: AdminRole;
  /** Display name for the signed-in person, e.g. "Dwayne" or "Mario". */
  name?: string;
}

export interface Tracking {
  carrier: string;
  number: string;
  url?: string;
}

/** What a shopper sees about their own order (order page, tracking lookup). */
export interface PublicOrder {
  id: string;
  status: OrderStatus;
  mode: PaymentMode;
  isDemo: boolean;
  createdAt: string;
  paidAt?: string;
  customerName: string;
  /** City, state only, for privacy on shared links. */
  shipToSummary?: string;
  items: OrderItemSnapshot[];
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  discountCents: number;
  totalCents: number;
  tracking?: Tracking;
  productionTimeText: string;
  /** Customer-visible milestones only (no internal notes). */
  timeline: Array<{ status: OrderStatus; at: string }>;
}

/** Full order for the admin. */
export interface AdminOrder extends Omit<PublicOrder, 'shipToSummary'> {
  customerEmail: string;
  customerPhone?: string;
  shipping?: ShippingAddress;
  notes?: string;
  stripeSessionId?: string;
  events: OrderEvent[];
  updatedAt: string;
}

export interface AdminOrderSummary {
  id: string;
  status: OrderStatus;
  isDemo: boolean;
  createdAt: string;
  customerName: string;
  customerEmail: string;
  itemCount: number;
  totalCents: number;
  /** e.g. "Frederick Douglass, Edgar Amos Love" */
  peopleSummary: string;
}

export interface StoreSettings {
  mode: PaymentMode;
  /** When false, checkout is closed and the cart says so. */
  acceptingOrders: boolean;
  pricing: PricingSettings;
}

export interface PublicConfig extends StoreSettings {
  /** True when stripe mode is selected AND a Stripe key is configured on the server. */
  stripeReady: boolean;
  shipsTo: ['US'];
}

export interface AdminStats {
  ordersToday: number;
  revenueLast7DaysCents: number;
  /** Paid orders waiting to be printed. */
  toPrint: number;
  inProduction: number;
  awaitingPayment: number;
  shippedLast7Days: number;
}
