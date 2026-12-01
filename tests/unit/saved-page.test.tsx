import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { getQuote } from '../../src/data/catalog';
import { SavedPage } from '../../src/features/customizer/SavedPage';
import { buildDesignPath } from '../../src/lib/designUrl';
import { SAVED_KEY, __resetStorageForTests, listSavedDesigns, saveDesign } from '../../src/lib/storage';
import type { SavedDesign } from '../../src/types/catalog';

function renderSaved() {
  const router = createMemoryRouter(
    [
      { path: '/saved', element: <SavedPage /> },
      { path: '/design', element: <p>Customizer</p> },
    ],
    { initialEntries: ['/saved'] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const edgar = { personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', garmentId: 'royal-purple', size: 'XL' as const };
const slogan = { personId: 'mary-lou-allison-gardner-little', quoteId: 'sigma-gamma-rho-slogan', garmentId: 'royal-blue', size: 'M' as const };

beforeEach(() => {
  window.localStorage.clear();
  __resetStorageForTests();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SavedPage', () => {
  it('shows an empty state that links to the customizer', () => {
    renderSaved();
    expect(screen.queryByTestId('saved-list')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'No saved designs yet' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Design your shirt' })).toHaveAttribute('href', '/design');
  });

  it('lists each design with its person, quote, color, size, date and an Open link', () => {
    const { design } = saveDesign(edgar);
    const { design: sloganDesign } = saveDesign(slogan);
    renderSaved();

    const list = screen.getByTestId('saved-list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);

    const item = screen.getByTestId(`saved-item-${design.id}`);
    expect(within(item).getByRole('heading', { name: 'Edgar Amos Love' })).toBeInTheDocument();
    expect(item).toHaveTextContent(getQuote(edgar.quoteId)!.text);
    expect(item).toHaveTextContent('Royal Purple');
    expect(item).toHaveTextContent('XL');
    expect(within(item).getByText(/2026|\d{4}/, { selector: 'time' })).toHaveAttribute('dateTime', design.updatedAt);
    expect(within(item).getByTestId('shirt-front')).toBeInTheDocument();
    expect(screen.getByTestId(`saved-open-${design.id}`)).toHaveAttribute(
      'href',
      buildDesignPath(edgar, { savedId: design.id }),
    );

    // Slogans keep their label and honor the founder.
    const sloganItem = screen.getByTestId(`saved-item-${sloganDesign.id}`);
    expect(sloganItem).toHaveTextContent('Sigma Gamma Rho slogan');
    expect(sloganItem).toHaveTextContent('Honoring founder Mary Lou Allison Gardner Little');
  });

  it('deletes with an undo that puts the design back', async () => {
    const user = userEvent.setup();
    const { design } = saveDesign(edgar);
    renderSaved();

    await user.click(screen.getByTestId(`saved-delete-${design.id}`));
    expect(screen.queryByTestId(`saved-item-${design.id}`)).not.toBeInTheDocument();
    expect(listSavedDesigns()).toHaveLength(0);
    expect(screen.getByTestId('saved-status')).toHaveTextContent('Deleted the Edgar Amos Love design.');
    const undo = screen.getByRole('button', { name: 'Undo delete' });
    await waitFor(() => expect(undo).toHaveFocus());

    await user.click(undo);
    expect(screen.getByTestId(`saved-item-${design.id}`)).toBeInTheDocument();
    expect(listSavedDesigns()[0]).toEqual(design);
    expect(screen.getByTestId('saved-status')).toHaveTextContent('Restored the Edgar Amos Love design.');
    expect(screen.queryByRole('button', { name: 'Undo delete' })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId(`saved-open-${design.id}`)).toHaveFocus());
  });

  it('copies a saved design summary', async () => {
    const user = userEvent.setup();
    const { design } = saveDesign(edgar);
    renderSaved();
    const item = screen.getByTestId(`saved-item-${design.id}`);
    await user.click(within(item).getByRole('button', { name: /Copy summary/ }));
    expect(screen.getByTestId('saved-status')).toHaveTextContent('Summary copied');
    const text = await navigator.clipboard.readText();
    expect(text).toContain('Person: Edgar Amos Love');
    expect(text).toContain('Size: XL');
  });

  it('falls back to selectable text when copying is blocked, and returns focus to Copy summary when it is hidden', async () => {
    const user = userEvent.setup();
    const { design } = saveDesign(edgar);
    renderSaved();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('blocked'));
    const item = screen.getByTestId(`saved-item-${design.id}`);
    const copy = within(item).getByRole('button', { name: /Copy summary/ });
    await user.click(copy);
    expect(screen.getByTestId('saved-status')).toHaveTextContent('Copying is blocked');
    const text = within(item).getByRole('textbox', { name: /Design summary/ }) as HTMLTextAreaElement;
    expect(text.value).toContain('Person: Edgar Amos Love');

    await user.click(within(item).getByRole('button', { name: 'Hide this text' }));
    expect(within(item).queryByRole('textbox')).not.toBeInTheDocument();
    expect(copy).toHaveFocus();
  });

  it('explains designs the catalog no longer supports instead of crashing', async () => {
    const user = userEvent.setup();
    const now = '2026-11-30T12:00:00.000Z';
    const gone: SavedDesign = { ...edgar, id: 'gone', personId: 'no-longer-listed', schemaVersion: 1, createdAt: now, updatedAt: now };
    const oldQuote: SavedDesign = { ...edgar, id: 'old-quote', quoteId: 'quote-that-was-removed', schemaVersion: 1, createdAt: now, updatedAt: now };
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([gone, oldQuote]));
    __resetStorageForTests();
    renderSaved();

    const goneItem = screen.getByTestId('saved-item-gone');
    expect(goneItem).toHaveTextContent('Design no longer available');
    expect(within(goneItem).queryByRole('link')).not.toBeInTheDocument();

    const quoteItem = screen.getByTestId('saved-item-old-quote');
    expect(quoteItem).toHaveTextContent('The quote on this design is no longer in our catalog');
    expect(screen.getByTestId('saved-open-old-quote').getAttribute('href')).toContain('saved=old-quote');

    await user.click(screen.getByTestId('saved-delete-gone'));
    expect(screen.queryByTestId('saved-item-gone')).not.toBeInTheDocument();
    expect(screen.getByTestId('saved-status')).toHaveTextContent('Deleted the design.');
  });
});
