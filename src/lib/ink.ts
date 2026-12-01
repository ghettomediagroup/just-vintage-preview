/**
 * Print ink selection. The approved artwork pairs each garment (and each
 * Divine Nine organization) with a signature ink. We keep that pairing when it
 * has enough contrast, and otherwise fall back to the next readable ink, so the
 * quote never prints in an illegible color.
 */
import type { Garment, Ink, InkMode, Organization } from '../types/catalog';
import { getInk, inks } from '../data/catalog';
import { contrastRatio, relativeLuminance } from './contrast';

/** WCAG AA contrast for normal text. Every printed design must meet this. */
export const MIN_INK_CONTRAST = 4.5;

/** Always tried last, before searching every ink for the best contrast. */
const UNIVERSAL_FALLBACK = ['cream', 'ink-black'];

export interface InkChoice {
  ink: Ink;
  contrast: number;
}

/** Ordered, de-duplicated ink candidates for a garment and optional organization. */
export function inkCandidates(garment: Garment, organization?: Organization): Ink[] {
  const ids = [...(organization?.inkPreference ?? []), ...garment.inkPreference, ...UNIVERSAL_FALLBACK];
  const seen = new Set<string>();
  const result: Ink[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const ink = getInk(id);
    if (ink) result.push(ink);
  }
  return result;
}

export function pickInk(garment: Garment, organization?: Organization): InkChoice {
  for (const ink of inkCandidates(garment, organization)) {
    const contrast = contrastRatio(ink.hex, garment.hex);
    if (contrast >= MIN_INK_CONTRAST) return { ink, contrast };
  }
  // Nothing preferred is readable enough: use the highest-contrast ink we have.
  let best: InkChoice | undefined;
  for (const ink of inks) {
    const contrast = contrastRatio(ink.hex, garment.hex);
    if (!best || contrast > best.contrast) best = { ink, contrast };
  }
  if (!best) throw new Error('Catalog has no inks');
  return best;
}

/** Light ink on a dark garment, or dark ink on a light garment. Picks the portrait mask variant. */
export function getInkMode(inkHex: string, garmentHex: string): InkMode {
  return relativeLuminance(inkHex) > relativeLuminance(garmentHex) ? 'light-on-dark' : 'dark-on-light';
}

/** WCAG 2.x non-text contrast. Portraits are graphics, so they need at least 3:1. */
export const MIN_PORTRAIT_CONTRAST = 3;

/** Garments lighter than this get a near-black portrait by default; darker ones get cream. */
const LIGHT_GARMENT_LUMINANCE = 0.3;

/**
 * Portrait ink. The approved mockups print portraits in a neutral ink (near black on Sand,
 * cream on dark garments), with organization exceptions such as Omega's old gold. Falls back to
 * the quote ink when no neutral candidate is readable enough.
 */
export function pickPortraitInk(garment: Garment, organization: Organization | undefined, quoteInk: InkChoice): InkChoice {
  const neutral = relativeLuminance(garment.hex) > LIGHT_GARMENT_LUMINANCE ? 'ink-black' : 'cream';
  const ids = [...(organization?.portraitInkPreference ?? []), ...(garment.portraitInkPreference ?? []), neutral];
  for (const id of ids) {
    const ink = getInk(id);
    if (!ink) continue;
    const contrast = contrastRatio(ink.hex, garment.hex);
    if (contrast >= MIN_PORTRAIT_CONTRAST) return { ink, contrast };
  }
  return quoteInk;
}
