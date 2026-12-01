/**
 * Plain-text design summary and share helpers.
 *
 * The summary is what a shopper copies or shares, so its format is fixed
 * (see SPEC.md section 8). Organization slogans are never attributed to the
 * person: the summary names them as the featured founder and spells out that
 * the line is an organization slogan.
 */
import type { DesignSelection, DraftSelection, ResolvedDesign } from '../types/catalog';
import { getCollection, getQuoteTypeLabel } from '../data/catalog';
import { buildShareUrl } from './designUrl';

export const SUMMARY_TITLE = 'Just Vintage, Not Forgotten: custom T-shirt design';
export const COLLAR_LINES = ['JUST VINTAGE', 'NOT FORGOTTEN'] as const;
const NOT_CHOSEN = 'Not chosen yet';

/** The selection a resolved design stands for, with the garment actually shown. */
export function selectionFromDesign(design: ResolvedDesign): DraftSelection {
  const selection: DraftSelection = { personId: design.person.id, garmentId: design.garment.id };
  if (design.quote) selection.quoteId = design.quote.id;
  if (design.size) selection.size = design.size;
  return selection;
}

/** A complete selection, ready to save, or null while a quote or size is missing. */
export function completeSelection(design: ResolvedDesign | null): DesignSelection | null {
  if (!design || !design.quote || !design.size) return null;
  return { personId: design.person.id, quoteId: design.quote.id, garmentId: design.garment.id, size: design.size };
}

/** Absolute link that reopens this design in the customizer on any device. */
export function buildDesignShareUrl(design: ResolvedDesign, origin?: string): string {
  const selection = selectionFromDesign(design);
  return origin === undefined ? buildShareUrl(selection) : buildShareUrl(selection, origin);
}

export interface SummaryOptions {
  /** Origin for the design link. Defaults to the current page origin. */
  origin?: string;
  /** Use this link instead of building one. */
  shareUrl?: string;
}

/**
 * Builds the copyable summary, for example:
 *
 * Just Vintage, Not Forgotten: custom T-shirt design
 * Collection: Divine Nine Founders
 * Organization: Omega Psi Phi (ΩΨΦ, founded 1911)
 * Person: Edgar Amos Love
 * Quote: "I want Omega to be a shining light among all the fraternities among us."
 * Quote type: Personal quote
 * Source: https://...
 * Garment color: Royal Purple
 * Size: XL
 * Ink: Old Gold
 * Wearer's right sleeve: 1911
 * Wearer's left sleeve: ΩΨΦ
 * Inside collar: JUST VINTAGE / NOT FORGOTTEN / XL
 * Design link: https://...
 */
export function buildDesignSummary(design: ResolvedDesign, options: SummaryOptions = {}): string {
  const { person, quote, organization, garment, ink, size, sleeves } = design;
  const isSlogan = quote?.type === 'organization-slogan';
  const lines: string[] = [SUMMARY_TITLE, `Collection: ${getCollection(person.collection).name}`];

  if (organization) {
    lines.push(`Organization: ${organization.name} (${organization.greekLetters}, founded ${organization.foundingYear})`);
  }
  lines.push(isSlogan ? `Featured founder: ${person.displayName}` : `Person: ${person.displayName}`);

  if (quote) {
    lines.push(`Quote: "${quote.text}"`);
    lines.push(
      isSlogan
        ? `Quote type: ${getQuoteTypeLabel(quote)} (organization slogan, not a personal quote)`
        : `Quote type: ${getQuoteTypeLabel(quote)}`,
    );
    lines.push(`Source: ${quote.sourceUrl}`);
  } else {
    lines.push(`Quote: ${NOT_CHOSEN}`);
  }

  lines.push(`Garment color: ${garment.name}`);
  lines.push(`Size: ${size ?? NOT_CHOSEN}`);
  lines.push(`Ink: ${ink.name}`);

  if (sleeves) {
    lines.push(`Wearer's right sleeve: ${sleeves.wearerRight}`);
    lines.push(`Wearer's left sleeve: ${sleeves.wearerLeft}`);
  } else {
    lines.push('Sleeves: Plain (no sleeve print)');
  }

  lines.push(`Inside collar: ${COLLAR_LINES.join(' / ')} / ${size ?? 'size not chosen'}`);
  lines.push(`Design link: ${options.shareUrl ?? buildDesignShareUrl(design, options.origin)}`);
  return lines.join('\n');
}

/** Short line for the Web Share sheet. Slogans name the founder as featured, never as the author. */
export function buildShareText(design: ResolvedDesign): string {
  const { person, quote } = design;
  if (quote?.type === 'organization-slogan') {
    return `My Just Vintage, Not Forgotten tee: the ${getQuoteTypeLabel(quote)}, honoring founder ${person.displayName}.`;
  }
  if (quote) return `My Just Vintage, Not Forgotten tee: “${quote.text}” ${person.displayName}`;
  return `My Just Vintage, Not Forgotten tee featuring ${person.displayName}.`;
}

/** Words before the founder's name under an organization slogan (SPEC rule 2): the founder is honored, never the author. */
export const SLOGAN_CREDIT_PREFIX = 'Honoring founder';

/** How the attribution reads for a quote: the person, or "Honoring founder ..." for slogans. */
export function attributionFor(design: Pick<ResolvedDesign, 'person' | 'quote'>): string {
  return design.quote?.type === 'organization-slogan'
    ? `${SLOGAN_CREDIT_PREFIX} ${design.person.displayName}`
    : design.person.displayName;
}
