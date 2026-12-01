import { describe, expect, it } from 'vitest';
import { getOrganization, people } from '../../src/data/catalog';
import {
  DEFAULT_FILTERS,
  formatResultCount,
  normalizeForSearch,
  personMatchesQuery,
  queryTokens,
  searchPeople,
  type PersonFilters,
} from '../../src/lib/search';
import type { Person } from '../../src/types/catalog';

function person(id: string, displayName: string, extra: Partial<Person> = {}): Person {
  return { id, displayName, collection: 'black-history', bio: '', defaultGarmentId: 'sand', ...extra };
}

// Synthetic people keep these tests independent of how the real catalog grows.
const sample: Person[] = [
  person('zora', 'Zora Neale Hurston'),
  person('webdb', 'W. E. B. Du Bois'),
  person('celia', 'Célia Cruz'),
  person('ann', 'Ann O’Neal'),
  person('omega-one', 'Ernest Everett Just', { collection: 'divine-nine', organizationId: 'omega-psi-phi' }),
  person('aka-one', 'Ethel Hedgeman Lyle', { collection: 'divine-nine', organizationId: 'alpha-kappa-alpha' }),
  person('love', 'Edgar Amos Love', { collection: 'divine-nine', organizationId: 'omega-psi-phi' }),
  person('lovely', 'Lovelace Example'),
];

const filters = (patch: Partial<PersonFilters>): PersonFilters => ({ ...DEFAULT_FILTERS, ...patch });
const ids = (list: Person[]) => list.map((p) => p.id);

describe('normalizeForSearch', () => {
  it('lowercases, strips accents and punctuation, and collapses spaces', () => {
    expect(normalizeForSearch('  Célia   CRUZ ')).toBe('celia cruz');
    expect(normalizeForSearch('W. E. B. Du Bois')).toBe('w e b du bois');
    expect(normalizeForSearch('Ann O’Neal')).toBe('ann oneal');
    expect(normalizeForSearch('ΩΨΦ')).toBe('ωψφ');
    expect(queryTokens('  ...  ')).toEqual([]);
  });
});

describe('personMatchesQuery', () => {
  it('is case and accent insensitive in both directions', () => {
    expect(personMatchesQuery(sample[2]!, 'celia')).toBe(true);
    expect(personMatchesQuery(sample[2]!, 'CÉLIA')).toBe(true);
    expect(personMatchesQuery(sample[0]!, 'HÚRSTON')).toBe(true);
  });

  it('ignores punctuation and spacing inside names', () => {
    expect(personMatchesQuery(sample[1]!, 'web du bois')).toBe(true);
    expect(personMatchesQuery(sample[1]!, 'W.E.B.')).toBe(true);
    expect(personMatchesQuery(sample[3]!, "o'neal")).toBe(true);
  });

  it('matches organization names, legal names and Greek letters', () => {
    expect(personMatchesQuery(sample[4]!, 'omega')).toBe(true);
    expect(personMatchesQuery(sample[4]!, 'Omega Psi Phi')).toBe(true);
    expect(personMatchesQuery(sample[4]!, 'ΩΨΦ')).toBe(true);
    expect(personMatchesQuery(sample[5]!, 'sorority')).toBe(true);
    expect(personMatchesQuery(sample[0]!, 'omega')).toBe(false);
  });

  it('requires every word to match', () => {
    expect(personMatchesQuery(sample[0]!, 'zora hurston')).toBe(true);
    expect(personMatchesQuery(sample[0]!, 'zora baldwin')).toBe(false);
    expect(personMatchesQuery(sample[0]!, '')).toBe(true);
  });
});

describe('searchPeople', () => {
  it('filters by collection and only applies the organization filter for Divine Nine', () => {
    expect(ids(searchPeople(sample, filters({ collection: 'black-history' })))).toEqual(['zora', 'webdb', 'celia', 'ann', 'lovely']);
    expect(ids(searchPeople(sample, filters({ collection: 'divine-nine' })))).toEqual(['omega-one', 'aka-one', 'love']);
    expect(ids(searchPeople(sample, filters({ collection: 'divine-nine', organization: 'omega-psi-phi' })))).toEqual([
      'omega-one',
      'love',
    ]);
    // An organization left over from the Divine Nine filter does not hide anyone under "All".
    expect(searchPeople(sample, filters({ collection: 'all', organization: 'omega-psi-phi' }))).toHaveLength(sample.length);
  });

  it('combines the query with the filters', () => {
    expect(ids(searchPeople(sample, filters({ query: 'e', collection: 'divine-nine', organization: 'alpha-kappa-alpha' })))).toEqual([
      'aka-one',
    ]);
    expect(searchPeople(sample, filters({ query: 'zora', collection: 'divine-nine' }))).toEqual([]);
  });

  it('puts names that start with the query first, then keeps catalog order', () => {
    expect(ids(searchPeople(sample, filters({ query: 'love' })))).toEqual(['lovely', 'love']);
    expect(ids(searchPeople(sample, filters({ query: 'ed' })))[0]).toBe('love');
  });

  it('finds every Omega Psi Phi founder in the real catalog by organization name', () => {
    const omega = people.filter((p) => p.organizationId === 'omega-psi-phi');
    expect(omega.length).toBeGreaterThan(0);
    const found = searchPeople(people, filters({ query: 'omega' }));
    for (const founder of omega) expect(found).toContain(founder);
    expect(found.every((p) => p.organizationId === 'omega-psi-phi' || /omega/i.test(p.displayName))).toBe(true);
    expect(getOrganization('omega-psi-phi')?.name).toBe('Omega Psi Phi');
  });
});

describe('formatResultCount', () => {
  it('reads like the spec', () => {
    expect(formatResultCount(12, 138)).toBe('Showing 12 of 138 people');
    expect(formatResultCount(1, 1)).toBe('Showing 1 of 1 person');
    expect(formatResultCount(0, 60)).toBe('Showing 0 of 60 people');
  });
});
