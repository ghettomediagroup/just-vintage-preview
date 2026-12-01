/**
 * Small presentation helpers over the catalog. They only format what the
 * catalog already says; they never add facts of their own.
 */
import {
  getCollage,
  getCollection,
  getOrganization,
  getQuote,
  getQuoteOptions,
  isQuoteCompatible,
} from '../data/catalog';
import type { Collage, Organization, Person, Quote } from '../types/catalog';

/**
 * Reserved size for the approved mockup crops in public/mockups. The crops are
 * 600 wide and 529 to 549 tall depending on the collage, so frames use this
 * ratio with object-fit: cover (at most a few pixels are trimmed) and the page
 * never shifts when an image arrives.
 */
export const MOCKUP_SIZE = { width: 600, height: 540 } as const;

/**
 * Reserved size for the inside-collar crops in public/collar (900 wide; the
 * Black History crops are 900 by 289). Frames use this ratio with object-fit: cover.
 */
export const COLLAR_SIZE = { width: 900, height: 289 } as const;

export function personPath(personId: string): string {
  return `/people/${encodeURIComponent(personId)}`;
}

export function collageAnchorId(collageId: string): string {
  return `collage-${collageId}`;
}

export function organizationAnchorId(organizationId: string): string {
  return `org-${organizationId}`;
}

/** Link to a collage section on its collection page. */
export function collagePath(collage: Collage): string {
  return `${getCollection(collage.collection).path}#${collageAnchorId(collage.id)}`;
}

/** "1924–1987", "Born 1944", "Died 1913", or undefined when the catalog has no years. */
export function lifeYears(person: Person): string | undefined {
  const { born, died } = person;
  if (born && died) return `${born}–${died}`;
  if (born) return `Born ${born}`;
  if (died) return `Died ${died}`;
  return undefined;
}

/**
 * The line a product page and its cards show for a person: the approved featured quote
 * when it is valid, otherwise the first personal quote, otherwise the first organization
 * slogan the person may carry (a founder with no documented personal quote). This is the
 * first option the customizer lists, so the product page and the customizer show the same shirt.
 */
export function getFeaturedQuote(person: Person): Quote | undefined {
  const featured = getQuote(person.featuredQuoteId);
  if (featured && isQuoteCompatible(person, featured)) return featured;
  const { personal, slogans } = getQuoteOptions(person);
  return personal[0] ?? slogans[0];
}

/** The tag beside a quote that belongs to the person's approved design, or null for any other quote. */
export function approvedDesignFlag(quote: Quote, person: Person): string | null {
  // A slogan can be on another founder's approved design, so only this person's own featured line is flagged.
  if (!quote.onApprovedDesign || quote.id !== person.featuredQuoteId) return null;
  // A mockup note means the mockup prints different words, so this is the documented version of its line.
  return person.mockupNote ? 'Documented version of the approved design’s line' : 'On the approved design';
}

export function getPersonOrganization(person: Person): Organization | undefined {
  return getOrganization(person.organizationId);
}

/** The approved collage a person's mockup comes from. */
export function getMockupCollage(person: Person): Collage | undefined {
  return person.mockup ? getCollage(person.mockup.collageId) : undefined;
}

/** "home.nps.gov" from "https://home.nps.gov/till/...", without a leading "www.". */
export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Spelled-out small numbers for headings ("Eight approved collages"). */
export function numberWord(count: number): string {
  const words = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
  return words[count] ?? String(count);
}

/** Wraps quote text in typographic quotation marks for display. */
export function quoted(text: string): string {
  return `“${text}”`;
}
