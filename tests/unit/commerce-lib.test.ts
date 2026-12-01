import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PRICING, cartTotals, formatMoney, fromPriceCents, pricingError, unitPriceCents } from '../../src/lib/pricing';
import { CART_KEY, __resetCartForTests, addToCart, clearCart, getCart, removeFromCart, restoreCartLine, setLineSize, setQty } from '../../src/lib/cart';
import { buildItemSnapshot } from '../../src/lib/productionSpec';

const omega = { personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', garmentId: 'royal-purple', size: 'XL' as const };
const baldwin = { personId: 'james-baldwin', quoteId: 'james-baldwin-see-what-you-do', garmentId: 'sand', size: 'L' as const };
const little = { personId: 'mary-lou-allison-gardner-little', quoteId: 'sigma-gamma-rho-slogan', garmentId: 'royal-blue', size: 'M' as const };

describe('pricing', () => {
  it('prices sizes with upcharges', () => {
    expect(unitPriceCents('L')).toBe(3400);
    expect(unitPriceCents('2XL')).toBe(3700);
    expect(unitPriceCents('3XL')).toBe(3900);
    expect(fromPriceCents()).toBe(3400);
  });

  it('charges flat shipping below the threshold and none above it', () => {
    expect(cartTotals([{ size: 'L', qty: 1 }])).toEqual({ subtotalCents: 3400, shippingCents: 695, taxCents: 0, totalCents: 4095, itemCount: 1 });
    expect(cartTotals([{ size: 'L', qty: 3 }]).shippingCents).toBe(0);
    expect(cartTotals([]).totalCents).toBe(0);
  });

  it('applies tax to subtotal plus shipping', () => {
    const t = cartTotals([{ size: 'L', qty: 1 }], { ...DEFAULT_PRICING, taxBps: 1000 });
    expect(t.taxCents).toBe(410);
    expect(t.totalCents).toBe(3400 + 695 + 410);
  });

  it('never ships free when the threshold is off', () => {
    expect(cartTotals([{ size: 'L', qty: 10 }], { ...DEFAULT_PRICING, freeShippingThresholdCents: null }).shippingCents).toBe(695);
  });

  it('formats money', () => {
    expect(formatMoney(3400)).toBe('$34');
    expect(formatMoney(4095)).toBe('$40.95');
  });

  it('validates admin pricing', () => {
    expect(pricingError(DEFAULT_PRICING)).toBeNull();
    expect(pricingError({ ...DEFAULT_PRICING, basePriceCents: 50 })).toMatch(/at least/);
    expect(pricingError({ ...DEFAULT_PRICING, taxBps: 5000 })).toMatch(/tax/i);
    expect(pricingError({ ...DEFAULT_PRICING, sizeUpchargeCents: { ...DEFAULT_PRICING.sizeUpchargeCents, '2XL': -1 } })).toMatch(/2XL/);
  });
});

describe('cart', () => {
  beforeEach(() => {
    window.localStorage.clear();
    __resetCartForTests();
  });

  it('adds complete designs and merges the same design and size', () => {
    expect(addToCart(omega).ok).toBe(true);
    const again = addToCart(omega, 2);
    expect(again.ok && again.merged).toBe(true);
    expect(getCart()).toHaveLength(1);
    expect(getCart()[0]!.qty).toBe(3);
    addToCart({ ...omega, size: 'L' });
    expect(getCart()).toHaveLength(2);
  });

  it('refuses incomplete or invalid designs', () => {
    expect(addToCart({ ...omega, quoteId: 'james-baldwin-see-what-you-do' }).ok).toBe(false);
    expect(addToCart({ ...baldwin, garmentId: 'royal-purple' }).ok).toBe(false);
  });

  it('changes quantity, size and removes with undo', () => {
    addToCart(baldwin);
    const id = getCart()[0]!.id;
    setQty(id, 5);
    expect(getCart()[0]!.qty).toBe(5);
    setQty(id, 99);
    expect(getCart()[0]!.qty).toBe(20);
    setLineSize(id, 'XL');
    expect(getCart()[0]!.size).toBe('XL');
    const removed = removeFromCart(id)!;
    expect(getCart()).toHaveLength(0);
    restoreCartLine(removed);
    expect(getCart()).toHaveLength(1);
    setQty(id, 0);
    expect(getCart()).toHaveLength(0);
  });

  it('merges lines when a size change makes two lines identical', () => {
    addToCart(baldwin);
    addToCart({ ...baldwin, size: 'XL' });
    const xl = getCart().find((l) => l.size === 'XL')!;
    setLineSize(xl.id, 'L');
    expect(getCart()).toHaveLength(1);
    expect(getCart()[0]!.qty).toBe(2);
  });

  it('drops corrupt or stale lines when read back', () => {
    window.localStorage.setItem(CART_KEY, JSON.stringify([{ ...omega, id: 'a', qty: 2 }, { personId: 'nobody', id: 'b' }, 'junk', { ...baldwin, quoteId: 'x', id: 'c' }]));
    __resetCartForTests();
    expect(getCart().map((l) => l.id)).toEqual(['a']);
    clearCart();
    expect(getCart()).toEqual([]);
  });
});

describe('production snapshot', () => {
  it('captures everything needed to print a Divine Nine design', () => {
    const s = buildItemSnapshot(omega, 2, DEFAULT_PRICING)!;
    expect(s.unitPriceCents).toBe(3400);
    expect(s.sleeves).toEqual({ wearerRight: '1911', wearerLeft: 'ΩΨΦ' });
    expect(s.collarLines).toEqual(['JUST VINTAGE', 'NOT FORGOTTEN', 'XL']);
    expect(s.inkName).toBe('Old Gold');
    expect(s.attributionLine).toBe('Edgar Amos Love');
    expect(s.organizationName).toBe('Omega Psi Phi');
  });

  it('labels slogans and honors the founder instead of attributing them', () => {
    const s = buildItemSnapshot(little, 1, DEFAULT_PRICING)!;
    expect(s.quoteType).toBe('organization-slogan');
    expect(s.quoteLabel).toBe('Sigma Gamma Rho slogan');
    expect(s.attributionLine).toBe('Honoring founder Mary Lou Allison Gardner Little');
  });

  it('records the portrait ink and mask for portrait designs, and plain sleeves for Black History', () => {
    const s = buildItemSnapshot(baldwin, 1, DEFAULT_PRICING)!;
    expect(s.sleeves).toBeUndefined();
    expect(s.portrait?.mode).toBe('dark-on-light');
    expect(s.portraitInkName).toBe('Near Black');
    expect(s.inkName).toBe('Brick Red');
  });

  it('rejects incomplete or mismatched designs', () => {
    expect(buildItemSnapshot({ ...omega, quoteId: 'james-baldwin-see-what-you-do' }, 1, DEFAULT_PRICING)).toBeNull();
    expect(buildItemSnapshot({ ...baldwin, garmentId: 'royal-purple' }, 1, DEFAULT_PRICING)).toBeNull();
  });
});
