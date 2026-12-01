import { describe, expect, it } from 'vitest';
import { garments, getGarment, getOrganization, organizations, people } from '../../src/data/catalog';
import { contrastRatio } from '../../src/lib/contrast';
import { MIN_INK_CONTRAST, pickInk } from '../../src/lib/ink';
import { resolveDesign } from '../../src/lib/resolveDesign';

describe('contrast', () => {
  it('matches known WCAG values', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 1);
  });
});

describe('ink selection', () => {
  it('always meets the minimum contrast for every garment, with and without each organization', () => {
    for (const garment of garments) {
      const contexts = [undefined, ...organizations];
      for (const org of contexts) {
        const { ink, contrast } = pickInk(garment, org);
        expect(contrast, `${org?.id ?? 'black-history'} on ${garment.id} got ${ink.id}`).toBeGreaterThanOrEqual(MIN_INK_CONTRAST);
      }
    }
  });

  it('keeps the approved signature pairings from the mockups', () => {
    const expectations: Array<[string | undefined, string, string]> = [
      [undefined, 'sand', 'brick'],
      [undefined, 'washed-black', 'cream'],
      [undefined, 'olive', 'gold-light'],
      ['omega-psi-phi', 'royal-purple', 'old-gold'],
      ['alpha-phi-alpha', 'washed-black', 'old-gold'],
      ['alpha-kappa-alpha', 'salmon-pink', 'aka-green'],
      ['kappa-alpha-psi', 'cardinal', 'cream'],
      ['delta-sigma-theta', 'crimson', 'cream'],
      ['phi-beta-sigma', 'royal-blue', 'white'],
      ['zeta-phi-beta', 'bone', 'royal-blue-ink'],
      ['sigma-gamma-rho', 'royal-blue', 'gold'],
      ['iota-phi-theta', 'chocolate', 'gold'],
    ];
    for (const [orgId, garmentId, inkId] of expectations) {
      const { ink } = pickInk(getGarment(garmentId)!, getOrganization(orgId));
      expect(ink.id, `${orgId ?? 'black-history'} on ${garmentId}`).toBe(inkId);
    }
  });

  it('gives every person a readable default design', () => {
    for (const person of people) {
      const design = resolveDesign({ personId: person.id });
      expect(design).not.toBeNull();
      expect(design!.ink.contrast).toBeGreaterThanOrEqual(MIN_INK_CONTRAST);
    }
  });
});

describe('resolveDesign', () => {
  it('puts the founding year on the wearer right and Greek letters on the wearer left for Omega', () => {
    const d = resolveDesign({ personId: 'edgar-amos-love' })!;
    expect(d.sleeves).toEqual({ wearerRight: '1911', wearerLeft: 'ΩΨΦ' });
  });

  it('clears sleeve marks for Black History designs', () => {
    expect(resolveDesign({ personId: 'mamie-till-mobley' })!.sleeves).toBeUndefined();
  });

  it('drops a quote that belongs to someone else', () => {
    const d = resolveDesign({ personId: 'nikki-giovanni', quoteId: 'mamie-till-mobley-let-the-people-see' })!;
    expect(d.quote).toBeUndefined();
  });

  it('allows an organization slogan only for that organization founders', () => {
    expect(resolveDesign({ personId: 'mary-lou-allison-gardner-little', quoteId: 'sigma-gamma-rho-slogan' })!.quote?.id).toBe('sigma-gamma-rho-slogan');
    expect(resolveDesign({ personId: 'edgar-amos-love', quoteId: 'sigma-gamma-rho-slogan' })!.quote).toBeUndefined();
  });

  it('falls back to the default garment when a garment is not offered for the collection', () => {
    const d = resolveDesign({ personId: 'james-baldwin', garmentId: 'royal-purple' })!;
    expect(d.garment.id).toBe('sand');
  });
});

describe('portrait ink', () => {
  it('matches the approved mockups: near black on Sand, cream on dark garments, old gold on Omega purple', () => {
    expect(resolveDesign({ personId: 'james-baldwin', garmentId: 'sand' })!.portraitInk.id).toBe('ink-black');
    expect(resolveDesign({ personId: 'james-baldwin', garmentId: 'sand' })!.ink.id).toBe('brick');
    expect(resolveDesign({ personId: 'frederick-douglass', garmentId: 'washed-black' })!.portraitInk.id).toBe('cream');
    expect(resolveDesign({ personId: 'fannie-lou-hamer', garmentId: 'olive' })!.portraitInk.id).toBe('cream');
    expect(resolveDesign({ personId: 'edgar-amos-love', garmentId: 'royal-purple' })!.portraitInk.id).toBe('old-gold');
    expect(resolveDesign({ personId: 'edgar-amos-love', garmentId: 'sand' })!.portraitInk.id).toBe('ink-black');
    expect(resolveDesign({ personId: 'a-langston-taylor', garmentId: 'royal-blue' })!.portraitInk.id).toBe('white');
    expect(resolveDesign({ personId: 'arizona-cleaver-stemons', garmentId: 'bone' })!.portraitInk.id).toBe('ink-black');
  });

  it('is always readable as a graphic (at least 3:1) and picks the matching mask variant', () => {
    for (const person of people) {
      for (const garment of garments.filter((g) => g.collections.includes(person.collection))) {
        const d = resolveDesign({ personId: person.id, garmentId: garment.id })!;
        expect(d.portraitInk.contrast, `${person.id} on ${garment.id}`).toBeGreaterThanOrEqual(3);
        const lighter = d.portraitInkMode === 'light-on-dark';
        expect(lighter, `${person.id} on ${garment.id} mask variant`).toBe(['cream', 'white', 'old-gold', 'gold', 'gold-light', 'aka-pink'].includes(d.portraitInk.id));
      }
    }
  });
});
