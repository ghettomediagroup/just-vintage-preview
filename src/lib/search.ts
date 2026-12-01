/**
 * People search for the customizer's first step.
 *
 * Matching is case and accent insensitive and ignores punctuation, so
 * "web du bois" finds "W. E. B. Du Bois" and "omega" finds every Omega Psi Phi
 * founder. A person matches when every word of the query appears in their name
 * or in their organization's name, legal name or Greek letters.
 */
import type { CollectionId, OrganizationId, Person } from '../types/catalog';
import { getOrganization } from '../data/catalog';

export type CollectionFilter = 'all' | CollectionId;
export type OrganizationFilter = 'all' | OrganizationId;

export interface PersonFilters {
  query: string;
  collection: CollectionFilter;
  /** Only applied when `collection` is 'divine-nine'. */
  organization: OrganizationFilter;
}

export const DEFAULT_FILTERS: PersonFilters = { query: '', collection: 'all', organization: 'all' };

/**
 * Lowercases, strips accents (é -> e, also Greek tonos), turns punctuation
 * into spaces and collapses whitespace.
 */
export function normalizeForSearch(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Query words, normalized. An empty or punctuation-only query has no words. */
export function queryTokens(query: string): string[] {
  const normalized = normalizeForSearch(query);
  return normalized ? normalized.split(' ') : [];
}

interface SearchEntry {
  /** Normalized name words joined by spaces. */
  name: string;
  /** Name without spaces, so "web" matches "W. E. B.". */
  nameCompact: string;
  /** Everything searchable without spaces (name plus organization fields). */
  allCompact: string;
}

const entryCache = new WeakMap<Person, SearchEntry>();

function entryFor(person: Person): SearchEntry {
  const cached = entryCache.get(person);
  if (cached) return cached;
  const org = getOrganization(person.organizationId);
  const name = normalizeForSearch(person.displayName);
  const orgText = org ? normalizeForSearch(`${org.name} ${org.legalName} ${org.greekLetters}`) : '';
  const entry: SearchEntry = {
    name,
    nameCompact: name.replace(/ /g, ''),
    allCompact: `${name} ${orgText}`.replace(/ /g, ''),
  };
  entryCache.set(person, entry);
  return entry;
}

/** True when every query word appears in the person's name or organization. */
export function personMatchesQuery(person: Person, query: string): boolean {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return true;
  const { allCompact } = entryFor(person);
  return tokens.every((token) => allCompact.includes(token));
}

/**
 * Lower is better: 0 when the name starts with the query, 1 when a name word
 * starts with the first query word, 2 for any other name match, 3 when only
 * the organization matched.
 */
function relevance(person: Person, tokens: string[]): number {
  const { name, nameCompact } = entryFor(person);
  const joined = tokens.join(' ');
  if (name.startsWith(joined) || nameCompact.startsWith(tokens.join(''))) return 0;
  const first = tokens[0]!;
  if (name.split(' ').some((word) => word.startsWith(first))) return 1;
  if (tokens.every((token) => nameCompact.includes(token))) return 2;
  return 3;
}

export function matchesFilters(person: Person, filters: PersonFilters): boolean {
  if (filters.collection !== 'all' && person.collection !== filters.collection) return false;
  if (
    filters.collection === 'divine-nine' &&
    filters.organization !== 'all' &&
    person.organizationId !== filters.organization
  ) {
    return false;
  }
  return personMatchesQuery(person, filters.query);
}

/**
 * Filters people by collection, organization and query. With a query, the best
 * name matches come first; ties keep catalog order.
 */
export function searchPeople(list: readonly Person[], filters: PersonFilters): Person[] {
  const matches = list.filter((person) => matchesFilters(person, filters));
  const tokens = queryTokens(filters.query);
  if (tokens.length === 0) return matches;
  return matches
    .map((person, index) => ({ person, index, score: relevance(person, tokens) }))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.person);
}

/** "Showing 12 of 138 people" (singular aware). */
export function formatResultCount(shown: number, total: number): string {
  const noun = total === 1 ? 'person' : 'people';
  return `Showing ${shown} of ${total} ${noun}`;
}
