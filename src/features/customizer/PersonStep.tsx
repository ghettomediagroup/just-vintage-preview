import { memo, useId, useMemo, useRef } from 'react';
import { collections, getOrganization, organizations, people } from '../../data/catalog';
import {
  DEFAULT_FILTERS,
  formatResultCount,
  searchPeople,
  type CollectionFilter,
  type OrganizationFilter,
  type PersonFilters,
} from '../../lib/search';
import { getOrderedQuoteOptions } from '../../lib/useDesignState';
import type { Person } from '../../types/catalog';
import { PersonThumb } from './PersonThumb';
import { StepHeader } from './StepHeader';

export interface PersonStepProps {
  headingId: string;
  selectedId?: string;
  filters: PersonFilters;
  onFiltersChange: (filters: PersonFilters) => void;
  /** Keep this stable (useCallback) so a choice re-renders only the two rows it changes. */
  onSelect: (personId: string) => void;
}

/** "Omega Psi Phi · ΩΨΦ" for founders, "Black History · Writer" otherwise. */
export function personContext(person: Person): string {
  const organization = getOrganization(person.organizationId);
  if (organization) return `${organization.name} · ${organization.greekLetters}`;
  const collection = collections.find((c) => c.id === person.collection);
  return [collection?.name, person.role].filter(Boolean).join(' · ');
}

/** The same context, with the Greek letters kept together as one unit. */
function PersonContext({ person }: { person: Person }) {
  const organization = getOrganization(person.organizationId);
  if (!organization) return <>{personContext(person)}</>;
  return (
    <>
      {organization.name}{' '}
      <span className="cz-greek" lang="el">
        {organization.greekLetters}
      </span>
    </>
  );
}

export interface QuoteAvailability {
  text: string;
  available: boolean;
}

const availabilityCache = new WeakMap<Person, QuoteAvailability>();

/** How many printable options a person has, in words. The catalog is static, so each answer is computed once. */
export function quoteAvailability(person: Person): QuoteAvailability {
  const cached = availabilityCache.get(person);
  if (cached) return cached;
  const { personal, slogans } = getOrderedQuoteOptions(person);
  let result: QuoteAvailability;
  if (personal.length > 0) {
    const quotes = `${personal.length} documented ${personal.length === 1 ? 'quote' : 'quotes'}`;
    result = { text: slogans.length > 0 ? `${quotes} and a slogan` : quotes, available: true };
  } else if (slogans.length > 0) {
    result = { text: 'Organization slogan only', available: true };
  } else {
    result = { text: 'No documented quote yet', available: false };
  }
  availabilityCache.set(person, result);
  return result;
}

const COLLECTION_OPTIONS: Array<{ value: CollectionFilter; label: string }> = [
  { value: 'all', label: 'All' },
  ...collections.map((c) => ({ value: c.id as CollectionFilter, label: c.name })),
];

interface PersonOptionProps {
  person: Person;
  inputId: string;
  groupName: string;
  checked: boolean;
  onSelect: (personId: string) => void;
}

/** One person radio. Memoized: choosing someone re-renders only the old and the new choice. */
const PersonOption = memo(function PersonOption({ person, inputId, groupName, checked, onSelect }: PersonOptionProps) {
  const availability = quoteAvailability(person);
  return (
    <li className="cz-person" data-testid={`person-option-${person.id}`}>
      <input
        id={inputId}
        className="cz-radio"
        type="radio"
        name={groupName}
        value={person.id}
        checked={checked}
        onChange={() => onSelect(person.id)}
      />
      <label htmlFor={inputId} className="cz-person__label">
        <PersonThumb person={person} />
        <span className="cz-person__text">
          <span className="cz-person__name">{person.displayName}</span>
          <span className="cz-person__meta">
            <PersonContext person={person} />
          </span>
          <span className={`cz-person__quotes${availability.available ? '' : ' is-empty'}`}>{availability.text}</span>
        </span>
      </label>
    </li>
  );
});

export function PersonStep({ headingId, selectedId, filters, onFiltersChange, onSelect }: PersonStepProps) {
  const uid = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const results = useMemo(() => searchPeople(people, filters), [filters]);
  const searchId = `${uid}-search`;
  const orgId = `${uid}-org`;
  const hasQuery = filters.query.trim() !== '';
  const filtered = hasQuery || filters.collection !== 'all';
  const clearLabel = hasQuery && filters.collection !== 'all' ? 'Clear all' : hasQuery ? 'Clear search' : 'Clear filters';
  const selected = people.find((p) => p.id === selectedId);
  const selectedHidden = selected && !results.includes(selected);

  /** The clear buttons disappear once used, so focus moves to the search field instead of being lost. */
  const resetFilters = () => {
    onFiltersChange(DEFAULT_FILTERS);
    searchRef.current?.focus();
  };

  return (
    <section className="cz-step" data-testid="step-person" aria-labelledby={headingId}>
      <StepHeader headingId={headingId} number={1} title="Choose a person" intro="Each design features exactly one person." />

      <div className="cz-filters">
        <div className="cz-field cz-field--search">
          <label className="cz-label" htmlFor={searchId}>
            Search by name or organization
          </label>
          <input
            ref={searchRef}
            id={searchId}
            className="cz-input"
            type="search"
            data-testid="person-search"
            value={filters.query}
            onChange={(event) => onFiltersChange({ ...filters, query: event.target.value })}
            placeholder="Try Baldwin or Omega"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
          />
        </div>

        <fieldset className="cz-segmented" data-testid="collection-filter">
          <legend className="cz-label">Collection</legend>
          <div className="cz-segmented__options">
            {COLLECTION_OPTIONS.map((option) => (
              <label key={option.value} className="cz-segmented__option">
                <input
                  type="radio"
                  name={`${uid}-collection`}
                  value={option.value}
                  checked={filters.collection === option.value}
                  onChange={() =>
                    onFiltersChange({
                      ...filters,
                      collection: option.value,
                      organization: option.value === 'divine-nine' ? filters.organization : 'all',
                    })
                  }
                />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {filters.collection === 'divine-nine' ? (
          <div className="cz-field">
            <label className="cz-label" htmlFor={orgId}>
              Organization
            </label>
            <select
              id={orgId}
              className="cz-select"
              data-testid="org-filter"
              value={filters.organization}
              onChange={(event) =>
                onFiltersChange({ ...filters, organization: event.target.value as OrganizationFilter })
              }
            >
              <option value="all">All nine organizations</option>
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name} ({org.greekLetters}, {org.foundingYear})
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      <div className="cz-results-bar">
        <p className="cz-count" data-testid="person-count" role="status" aria-live="polite" aria-atomic="true">
          {formatResultCount(results.length, people.length)}
        </p>
        {filtered ? (
          <button type="button" className="cz-textbtn" onClick={resetFilters}>
            {clearLabel}
          </button>
        ) : null}
      </div>

      {selectedHidden ? (
        <p className="cz-note">
          <strong>{selected.displayName}</strong> is selected but hidden by your search.
        </p>
      ) : null}

      {results.length === 0 ? (
        <div className="cz-noresults">
          <p>
            No one matches{filters.query.trim() ? <> “{filters.query.trim()}”</> : null}
            {filters.collection !== 'all' ? ' in this collection' : null}.
          </p>
          <button type="button" className="btn btn-quiet" onClick={resetFilters}>
            Show everyone
          </button>
        </div>
      ) : (
        <fieldset className="cz-people">
          <legend className="visually-hidden">Person for your design</legend>
          <ul className="cz-people__list" role="list">
            {results.map((person) => (
              <PersonOption
                key={person.id}
                person={person}
                inputId={`${uid}-person-${person.id}`}
                groupName={`${uid}-person`}
                checked={person.id === selectedId}
                onSelect={onSelect}
              />
            ))}
          </ul>
        </fieldset>
      )}
    </section>
  );
}
