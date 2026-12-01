/**
 * Turns a (possibly incomplete) selection into everything the preview needs.
 * Invalid or incompatible IDs are dropped rather than shown, so a stale quote
 * from a previous person can never reach the shirt.
 */
import type { DraftSelection, ResolvedDesign } from '../types/catalog';
import {
  getGarment,
  getOrganization,
  getPerson,
  getQuote,
  isGarmentAvailable,
  isQuoteCompatible,
  isSizeId,
} from '../data/catalog';
import { getInkMode, pickInk, pickPortraitInk } from './ink';

export function resolveDesign(selection: DraftSelection): ResolvedDesign | null {
  const person = getPerson(selection.personId);
  if (!person) return null;

  const organization = getOrganization(person.organizationId);

  const candidateQuote = getQuote(selection.quoteId);
  const quote = candidateQuote && isQuoteCompatible(person, candidateQuote) ? candidateQuote : undefined;

  const garment =
    (isGarmentAvailable(selection.garmentId, person.collection) ? getGarment(selection.garmentId) : undefined) ??
    getGarment(person.defaultGarmentId);
  if (!garment) throw new Error(`Person ${person.id} has an unknown default garment ${person.defaultGarmentId}`);

  const quoteInk = pickInk(garment, organization);
  const { ink, contrast } = quoteInk;
  const portrait = pickPortraitInk(garment, organization, quoteInk);

  return {
    person,
    quote,
    organization,
    garment,
    ink: { ...ink, contrast },
    inkMode: getInkMode(ink.hex, garment.hex),
    portraitInk: { ...portrait.ink, contrast: portrait.contrast },
    portraitInkMode: getInkMode(portrait.ink.hex, garment.hex),
    size: isSizeId(selection.size) ? selection.size : undefined,
    sleeves: organization
      ? { wearerRight: String(organization.foundingYear), wearerLeft: organization.greekLetters }
      : undefined,
  };
}

/**
 * Returns a cleaned selection with incompatible fields removed:
 * unknown person clears everything, an incompatible quote is dropped,
 * an unavailable garment is dropped, and an unknown size is dropped.
 */
export function sanitizeSelection(selection: DraftSelection): DraftSelection {
  const person = getPerson(selection.personId);
  if (!person) return {};
  const clean: DraftSelection = { personId: person.id };
  const quote = getQuote(selection.quoteId);
  if (quote && isQuoteCompatible(person, quote)) clean.quoteId = quote.id;
  if (isGarmentAvailable(selection.garmentId, person.collection)) clean.garmentId = selection.garmentId;
  if (isSizeId(selection.size)) clean.size = selection.size;
  return clean;
}
