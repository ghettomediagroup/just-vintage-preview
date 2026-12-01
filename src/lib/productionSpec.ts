/**
 * Builds the print specification for one cart line from the catalog. Used by the Worker
 * when an order is placed (and stored with the order), and by the admin to display it.
 */
import type { DesignSelection } from '../types/catalog';
import type { OrderItemSnapshot, PricingSettings } from '../types/commerce';
import { resolveDesign } from './resolveDesign';
import { unitPriceCents } from './pricing';

/** Returns null when the selection is not a complete, valid design. */
export function buildItemSnapshot(
  selection: DesignSelection,
  qty: number,
  pricing: PricingSettings,
): OrderItemSnapshot | null {
  const design = resolveDesign(selection);
  if (!design || !design.quote || !design.size) return null;
  if (design.garment.id !== selection.garmentId) return null; // garment not offered for this collection
  const { person, quote, organization, garment, ink, portraitInk } = design;
  const isSlogan = quote.type === 'organization-slogan';
  const portrait = person.portrait
    ? {
        light: person.portrait.light,
        dark: person.portrait.dark,
        mode: design.portraitInkMode,
      }
    : undefined;
  return {
    personId: person.id,
    quoteId: quote.id,
    garmentId: garment.id,
    size: design.size,
    qty,
    unitPriceCents: unitPriceCents(design.size, pricing),
    personName: person.displayName,
    collection: person.collection,
    ...(organization
      ? { organizationName: organization.name, greekLetters: organization.greekLetters, foundingYear: organization.foundingYear }
      : {}),
    quoteText: quote.text,
    quoteType: quote.type,
    ...(isSlogan && quote.label ? { quoteLabel: quote.label } : {}),
    attributionLine: isSlogan ? `Honoring founder ${person.displayName}` : person.displayName,
    sourceUrl: quote.sourceUrl,
    garmentName: garment.name,
    garmentHex: garment.hex,
    inkName: ink.name,
    inkHex: ink.hex,
    ...(portrait ? { portraitInkName: portraitInk.name, portraitInkHex: portraitInk.hex, portrait } : {}),
    ...(design.sleeves ? { sleeves: design.sleeves } : {}),
    collarLines: ['JUST VINTAGE', 'NOT FORGOTTEN', design.size],
  };
}
