/**
 * The quote step with several options: personal quotes and an excerpt (approved
 * line first), then the organization's slogan in its own group. The catalog is
 * mocked for one synthetic founder so this path is covered whatever research adds.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Person, Quote } from '../../src/types/catalog';

const founder: Person = {
  id: 'test-founder',
  displayName: 'Test Founder',
  collection: 'divine-nine',
  organizationId: 'omega-psi-phi',
  bio: '',
  defaultGarmentId: 'royal-purple',
  featuredQuoteId: 'test-founder-approved',
  mockupNote: 'The approved mockup prints slightly different wording.',
};

const source = { sourceUrl: 'https://example.org/source', sourceTitle: 'Example archive' };
const personal: Quote[] = [
  { id: 'test-founder-first', text: 'First documented words.', type: 'personal', personId: founder.id, ...source },
  {
    id: 'test-founder-excerpt',
    text: 'a fragment of a longer line',
    type: 'excerpt',
    personId: founder.id,
    context: 'The full sentence, for context. Archived copy: https://example.org/archive/full-sentence.',
    ...source,
  },
  { id: 'test-founder-approved', text: 'The line on the approved design.', type: 'personal', personId: founder.id, onApprovedDesign: true, ownerSupplied: true, ...source },
];
const slogans: Quote[] = [
  { id: 'test-motto', text: 'An official motto', type: 'organization-slogan', organizationId: 'omega-psi-phi', label: 'Omega Psi Phi motto', ...source },
];

vi.mock('../../src/data/catalog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/data/catalog')>();
  return {
    ...actual,
    getQuoteOptions: (person: Person) =>
      person.id === 'test-founder' ? { personal, slogans } : actual.getQuoteOptions(person),
  };
});

const { QuoteStep, defaultSloganOnlyNote } = await import('../../src/features/customizer/QuoteStep');
const { getOrderedQuoteOptions, withAutoQuote } = await import('../../src/lib/useDesignState');

afterEach(() => cleanup());

describe('QuoteStep with several options', () => {
  it('orders the approved line first and keeps slogans in a separate group', () => {
    const ordered = getOrderedQuoteOptions(founder);
    expect(ordered.personal.map((q) => q.id)).toEqual(['test-founder-approved', 'test-founder-first', 'test-founder-excerpt']);
    expect(ordered.slogans.map((q) => q.id)).toEqual(['test-motto']);
    // Several options: nothing is chosen for the shopper.
    expect(withAutoQuote({ personId: founder.id }).quoteId).toBeUndefined();
  });

  it('renders each option with its text, attribution, type label and an outside source link', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<QuoteStep headingId="h" person={founder} onSelect={onSelect} onChangePerson={() => {}} />);

    const personalGroup = screen.getByRole('group', { name: 'Quotes by Test Founder' });
    const options = within(personalGroup).getAllByTestId(/^quote-option-/);
    expect(options.map((o) => o.dataset.testid)).toEqual([
      'quote-option-test-founder-approved',
      'quote-option-test-founder-first',
      'quote-option-test-founder-excerpt',
    ]);
    const approved = options[0]!;
    expect(approved).toHaveTextContent('On the approved design');
    expect(approved).toHaveTextContent('Personal quote');
    expect(approved).toHaveTextContent('not yet independently confirmed');
    expect(options[2]).toHaveTextContent('Excerpt');
    expect(within(options[2]!).getByText(/The full sentence, for context\./)).toBeInTheDocument();
    // A web address in the context becomes a named source link, outside the radio's label.
    const archived = within(options[2]!).getByRole('link', { name: /example\.org/ });
    expect(archived).toHaveAttribute('href', 'https://example.org/archive/full-sentence');
    expect(archived.closest('label')).toBeNull();
    expect(options[2]).not.toHaveTextContent('https://example.org');

    for (const option of options) {
      expect(option).toHaveTextContent('Test Founder');
      const link = within(option).getByRole('link', { name: /Example archive/ });
      expect(link.closest('label')).toBeNull();
      expect(link).toHaveAttribute('target', '_blank');
    }

    const sloganGroup = screen.getByRole('group', { name: 'Organization slogan (not a personal quote)' });
    const motto = within(sloganGroup).getByTestId('quote-option-test-motto');
    expect(motto).toHaveTextContent('Omega Psi Phi motto');
    expect(motto).toHaveTextContent('Honoring founder Test Founder');

    expect(screen.queryByText(/only documented option/)).not.toBeInTheDocument();
    // This founder has personal quotes, so the "no personal quote" note is not shown.
    expect(screen.queryByTestId('quote-no-personal')).not.toBeInTheDocument();
    expect(screen.getByText(founder.mockupNote!)).toBeInTheDocument();
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked();

    // One radio group across both fieldsets, so a single choice is possible.
    const names = new Set(screen.getAllByRole('radio').map((r) => (r as HTMLInputElement).name));
    expect(names.size).toBe(1);

    await user.click(within(motto).getByRole('radio'));
    expect(onSelect).toHaveBeenCalledWith('test-motto');
    await user.click(within(approved).getByRole('link', { name: /Example archive/ }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});

describe('QuoteStep for a founder with only the organization line', () => {
  const sloganOnly: Person = {
    id: 'test-slogan-founder',
    displayName: 'Slogan Founder',
    collection: 'divine-nine',
    organizationId: 'omega-psi-phi',
    bio: '',
    defaultGarmentId: 'royal-purple',
  };

  it('explains, above the slogan group, that no personal quote is documented, without attributing the slogan', () => {
    render(<QuoteStep headingId="h" person={sloganOnly} onSelect={() => {}} onChangePerson={() => {}} />);
    const note = screen.getByTestId('quote-no-personal');
    expect(note).toHaveTextContent(defaultSloganOnlyNote(sloganOnly));
    expect(note).toHaveTextContent('never presented as words spoken by Slogan Founder');
    const group = screen.getByRole('group', { name: 'Organization slogan (not a personal quote)' });
    expect(note.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId('quote-empty')).not.toBeInTheDocument();
  });
});
