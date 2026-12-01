/**
 * Typed access to the static catalog. All catalog content lives in ./catalog/*.json
 * so it can be edited without touching UI code. UI code must read the catalog
 * through these helpers rather than importing the JSON directly.
 */
import type {
  Collage,
  CollectionId,
  CollectionInfo,
  Garment,
  Ink,
  Organization,
  OrganizationId,
  Person,
  Quote,
  Size,
  SizeId,
} from '../types/catalog';

import { assetSrcSet, assetUrl } from '../lib/basePath';
import organizationsJson from './catalog/organizations.json';
import peopleJson from './catalog/people.json';
import quotesJson from './catalog/quotes.json';
import garmentsJson from './catalog/garments.json';
import inksJson from './catalog/inks.json';
import sizesJson from './catalog/sizes.json';
import collagesJson from './catalog/collages.json';
import collectionsJson from './catalog/collections.json';

// Public asset paths in the JSON are root-absolute ("/mockups/x.webp"). Prefix them once with the
// deploy base so the site also works from a subfolder (for example GitHub Pages).
function withPersonAssets(person: Person): Person {
  if (!person.mockup && !person.portrait) return person;
  return {
    ...person,
    ...(person.mockup ? { mockup: { ...person.mockup, image: assetUrl(person.mockup.image) } } : {}),
    ...(person.portrait
      ? { portrait: { ...person.portrait, light: assetUrl(person.portrait.light), dark: assetUrl(person.portrait.dark) } }
      : {}),
  };
}

function withCollageAssets(collage: Collage): Collage {
  return {
    ...collage,
    image: { ...collage.image, src: assetUrl(collage.image.src), srcSet: assetSrcSet(collage.image.srcSet) },
    ...(collage.collarImage ? { collarImage: assetUrl(collage.collarImage) } : {}),
  };
}

export const organizations = organizationsJson as unknown as Organization[];
export const people = (peopleJson as unknown as Person[]).map(withPersonAssets);
export const quotes = quotesJson as unknown as Quote[];
export const garments = garmentsJson as unknown as Garment[];
export const inks = inksJson as unknown as Ink[];
export const sizes = sizesJson as unknown as Size[];
export const collages = (collagesJson as unknown as Collage[]).map(withCollageAssets);
export const collections = collectionsJson as unknown as CollectionInfo[];

function indexById<T extends { id: string }>(items: T[]): Map<string, T> {
  return new Map(items.map((item) => [item.id, item]));
}

const organizationIndex = indexById(organizations);
const personIndex = indexById(people);
const quoteIndex = indexById(quotes);
const garmentIndex = indexById(garments);
const inkIndex = indexById(inks);
const collageIndex = indexById(collages);
const collectionIndex = indexById(collections);

export function getOrganization(id: string | undefined): Organization | undefined {
  return id ? organizationIndex.get(id) : undefined;
}

export function getPerson(id: string | undefined): Person | undefined {
  return id ? personIndex.get(id) : undefined;
}

export function getQuote(id: string | undefined): Quote | undefined {
  return id ? quoteIndex.get(id) : undefined;
}

export function getGarment(id: string | undefined): Garment | undefined {
  return id ? garmentIndex.get(id) : undefined;
}

export function getInk(id: string | undefined): Ink | undefined {
  return id ? inkIndex.get(id) : undefined;
}

export function getCollage(id: string | undefined): Collage | undefined {
  return id ? collageIndex.get(id) : undefined;
}

export function getCollection(id: CollectionId): CollectionInfo {
  const info = collectionIndex.get(id);
  if (!info) throw new Error(`Unknown collection: ${id}`);
  return info;
}

export function isSizeId(value: unknown): value is SizeId {
  return typeof value === 'string' && sizes.some((s) => s.id === value);
}

export function getPeopleByCollection(collection: CollectionId): Person[] {
  return people.filter((p) => p.collection === collection);
}

/** Founders of one Divine Nine organization, in catalog order. */
export function getFounders(organizationId: OrganizationId): Person[] {
  return people.filter((p) => p.organizationId === organizationId);
}

/** Collages a person appears on (usually exactly one). */
export function getCollagesForPerson(personId: string): Collage[] {
  return collages.filter((c) => c.personIds.includes(personId));
}

/** Organization slogans, which may be offered to that organization's founders, clearly labeled. */
export function getOrganizationSlogans(organizationId: OrganizationId | undefined): Quote[] {
  if (!organizationId) return [];
  return quotes.filter((q) => q.type === 'organization-slogan' && q.organizationId === organizationId);
}

/** Quotes that are personally attributable to this person (personal quotes and excerpts). */
export function getPersonalQuotes(personId: string): Quote[] {
  return quotes.filter((q) => q.type !== 'organization-slogan' && q.personId === personId);
}

export interface QuoteOptions {
  /** Personal quotes and excerpts by this person. */
  personal: Quote[];
  /** Explicitly labeled organization slogans (Divine Nine founders only). Never attributed to the person. */
  slogans: Quote[];
}

/**
 * Everything a shopper may select for this person, grouped so slogans are never mixed with personal quotes.
 * As the owner's brief describes, an organization slogan is a fallback: a founder is offered it only when
 * no documented personal quote exists for them, or when their approved design itself prints the slogan
 * (their featured quote).
 */
export function getQuoteOptions(person: Person): QuoteOptions {
  const personal = getPersonalQuotes(person.id);
  const slogans = getOrganizationSlogans(person.organizationId).filter(
    (slogan) => personal.length === 0 || slogan.id === person.featuredQuoteId,
  );
  return { personal, slogans };
}

/** True when the quote can be printed on this person's design (it is one of their options). */
export function isQuoteCompatible(person: Person, quote: Quote): boolean {
  if (quote.type === 'organization-slogan') {
    return getQuoteOptions(person).slogans.some((slogan) => slogan.id === quote.id);
  }
  return quote.personId === person.id;
}

export function getGarmentsForCollection(collection: CollectionId): Garment[] {
  return garments.filter((g) => g.collections.includes(collection));
}

export function isGarmentAvailable(garmentId: string | undefined, collection: CollectionId): boolean {
  const garment = getGarment(garmentId);
  return Boolean(garment && garment.collections.includes(collection));
}

/** Human label for a quote's type, used in pickers, product pages and summaries. */
export function getQuoteTypeLabel(quote: Quote): string {
  switch (quote.type) {
    case 'personal':
      return 'Personal quote';
    case 'excerpt':
      return 'Excerpt';
    case 'organization-slogan':
      return quote.label ?? 'Organization slogan';
  }
}
