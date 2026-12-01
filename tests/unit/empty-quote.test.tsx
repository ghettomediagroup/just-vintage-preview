/**
 * The "no documented quote" state (SPEC section 5: test ID quote-empty, Next blocked).
 * Every person in today's catalog has something to print, so a synthetic person with
 * no quotes is added through a catalog mock. That keeps this path covered whatever
 * research adds or removes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { Person } from '../../src/types/catalog';

const { quiet } = vi.hoisted(() => ({
  quiet: {
    id: 'test-quiet-person',
    displayName: 'Test Quiet Person',
    collection: 'black-history',
    bio: 'A synthetic person used only by this test.',
    defaultGarmentId: 'sand',
    noQuoteNote: 'Test note: nothing documented for this person yet.',
  } satisfies Person as Person,
}));

vi.mock('../../src/data/catalog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/data/catalog')>();
  return {
    ...actual,
    people: [...actual.people, quiet],
    getPerson: (id: string | undefined) => (id === quiet.id ? quiet : actual.getPerson(id)),
    getQuoteOptions: (person: Person) => (person.id === quiet.id ? { personal: [], slogans: [] } : actual.getQuoteOptions(person)),
  };
});

const { DesignPage } = await import('../../src/features/customizer/DesignPage');
const { QuoteStep } = await import('../../src/features/customizer/QuoteStep');
const { PersonPage } = await import('../../src/pages/PersonPage');
const { getStepHint, initialStep, choosePerson, getSelectableQuotes } = await import('../../src/lib/useDesignState');
const { quoteAvailability } = await import('../../src/features/customizer/PersonStep');
const { __resetStorageForTests } = await import('../../src/lib/storage');

function renderAt(url: string) {
  const router = createMemoryRouter(
    [
      { path: '/design', element: <DesignPage /> },
      { path: '/people/:personId', element: <PersonPage /> },
    ],
    { initialEntries: [url] },
  );
  render(<RouterProvider router={router} />);
  return { router, params: () => new URLSearchParams(router.state.location.search) };
}

beforeEach(() => {
  window.localStorage.clear();
  __resetStorageForTests();
});

afterEach(() => cleanup());

describe('a person with no documented quote', () => {
  it('has no options, so nothing is chosen for the shopper and the quote step explains why', () => {
    expect.hasAssertions();
    expect(getSelectableQuotes(quiet)).toEqual([]);
    expect(choosePerson({}, quiet.id)).toEqual({ personId: quiet.id });
    expect(initialStep({ personId: quiet.id })).toBe('quote');
    expect(getStepHint('quote', { personId: quiet.id })).toBe('No documented quote yet. Choose another person.');
    expect(quoteAvailability(quiet)).toEqual({ text: 'No documented quote yet', available: false });
  });

  it('shows the empty state in the quote step, with the person’s note and a way back', async () => {
    expect.hasAssertions();
    const user = userEvent.setup();
    const onChangePerson = vi.fn();
    render(<QuoteStep headingId="h" person={quiet} onSelect={() => {}} onChangePerson={onChangePerson} />);
    const empty = screen.getByTestId('quote-empty');
    expect(within(empty).getByRole('heading', { name: 'No documented quote yet' })).toBeInTheDocument();
    expect(empty).toHaveTextContent(quiet.noQuoteNote!);
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    await user.click(within(empty).getByRole('button', { name: 'Choose another person' }));
    expect(onChangePerson).toHaveBeenCalledTimes(1);
  });

  it('blocks Next in the customizer, keeps the quote out of the URL and returns to the person step', async () => {
    expect.hasAssertions();
    const user = userEvent.setup();
    const { params } = renderAt(`/design?person=${quiet.id}&quote=edgar-amos-love-shining-light`);
    expect(screen.getByTestId('step-quote')).toBeInTheDocument();
    const empty = screen.getByTestId('quote-empty');
    expect(empty).toHaveTextContent(quiet.noQuoteNote!);

    const next = screen.getByRole('button', { name: /^Next/ });
    expect(next).toHaveAttribute('aria-disabled', 'true');
    await user.click(next);
    expect(screen.getByTestId('save-status')).toHaveTextContent('No documented quote yet. Choose another person.');
    expect(screen.getByTestId('step-quote')).toBeInTheDocument();
    await waitFor(() => expect(params().get('person')).toBe(quiet.id));
    expect(params().get('quote')).toBeNull();

    await user.click(within(empty).getByRole('button', { name: 'Choose another person' }));
    expect(screen.getByTestId('step-person')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: /Choose a person/ })).toHaveFocus();
  });

  it('says so on the product page instead of listing quotes', async () => {
    expect.hasAssertions();
    renderAt(`/people/${quiet.id}`);
    expect(await screen.findByRole('heading', { level: 1, name: quiet.displayName })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'No quote to choose yet' })).toBeInTheDocument();
    expect(screen.getByText(quiet.noQuoteNote!)).toBeInTheDocument();
  });
});
