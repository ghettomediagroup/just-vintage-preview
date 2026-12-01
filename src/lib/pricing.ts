/**
 * Pricing, shared by the storefront (display) and the Worker (what is actually charged).
 * The Worker always recomputes from its own settings; prices sent by a browser are ignored.
 * The defaults are placeholders until the owner sets real prices in the admin.
 */
import type { SizeId } from '../types/catalog';
import type { CartTotals, PricingSettings } from '../types/commerce';

export const DEFAULT_PRICING: PricingSettings = {
  basePriceCents: 3400,
  sizeUpchargeCents: { S: 0, M: 0, L: 0, XL: 0, '2XL': 300, '3XL': 500 },
  shippingFlatCents: 695,
  freeShippingThresholdCents: 10000,
  taxBps: 0,
  productionTimeText: 'Printed to order in 5 to 7 business days, then shipped.',
  currency: 'usd',
};

export const MAX_QTY_PER_LINE = 20;
export const MAX_CART_LINES = 25;

export function unitPriceCents(size: SizeId, pricing: PricingSettings = DEFAULT_PRICING): number {
  return pricing.basePriceCents + (pricing.sizeUpchargeCents[size] ?? 0);
}

/** Lowest price a shirt can cost ("From $34"). */
export function fromPriceCents(pricing: PricingSettings = DEFAULT_PRICING): number {
  return pricing.basePriceCents + Math.min(0, ...Object.values(pricing.sizeUpchargeCents));
}

export function cartTotals(
  lines: Array<{ size: SizeId; qty: number }>,
  pricing: PricingSettings = DEFAULT_PRICING,
): CartTotals {
  const itemCount = lines.reduce((n, l) => n + l.qty, 0);
  const subtotalCents = lines.reduce((n, l) => n + unitPriceCents(l.size, pricing) * l.qty, 0);
  const freeShipping =
    itemCount === 0 ||
    (pricing.freeShippingThresholdCents !== null && subtotalCents >= pricing.freeShippingThresholdCents);
  const shippingCents = freeShipping ? 0 : pricing.shippingFlatCents;
  const taxCents = Math.round(((subtotalCents + shippingCents) * pricing.taxBps) / 10000);
  return { subtotalCents, shippingCents, taxCents, totalCents: subtotalCents + shippingCents + taxCents, itemCount };
}

export function formatMoney(cents: number): string {
  const dollars = cents / 100;
  return dollars.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: Number.isInteger(dollars) ? 0 : 2,
  });
}

/** Validates admin-submitted pricing. Returns an error message or null. */
export function pricingError(p: PricingSettings): string | null {
  const isCents = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 100000;
  if (!isCents(p.basePriceCents) || p.basePriceCents < 100) return 'Shirt price must be at least $1.00.';
  for (const [size, c] of Object.entries(p.sizeUpchargeCents)) if (!isCents(c)) return `Upcharge for ${size} is not valid.`;
  if (!isCents(p.shippingFlatCents)) return 'Shipping must be between $0 and $1,000.';
  if (p.freeShippingThresholdCents !== null && !isCents(p.freeShippingThresholdCents)) return 'Free shipping threshold is not valid.';
  if (!Number.isInteger(p.taxBps) || p.taxBps < 0 || p.taxBps > 2000) return 'Sales tax must be between 0% and 20%.';
  if (typeof p.productionTimeText !== 'string' || p.productionTimeText.length > 160) return 'Production time text is too long.';
  return null;
}
