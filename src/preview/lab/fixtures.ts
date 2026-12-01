/**
 * Preview lab fixtures (development only, never shipped).
 *
 * Real designs come straight from the catalog through resolveDesign, with the
 * person's own portrait when the catalog has one. Layout stress cases use
 * clearly labeled test sentences on a fixture name, never invented quotes
 * attributed to a real person. Where a layout needs a portrait that the person
 * does not have yet, a catalog portrait stands in and the card says so.
 */
import type { DraftSelection, Garment, PortraitAsset, Quote, ResolvedDesign } from '../../types/catalog';
import { garments, getGarment, getPerson, people } from '../../data/catalog';
import { getInkMode, pickInk, pickPortraitInk } from '../../lib/ink';
import { resolveDesign } from '../../lib/resolveDesign';

export function design(selection: DraftSelection): ResolvedDesign {
  const resolved = resolveDesign(selection);
  if (!resolved) throw new Error(`Lab fixture could not resolve ${JSON.stringify(selection)}`);
  return resolved;
}

/** A real catalog portrait to stand in for people who do not have one yet. */
export function standInPortrait(): PortraitAsset {
  const portrait = getPerson('frederick-douglass')?.portrait ?? people.find((p) => p.portrait)?.portrait;
  if (!portrait) throw new Error('The catalog has no portraits for the lab to use');
  return { ...portrait, alt: 'Stand-in portrait for a layout test' };
}

/** The design with the person's own portrait, or a labeled stand-in when they have none. */
export function withPortrait(d: ResolvedDesign, portrait: PortraitAsset | undefined = d.person.portrait ?? standInPortrait()): ResolvedDesign {
  return { ...d, person: { ...d.person, portrait } };
}

/** The same design as a type-only print. */
export function withoutPortrait(d: ResolvedDesign): ResolvedDesign {
  return { ...d, person: { ...d.person, portrait: undefined } };
}

/** Same design on another garment, with the inks re-picked the way resolveDesign does. */
export function withGarment(d: ResolvedDesign, garment: Garment): ResolvedDesign {
  const quoteInk = pickInk(garment, d.organization);
  const portraitInk = pickPortraitInk(garment, d.organization, quoteInk);
  return {
    ...d,
    garment,
    ink: { ...quoteInk.ink, contrast: quoteInk.contrast },
    inkMode: getInkMode(quoteInk.ink.hex, garment.hex),
    portraitInk: { ...portraitInk.ink, contrast: portraitInk.contrast },
    portraitInkMode: getInkMode(portraitInk.ink.hex, garment.hex),
  };
}

/**
 * A test sentence on a fixture name, so stress cases never put words in a real
 * person's mouth. A portrait on such a design is marked as a stand-in.
 */
export function withTestText(d: ResolvedDesign, text: string, name = 'Lab Fixture Name'): ResolvedDesign {
  const quote: Quote = {
    id: `lab-${text.length}`,
    text,
    type: 'personal',
    personId: d.person.id,
    sourceUrl: 'about:blank',
    sourceTitle: 'Preview lab test sentence',
  };
  const portrait = d.person.portrait ? { ...d.person.portrait, alt: 'Stand-in portrait for a layout test' } : undefined;
  return { ...d, person: { ...d.person, displayName: name, portrait }, quote };
}

/** 140 characters: the longest line we expect on a shirt. */
export const TEXT_140 =
  'Layout test sentence for the preview lab only. It runs one hundred forty characters long to check the wrapping, shrinking and portrait room.';
/** Three words: the shortest line we expect. */
export const TEXT_3_WORDS = 'Three word test';
/** Stress: well past shirt length, with a very long word that cannot wrap. */
export const TEXT_STRESS =
  'Stress test for the preview lab only: an overlong line with Pneumonoultramicroscopic words, several clauses, and far more text than any shirt should ever carry, to prove the print shrinks instead of clipping or covering the portrait below it.';

export const allGarments = garments;

export const ids = {
  omega: { personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', garmentId: 'royal-purple', size: 'XL' },
  omegaJust: { personId: 'ernest-everett-just', quoteId: 'ernest-everett-just-harmonious-organization', garmentId: 'royal-purple', size: 'L' },
  omegaJustShort: { personId: 'ernest-everett-just', quoteId: 'ernest-everett-just-retains-its-unity', garmentId: 'royal-purple', size: 'L' },
  omegaCoope: { personId: 'oscar-james-cooper', quoteId: 'oscar-james-cooper-manhood-first-sought', garmentId: 'royal-purple', size: 'M' },
  omegaColeman: { personId: 'frank-coleman', quoteId: 'frank-coleman-light-we-saw', garmentId: 'royal-purple', size: '2XL' },
  slogan: { personId: 'mary-lou-allison-gardner-little', quoteId: 'sigma-gamma-rho-slogan', garmentId: 'royal-blue', size: 'L' },
  bessie: { personId: 'bessie-coleman', quoteId: 'bessie-coleman-air-free-from-prejudices', garmentId: 'spruce', size: 'M' },
  douglass: { personId: 'frederick-douglass', quoteId: 'frederick-douglass-power-concedes-nothing', garmentId: 'washed-black', size: 'M' },
  mamie: { personId: 'mamie-till-mobley', quoteId: 'mamie-till-mobley-let-the-people-see', garmentId: 'sand', size: 'S' },
  nikki: { personId: 'nikki-giovanni', quoteId: 'nikki-giovanni-good-time-for-the-truth', garmentId: 'washed-black', size: '3XL' },
  baldwinNoQuote: { personId: 'james-baldwin', garmentId: 'sand' },
} as const satisfies Record<string, DraftSelection>;

/**
 * Real portrait designs across the range of quote lengths: each person's own
 * documented quote and own portrait.
 */
export const PORTRAIT_LENGTHS: ReadonlyArray<DraftSelection> = [
  { personId: 'maya-angelou', quoteId: 'maya-angelou-still-i-rise' },
  { personId: 'fannie-lou-hamer', quoteId: 'fannie-lou-hamer-nobodys-free' },
  { personId: 'bessie-coleman', quoteId: 'bessie-coleman-air-free-from-prejudices' },
  { personId: 'martin-luther-king-jr', quoteId: 'martin-luther-king-jr-injustice-anywhere' },
  { personId: 'ida-b-wells', quoteId: 'ida-b-wells-light-of-truth' },
  { personId: 'ernest-everett-just', quoteId: 'ernest-everett-just-harmonious-organization' },
  { personId: 'medgar-evers', quoteId: 'medgar-evers-press-forward-relentlessly' },
];

export function firstPersonInCollection(collection: 'black-history' | 'divine-nine') {
  return people.find((p) => p.collection === collection);
}

export function garment(id: string): Garment {
  const g = getGarment(id);
  if (!g) throw new Error(`Unknown garment ${id}`);
  return g;
}
