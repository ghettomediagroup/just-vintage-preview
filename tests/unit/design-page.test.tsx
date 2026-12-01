/**
 * The customizer end to end inside a memory router: search, choose a person,
 * a quote, a color and a size, save, and reopen with ?saved=<id>.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { getPerson, getQuote, organizations, people } from '../../src/data/catalog';
import { DesignPage } from '../../src/features/customizer/DesignPage';
import { quoteAvailability } from '../../src/features/customizer/PersonStep';
import { SavedPage } from '../../src/features/customizer/SavedPage';
import { SAVED_KEY, __resetStorageForTests, listSavedDesigns, saveDesign } from '../../src/lib/storage';
import { getSelectableQuotes } from '../../src/lib/useDesignState';

const EDGAR_QUOTE = 'edgar-amos-love-shining-light';

function renderAt(url: string) {
  const router = createMemoryRouter(
    [
      { path: '/design', element: <DesignPage /> },
      { path: '/saved', element: <SavedPage /> },
    ],
    { initialEntries: [url] },
  );
  const view = render(<RouterProvider router={router} />);
  const params = () => new URLSearchParams(router.state.location.search);
  return { router, params, ...view };
}

const radioIn = (testId: string) => within(screen.getByTestId(testId)).getByRole('radio');
const nextButton = () => screen.getByRole('button', { name: /^Next/ });

beforeEach(() => {
  window.localStorage.clear();
  __resetStorageForTests();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('DesignPage flow', () => {
  it('searches, builds a design step by step, saves it and reopens it with saved=<id>', async () => {
    const user = userEvent.setup();
    const { params, unmount } = renderAt('/design');

    expect(screen.getByTestId('customizer')).toBeInTheDocument();
    expect(screen.getByTestId('preview')).toBeInTheDocument();
    expect(screen.getByTestId('step-person')).toBeInTheDocument();

    // Next waits for a person, and says why.
    expect(nextButton()).toHaveAttribute('aria-disabled', 'true');
    await user.click(nextButton());
    expect(screen.getByTestId('save-status')).toHaveTextContent('Choose a person to continue.');
    expect(screen.getByTestId('step-person')).toBeInTheDocument();

    // Search is case insensitive and narrows the list, with a live count.
    expect(screen.getByTestId('person-count')).toHaveTextContent(`Showing ${people.length} of ${people.length} people`);
    await user.type(screen.getByTestId('person-search'), 'EDGAR');
    expect(screen.getByTestId('person-count')).toHaveTextContent(new RegExp(`Showing \\d+ of ${people.length} people`));
    expect(screen.getByTestId('person-option-edgar-amos-love')).toBeInTheDocument();
    expect(screen.queryByTestId('person-option-james-baldwin')).not.toBeInTheDocument();

    await user.click(radioIn('person-option-edgar-amos-love'));
    expect(radioIn('person-option-edgar-amos-love')).toBeChecked();
    await waitFor(() => expect(params().get('person')).toBe('edgar-amos-love'));

    // Step 2: only this person's quotes; focus moves to the step heading.
    await user.click(nextButton());
    expect(screen.getByTestId('step-quote')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: /Choose a quote/ })).toHaveFocus();
    const option = screen.getByTestId(`quote-option-${EDGAR_QUOTE}`);
    expect(option).toHaveTextContent(getQuote(EDGAR_QUOTE)!.text);
    expect(option).toHaveTextContent('Personal quote');
    const source = within(option).getByRole('link', { name: /opens in a new tab/ });
    expect(source).toHaveAttribute('href', getQuote(EDGAR_QUOTE)!.sourceUrl);
    expect(source.closest('label')).toBeNull();
    for (const q of getSelectableQuotes(getPerson('edgar-amos-love')!)) {
      expect(screen.getByTestId(`quote-option-${q.id}`)).toBeInTheDocument();
    }
    await user.click(within(option).getByRole('radio'));
    expect(within(option).getByRole('radio')).toBeChecked();
    await waitFor(() => expect(params().get('quote')).toBe(EDGAR_QUOTE));

    // Step 3: colors for the collection, approved color marked, size required.
    await user.click(nextButton());
    expect(screen.getByTestId('step-customize')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: /Pick a color and size/ })).toHaveFocus();
    expect(within(screen.getByTestId('garment-option-royal-purple')).getByText('Approved color')).toBeInTheDocument();
    expect(radioIn('garment-option-royal-purple')).toBeChecked();
    await user.click(radioIn('garment-option-wine'));
    expect(radioIn('garment-option-wine')).toBeChecked();
    await waitFor(() => expect(params().get('color')).toBe('wine'));

    const save = screen.getByTestId('save-design');
    expect(save).toHaveAttribute('aria-disabled', 'true');
    await user.click(save);
    expect(screen.getByTestId('save-status')).toHaveTextContent('Choose a size to save your design.');
    expect(listSavedDesigns()).toHaveLength(0);

    await user.click(radioIn('size-option-XL'));
    expect(radioIn('size-option-XL')).toBeChecked();
    expect(save).not.toHaveAttribute('aria-disabled');
    await user.click(save);
    expect(screen.getByTestId('save-status')).toHaveTextContent('Design saved');

    const [saved] = listSavedDesigns();
    expect(saved).toMatchObject({ personId: 'edgar-amos-love', quoteId: EDGAR_QUOTE, garmentId: 'wine', size: 'XL' });
    await waitFor(() => expect(params().get('saved')).toBe(saved!.id));
    unmount();

    // Reopen from the saved id alone: every choice comes back, on the last step.
    const reopened = renderAt(`/design?saved=${saved!.id}`);
    expect(screen.getByTestId('step-customize')).toBeInTheDocument();
    expect(radioIn('size-option-XL')).toBeChecked();
    expect(radioIn('garment-option-wine')).toBeChecked();
    expect(screen.getByTestId('save-design')).toHaveTextContent('Update design');
    await waitFor(() => {
      expect(reopened.params().get('person')).toBe('edgar-amos-love');
      expect(reopened.params().get('saved')).toBe(saved!.id);
    });

    // Saving again while it is open updates the same saved design.
    await user.click(radioIn('size-option-L'));
    await user.click(screen.getByTestId('save-design'));
    expect(screen.getByTestId('save-status')).toHaveTextContent('Design updated');
    expect(listSavedDesigns()).toHaveLength(1);
    expect(listSavedDesigns()[0]).toMatchObject({ id: saved!.id, size: 'L' });
  });

  it('clears the quote when the person changes and keeps the size', async () => {
    const user = userEvent.setup();
    const other = people.find((p) => p.id !== 'edgar-amos-love' && getSelectableQuotes(p).length !== 1)!;
    const { params } = renderAt(`/design?person=edgar-amos-love&quote=${EDGAR_QUOTE}&size=M`);
    expect(screen.getByTestId('step-customize')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Step 1: Person/ }));
    expect(screen.getByTestId('step-person')).toBeInTheDocument();
    await user.click(radioIn(`person-option-${other.id}`));
    await waitFor(() => expect(params().get('person')).toBe(other.id));
    expect(params().get('quote')).toBeNull();
    expect(params().get('size')).toBe('M');

    await user.click(nextButton());
    expect(screen.queryByTestId(`quote-option-${EDGAR_QUOTE}`)).not.toBeInTheDocument();
    for (const radio of screen.queryAllByRole('radio')) expect(radio).not.toBeChecked();
    if (getSelectableQuotes(other).length === 0) expect(screen.getByTestId('quote-empty')).toBeInTheDocument();
    expect(nextButton()).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows organization slogans in their own labeled group, honoring the founder', async () => {
    const user = userEvent.setup();
    const founder = getPerson('mary-lou-allison-gardner-little')!;
    expect(getSelectableQuotes(founder).map((q) => q.id)).toEqual(['sigma-gamma-rho-slogan']);
    renderAt(`/design?person=${founder.id}`);
    // The only option is selected automatically, so the design opens ready for color and size.
    expect(screen.getByTestId('step-customize')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Step 2: Quote/ }));
    expect(screen.getByTestId('step-quote')).toBeInTheDocument();

    const group = screen.getByRole('group', { name: 'Organization slogan (not a personal quote)' });
    const option = within(group).getByTestId('quote-option-sigma-gamma-rho-slogan');
    expect(option).toHaveTextContent('Sigma Gamma Rho slogan');
    expect(option).toHaveTextContent('Honoring founder Mary Lou Allison Gardner Little');
    expect(within(option).getByRole('radio')).toBeChecked();
    // Her own note explains, above the group, why the organization line is offered.
    const note = screen.getByTestId('quote-no-personal');
    expect(note).toHaveTextContent(founder.noQuoteNote!);
    expect(note).toHaveTextContent('The organization line is the only option for Mary Lou Allison Gardner Little, so it is already selected.');
    expect(note.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the founder’s own note above the organization line when no personal quote is documented', async () => {
    const user = userEvent.setup();
    for (const id of ['arizona-cleaver-stemons', 'eugene-kinckle-jones']) {
      const founder = getPerson(id)!;
      expect(founder.noQuoteNote, id).toBeTruthy();
      const view = renderAt(`/design?person=${id}`);
      await user.click(screen.getByRole('button', { name: /Step 2: Quote/ }));
      const note = screen.getByTestId('quote-no-personal');
      expect(note).toHaveTextContent(founder.noQuoteNote!);
      const group = screen.getByRole('group', { name: 'Organization slogan (not a personal quote)' });
      expect(note.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.queryByRole('group', { name: /Quotes by/ })).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it('offers founders with documented quotes their own words only', async () => {
    renderAt('/design?person=edgar-amos-love');
    expect(screen.getByRole('group', { name: 'Quotes by Edgar Amos Love' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Organization slogan (not a personal quote)' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('quote-option-omega-psi-phi-motto')).not.toBeInTheDocument();
    expect(screen.queryByTestId('quote-no-personal')).not.toBeInTheDocument();
  });

  it('makes the whole quote the radio target and keeps the source link outside it', () => {
    renderAt('/design?person=edgar-amos-love');
    const option = screen.getByTestId(`quote-option-${EDGAR_QUOTE}`);
    const choice = option.querySelector('.cz-quote__choice')!;
    const radio = within(option).getByRole('radio');
    expect(radio.parentElement).toBe(choice);
    expect(choice.querySelector('label')).toHaveTextContent(getQuote(EDGAR_QUOTE)!.text);
    const link = within(option).getByRole('link', { name: /opens in a new tab/ });
    expect(choice.contains(link)).toBe(false);
    expect(radio).toHaveAccessibleDescription(/Source:/);
  });

  it('filters by collection and, for the Divine Nine, by organization', async () => {
    const user = userEvent.setup();
    renderAt('/design');
    expect(screen.queryByTestId('org-filter')).not.toBeInTheDocument();
    const filter = screen.getByTestId('collection-filter');
    await user.click(within(filter).getByRole('radio', { name: 'Divine Nine Founders' }));

    const orgFilter = screen.getByTestId('org-filter');
    expect(within(orgFilter).getAllByRole('option')).toHaveLength(organizations.length + 1);
    await user.selectOptions(orgFilter, 'omega-psi-phi');
    const omega = people.filter((p) => p.organizationId === 'omega-psi-phi');
    expect(screen.getByTestId('person-count')).toHaveTextContent(`Showing ${omega.length} of ${people.length}`);
    for (const p of people) {
      const shown = screen.queryByTestId(`person-option-${p.id}`) !== null;
      expect(shown, p.id).toBe(p.organizationId === 'omega-psi-phi');
    }

    await user.click(within(filter).getByRole('radio', { name: 'Black History' }));
    expect(screen.queryByTestId('org-filter')).not.toBeInTheDocument();
    expect(screen.queryByTestId('person-option-edgar-amos-love')).not.toBeInTheDocument();
  });

  it('starts a new design: clears choices, the URL and the draft, and focuses the first step', async () => {
    const user = userEvent.setup();
    const { params } = renderAt(`/design?person=edgar-amos-love&quote=${EDGAR_QUOTE}&size=M`);
    await waitFor(() => expect(window.localStorage.getItem('jvnf.v1.draft')).toContain('edgar-amos-love'));
    await user.click(screen.getByRole('button', { name: 'Start a new design' }));
    expect(screen.getByTestId('step-person')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: /Choose a person/ })).toHaveFocus();
    expect(screen.getByTestId('save-status')).toHaveTextContent('Started a new design');
    await waitFor(() => expect(params().toString()).toBe(''));
    expect(window.localStorage.getItem('jvnf.v1.draft')).toBeNull();
    for (const radio of screen.getAllByRole('radio', { checked: true })) {
      // Only the collection filter keeps its default choice.
      expect(radio.closest('[data-testid="collection-filter"]')).not.toBeNull();
    }
  });

  it('keeps working for the session when the browser blocks storage', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage is blocked', 'SecurityError');
    });
    __resetStorageForTests();
    const user = userEvent.setup();
    renderAt(`/design?person=edgar-amos-love&quote=${EDGAR_QUOTE}&size=XL`);
    expect(screen.getByText(/storage may be blocked or full/)).toBeInTheDocument();
    await user.click(screen.getByTestId('save-design'));
    expect(screen.getByTestId('save-status')).toHaveTextContent('Design saved for this visit only');
    expect(listSavedDesigns()).toHaveLength(1);
    expect(screen.getByTestId('save-design')).toHaveTextContent('Update design');
  });

  it('keeps a design saved for the visit when storage fills up later, and updates it instead of adding copies', async () => {
    const user = userEvent.setup();
    const realSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === SAVED_KEY) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      realSetItem.call(this, key, value);
    });
    const { params } = renderAt(`/design?person=edgar-amos-love&quote=${EDGAR_QUOTE}&size=XL`);
    expect(screen.queryByText(/storage may be blocked or full/)).not.toBeInTheDocument();

    await user.click(screen.getByTestId('save-design'));
    expect(screen.getByTestId('save-status')).toHaveTextContent('Design saved for this visit only');
    expect(screen.getByTestId('save-design')).toHaveTextContent('Update design');
    expect(screen.getByText('Saved design')).toBeInTheDocument();
    expect(screen.getByText(/storage may be blocked or full/)).toBeInTheDocument();
    const [saved] = listSavedDesigns();
    expect(saved).toMatchObject({ personId: 'edgar-amos-love', size: 'XL' });
    await waitFor(() => expect(params().get('saved')).toBe(saved!.id));

    await user.click(radioIn('size-option-L'));
    await user.click(screen.getByTestId('save-design'));
    expect(screen.getByTestId('save-status')).toHaveTextContent('Design saved for this visit only');
    expect(listSavedDesigns()).toHaveLength(1);
    expect(listSavedDesigns()[0]).toMatchObject({ id: saved!.id, size: 'L' });
  });

  it('restores the draft when the page opens without parameters', async () => {
    const user = userEvent.setup();
    const first = renderAt('/design');
    await user.click(radioIn('person-option-bessie-coleman'));
    await waitFor(() => expect(first.params().get('person')).toBe('bessie-coleman'));
    first.unmount();

    const second = renderAt('/design');
    await waitFor(() => expect(second.params().get('person')).toBe('bessie-coleman'));
    expect(screen.getByTestId('customizer')).toBeInTheDocument();
  });

  it('keeps the open saved design when the shopper leaves and comes back without the link', async () => {
    const user = userEvent.setup();
    const first = renderAt(`/design?person=edgar-amos-love&quote=${EDGAR_QUOTE}&size=XL`);
    await user.click(screen.getByTestId('save-design'));
    const [saved] = listSavedDesigns();
    await waitFor(() => expect(first.params().get('saved')).toBe(saved!.id));
    first.unmount();

    // For example from the header's "Design your shirt" link: no parameters at all.
    const second = renderAt('/design');
    await waitFor(() => expect(second.params().get('saved')).toBe(saved!.id));
    expect(screen.getByTestId('save-design')).toHaveTextContent('Update design');
    expect(screen.getByText('Saved design')).toBeInTheDocument();

    await user.click(radioIn('size-option-L'));
    await user.click(screen.getByTestId('save-design'));
    expect(screen.getByTestId('save-status')).toHaveTextContent('Design updated');
    expect(listSavedDesigns()).toHaveLength(1);
    expect(listSavedDesigns()[0]).toMatchObject({ id: saved!.id, size: 'L' });
  });

  it('copies the summary and the link, with a manual fallback when the clipboard is blocked', async () => {
    const user = userEvent.setup();
    renderAt(`/design?person=edgar-amos-love&quote=${EDGAR_QUOTE}&size=XL`);

    await user.click(screen.getByTestId('copy-summary'));
    expect(screen.getByTestId('save-status')).toHaveTextContent('Summary copied');
    const copied = await navigator.clipboard.readText();
    expect(copied).toContain('Just Vintage, Not Forgotten: custom T-shirt design');
    expect(copied).toContain("Wearer's right sleeve: 1911");
    expect(screen.getByTestId('design-summary')).toHaveTextContent('Inside collar: JUST VINTAGE / NOT FORGOTTEN / XL');

    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('blocked'));
    await user.click(screen.getByTestId('copy-link'));
    expect(screen.getByTestId('save-status')).toHaveTextContent('Copying is blocked');
    const fallback = screen.getByRole('textbox', { name: /Design link/ });
    expect((fallback as HTMLTextAreaElement).value).toMatch(/\/design\?person=edgar-amos-love&quote=/);
    expect(fallback).toHaveFocus();
  });

  it('falls back to copying the link when the Web Share API is missing', async () => {
    const user = userEvent.setup();
    renderAt(`/design?person=edgar-amos-love&quote=${EDGAR_QUOTE}&size=XL`);
    expect('share' in navigator && typeof navigator.share === 'function').toBe(false);
    await user.click(screen.getByTestId('share-design'));
    expect(screen.getByTestId('save-status')).toHaveTextContent('the link was copied instead');
    expect(await navigator.clipboard.readText()).toContain('/design?person=edgar-amos-love');
  });

  it('uses the Web Share API when it exists', async () => {
    const user = userEvent.setup();
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    try {
      renderAt(`/design?person=edgar-amos-love&quote=${EDGAR_QUOTE}&size=XL`);
      await user.click(screen.getByTestId('share-design'));
      expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: expect.stringContaining('person=edgar-amos-love') }));
      expect(screen.getByTestId('save-status')).toHaveTextContent('Design shared');
    } finally {
      delete (navigator as { share?: unknown }).share;
    }
  });
});

describe('DesignPage focus and layout', () => {
  it('moves focus to the search field when the clear buttons remove themselves', async () => {
    const user = userEvent.setup();
    renderAt('/design');
    const search = screen.getByTestId('person-search');
    await user.type(search, 'baldwin');
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();

    await user.type(search, 'zzzz no such name');
    await user.click(screen.getByRole('button', { name: 'Show everyone' }));
    expect(screen.getByTestId('person-count')).toHaveTextContent(`Showing ${people.length} of ${people.length} people`);
    expect(search).toHaveFocus();

    await user.click(within(screen.getByTestId('collection-filter')).getByRole('radio', { name: 'Black History' }));
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(search).toHaveFocus();
  });

  it('returns focus to the copy button when the manual copy text is hidden', async () => {
    const user = userEvent.setup();
    renderAt(`/design?person=edgar-amos-love&quote=${EDGAR_QUOTE}&size=XL`);
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('blocked'));
    await user.click(screen.getByTestId('copy-link'));
    expect(screen.getByRole('textbox', { name: /Design link/ })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Hide this text' }));
    expect(screen.queryByRole('textbox', { name: /Design link/ })).not.toBeInTheDocument();
    expect(screen.getByTestId('copy-link')).toHaveFocus();

    await user.click(screen.getByTestId('copy-summary'));
    await user.click(screen.getByRole('button', { name: 'Hide this text' }));
    expect(screen.getByTestId('copy-summary')).toHaveFocus();
  });

  it('moves focus to the save button after "Save as a new design instead"', async () => {
    const user = userEvent.setup();
    const { design } = saveDesign({ personId: 'edgar-amos-love', quoteId: EDGAR_QUOTE, garmentId: 'royal-purple', size: 'XL' });
    renderAt(`/design?saved=${design.id}`);
    await user.click(radioIn('size-option-M'));
    await user.click(screen.getByRole('button', { name: 'Save as a new design instead' }));
    expect(screen.getByTestId('save-status')).toHaveTextContent('Design saved');
    expect(listSavedDesigns()).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Save as a new design instead' })).not.toBeInTheDocument();
    const save = screen.getByTestId('save-design');
    expect(save).toHaveTextContent('Update design');
    expect(save).toHaveFocus();
  });

  it('moves focus to the current step when a notice is dismissed', async () => {
    const user = userEvent.setup();
    renderAt('/design?saved=missing-design');
    expect(screen.getByText(/could not find that saved design/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(/could not find that saved design/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: /Choose a person/ })).toHaveFocus();
  });

  it('offers a full preview on phones once a design exists, and returns to the compact one after a choice', async () => {
    const user = userEvent.setup();
    renderAt('/design');
    const layout = screen.getByTestId('customizer').firstElementChild!;
    expect(layout).toHaveClass('cz-layout--empty');
    expect(screen.queryByRole('button', { name: 'Full preview' })).not.toBeInTheDocument();

    await user.click(radioIn('person-option-edgar-amos-love'));
    expect(layout).toHaveClass('cz-layout--has-design');
    const toggle = screen.getByRole('button', { name: 'Full preview' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await user.click(toggle);
    expect(layout).toHaveClass('cz-layout--expanded');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAccessibleName('Smaller preview');
    // Focus moves to the selected view tab at the top of the full preview.
    expect(screen.getByTestId('preview-view-front')).toHaveFocus();

    // A new choice goes back to the compact preview, so the change shows on the shirt.
    await user.click(radioIn('person-option-james-baldwin'));
    expect(layout).not.toHaveClass('cz-layout--expanded');
    expect(screen.getByRole('button', { name: 'Full preview' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('marks keyboard use, so the custom radios show a focus ring in Safari after arrow keys', async () => {
    const user = userEvent.setup();
    renderAt('/design');
    const page = screen.getByTestId('customizer');
    await user.keyboard('{Tab}');
    expect(page).toHaveAttribute('data-modality', 'keyboard');
    await user.click(radioIn('person-option-edgar-amos-love'));
    expect(page).toHaveAttribute('data-modality', 'pointer');
  });

  it('re-renders once per choice: draft writes do not wake the saved designs list', async () => {
    const { Profiler } = await import('react');
    const commits: string[] = [];
    const router = createMemoryRouter(
      [
        {
          path: '/design',
          element: (
            <Profiler id="design" onRender={(_id, phase) => commits.push(phase)}>
              <DesignPage />
            </Profiler>
          ),
        },
      ],
      { initialEntries: ['/design'] },
    );
    render(<RouterProvider router={router} />);
    const user = userEvent.setup();
    await waitFor(() => expect(screen.getByTestId('person-count')).toBeInTheDocument());
    commits.length = 0;
    await user.click(radioIn('person-option-edgar-amos-love'));
    await waitFor(() => expect(new URLSearchParams(router.state.location.search).get('person')).toBe('edgar-amos-love'));
    expect(commits).not.toContain('nested-update');
  });
});

describe('person list', () => {
  it('says what each person can print, and works it out once per person', () => {
    const count = (id: string) => getSelectableQuotes(getPerson(id)!).length;
    expect(quoteAvailability(getPerson('edgar-amos-love')!)).toEqual({ text: `${count('edgar-amos-love')} documented quotes`, available: true });
    expect(quoteAvailability(getPerson('a-langston-taylor')!).text).toMatch(/^\d+ documented quotes? and a slogan$/);
    expect(quoteAvailability(getPerson('arizona-cleaver-stemons')!)).toEqual({ text: 'Organization slogan only', available: true });
    const taylor = getPerson('a-langston-taylor')!;
    expect(quoteAvailability(taylor)).toBe(quoteAvailability(taylor));
  });
});

