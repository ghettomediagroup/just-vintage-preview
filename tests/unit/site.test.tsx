/**
 * Site pages (SITE agent): router, layout, home, collections, person pages,
 * about and not found. People and quotes are looked up from the catalog so the
 * tests keep passing as research adds more of them.
 *
 * The customizer, saved designs and person pages load on demand (route `lazy`),
 * so renderAt waits until the router has loaded the page before a test reads it.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../src/App';
import { approvedDesignFlag, getFeaturedQuote, hostnameOf } from '../../src/components/catalogView';
import { Layout } from '../../src/components/Layout';
import { collageMockupNote } from '../../src/components/CollageSection';
import { splitUrls } from '../../src/components/LinkifiedText';
import { RoutedPage } from '../../src/components/RoutedPage';
import {
  __resetScrollKeysForTests,
  ensureInitialHistoryKey,
  getScrollKey,
} from '../../src/components/scrollKey';
import { ErrorPage } from '../../src/pages/ErrorPage';
import { pickBlackHistoryCardCollage } from '../../src/pages/HomePage';
import {
  collages,
  getFounders,
  getPeopleByCollection,
  getPerson,
  getQuote,
  getQuoteOptions,
  getQuoteTypeLabel,
  organizations,
  people,
  quotes,
} from '../../src/data/catalog';
import { buildDesignPath, parseDesignParams } from '../../src/lib/designUrl';
import { resolveDesign } from '../../src/lib/resolveDesign';
import { __resetStorageForTests, saveDesign } from '../../src/lib/storage';
import { choosePerson } from '../../src/lib/useDesignState';
import type { Person, Quote } from '../../src/types/catalog';

// The first visit to an on-demand page compiles its code, which can take a few seconds on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

/** Renders the real route tree at a path and waits until the page (and any on-demand code) has loaded. */
async function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const utils = render(<RouterProvider router={router} />);
  await waitFor(
    () => {
      expect(router.state.initialized).toBe(true);
      expect(router.state.navigation.state).toBe('idle');
      expect(screen.queryByTestId('page-loading')).not.toBeInTheDocument();
    },
    { timeout: 20_000 },
  );
  return { router, ...utils };
}

/** The first person whose own featured line is a personal quote. */
function personWithPersonalQuote(): { person: Person; quote: Quote } {
  for (const quote of quotes) {
    if (quote.type !== 'personal') continue;
    const person = getPerson(quote.personId);
    if (person) return { person, quote };
  }
  throw new Error('Catalog has no personal quotes');
}

/** A Divine Nine founder who can be offered an organization slogan. */
function founderWithSlogan(): { person: Person; slogan: Quote } {
  for (const person of getPeopleByCollection('divine-nine')) {
    const slogan = getQuoteOptions(person).slogans[0];
    if (slogan) return { person, slogan };
  }
  throw new Error('Catalog has no organization slogans');
}

/** Founders whose only option is their organization's slogan and who have no approved mockup. */
function sloganOnlyFounders(): Person[] {
  return getPeopleByCollection('divine-nine').filter((p) => {
    const { personal, slogans } = getQuoteOptions(p);
    return personal.length === 0 && slogans.length > 0 && !p.mockup && !p.featuredQuoteId;
  });
}

beforeAll(() => {
  // jsdom does not implement scrolling; ScrollRestoration calls these on navigation.
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  Element.prototype.scrollIntoView ??= () => undefined;
});

beforeEach(() => {
  window.localStorage.clear();
  __resetStorageForTests();
});

afterEach(() => {
  document.title = '';
});

describe('home page', () => {
  it('shows the headline, both collection cards and the Design your shirt link', async () => {
    await renderAt('/');
    const hero = screen.getByTestId('home-hero');
    expect(within(hero).getByRole('heading', { level: 1, name: 'Their words still speak.' })).toBeInTheDocument();
    expect(within(hero).getByRole('link', { name: /design your shirt/i })).toHaveAttribute('href', '/design');

    const blackHistory = screen.getByTestId('collection-card-black-history');
    const divineNine = screen.getByTestId('collection-card-divine-nine');
    expect(within(blackHistory).getByRole('link', { name: 'Black History' })).toHaveAttribute(
      'href',
      '/collections/black-history',
    );
    expect(within(divineNine).getByRole('link', { name: 'Divine Nine Founders' })).toHaveAttribute(
      'href',
      '/collections/divine-nine',
    );
    expect(document.title).toBe('Just Vintage, Not Forgotten');
  });

  it('shows the Heritage Six collage with its alt text and a documented sample quote', async () => {
    await renderAt('/');
    const heritage = collages.find((c) => c.id === 'heritage-six')!;
    const hero = screen.getByTestId('home-hero');
    const image = within(hero).getByRole('img', { name: heritage.alt });
    expect(image).toHaveAttribute('srcset', heritage.image.srcSet);
    expect(image).toHaveAttribute('width', String(heritage.image.width));
    expect(image).toHaveAttribute('height', String(heritage.image.height));
    expect(screen.getByRole('heading', { name: /every quote comes with a source/i })).toBeInTheDocument();
  });

  it('shows a Black History collage whose printed lines all match the documented quotes', async () => {
    await renderAt('/');
    const bhCollages = collages.filter((c) => c.collection === 'black-history');
    const chosen = pickBlackHistoryCardCollage(bhCollages, 'heritage-six')!;
    expect(chosen.id).toBe('arts-and-liberation');
    expect(chosen.personIds.every((id) => !getPerson(id)?.mockupNote)).toBe(true);
    const card = screen.getByTestId('collection-card-black-history');
    expect(card.querySelector('img')).toHaveAttribute('srcset', chosen.image.srcSet);
    // Framed to the first two rows of shirts.
    expect(card.querySelector('.collection-card__media--two-rows')).not.toBeNull();
  });

  it('falls back to a collage without mockup notes, then to any other collage', () => {
    const bhCollages = collages.filter((c) => c.collection === 'black-history' && c.id !== 'arts-and-liberation');
    const fallback = pickBlackHistoryCardCollage(bhCollages, 'heritage-six');
    expect(fallback).toBeDefined();
    expect(fallback!.id).not.toBe('heritage-six');
    const noted = bhCollages.filter((c) => c.personIds.some((id) => getPerson(id)?.mockupNote));
    expect(pickBlackHistoryCardCollage(noted, undefined)).toBe(noted[0]);
    expect(pickBlackHistoryCardCollage([], 'heritage-six')).toBeUndefined();
  });
});

describe('layout', () => {
  it('has a skip link, main navigation, saved count and an honest footer note', async () => {
    await renderAt('/');
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute('href', '#main');
    const nav = screen.getAllByRole('navigation', { name: 'Main' })[0]!;
    for (const name of ['Home', 'Black History Collection', 'Divine Nine Founders', 'About']) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('link', { name: 'Saved, 0 designs' })).toHaveAttribute('href', '/saved');
    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByText(/every shirt is printed to order/i)).toBeInTheDocument();
    expect(within(footer).getByText(/stay in this browser on this device/i)).toBeInTheDocument();
  });

  it('draws the footer rule on an inner block, not on the full-width container', async () => {
    await renderAt('/');
    const legal = screen.getByRole('contentinfo').querySelector('.site-footer__legal')!;
    expect(legal.classList.contains('container')).toBe(false);
    expect(legal.parentElement!.classList.contains('container')).toBe(true);
  });

  it('shows the live saved design count', async () => {
    await renderAt('/');
    expect(screen.getByRole('link', { name: 'Saved, 0 designs' })).toBeInTheDocument();
    act(() => {
      saveDesign({
        personId: 'edgar-amos-love',
        quoteId: 'edgar-amos-love-shining-light',
        garmentId: 'royal-purple',
        size: 'XL',
      });
    });
    expect(await screen.findByRole('link', { name: 'Saved, 1 design' })).toBeInTheDocument();
  });

  it('opens and closes the mobile menu with the disclosure button and Escape', async () => {
    const user = userEvent.setup();
    await renderAt('/');
    const toggle = screen.getByRole('button', { name: 'Menu' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const panel = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(panel).not.toBeVisible();

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(panel).toBeVisible();

    await user.keyboard('{Escape}');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
  });

  it('closes the mobile menu after choosing a link', async () => {
    const user = userEvent.setup();
    const { router } = await renderAt('/');
    const toggle = screen.getByRole('button', { name: /menu/i });
    await user.click(toggle);
    const panel = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    await user.click(within(panel).getByRole('link', { name: 'About' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/about'));
    expect(screen.getByRole('button', { name: /menu/i })).toHaveAttribute('aria-expanded', 'false');
  });

  it('Design your shirt links add a history entry from other pages', async () => {
    const user = userEvent.setup();
    const { router } = await renderAt('/');
    const navigate = vi.spyOn(router, 'navigate');
    await user.click(screen.getByRole('banner').querySelector<HTMLAnchorElement>('.site-header__cta')!);
    expect(navigate.mock.calls[0]![1]).toMatchObject({ replace: false });
    await waitFor(() => expect(router.state.location.pathname).toBe('/design'), { timeout: 20_000 });
  });

  it('Design your shirt links replace the entry on the customizer, so Back is never a no-op', async () => {
    const user = userEvent.setup();
    // The customizer's address carries the design, so it differs from the links' plain /design.
    const { router } = await renderAt('/design?person=edgar-amos-love&quote=edgar-amos-love-shining-light');
    await screen.findByTestId('customizer', undefined, { timeout: 20_000 });
    const navigate = vi.spyOn(router, 'navigate');
    const headerCta = () => document.querySelector<HTMLAnchorElement>('.site-header .site-header__cta')!;
    expect(headerCta()).toHaveAttribute('aria-current', 'page');

    // Every Design your shirt link (header, footer, mobile menu) replaces the current entry.
    await user.click(headerCta());
    expect(navigate.mock.calls[0]![1]).toMatchObject({ replace: true });
    navigate.mockClear();
    await user.click(within(document.querySelector<HTMLElement>('.site-footer')!).getByRole('link', { name: 'Design your shirt' }));
    expect(navigate.mock.calls[0]![1]).toMatchObject({ replace: true });
    const toggle = screen.getByRole('button', { name: /menu/i });
    await user.click(toggle);
    navigate.mockClear();
    const panel = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    await user.click(within(panel).getByRole('link', { name: 'Design your shirt' }));
    expect(navigate.mock.calls[0]![1]).toMatchObject({ replace: true });
  });
});

describe('on-demand pages', () => {
  it('loads the customizer, saved designs and person pages on demand with their titles', async () => {
    for (const [path, title] of [
      ['/design', 'Design your shirt'],
      ['/saved', 'Saved designs'],
      ['/people/edgar-amos-love', 'Edgar Amos Love'],
    ] as const) {
      const { unmount } = await renderAt(path);
      expect(screen.getByRole('main').querySelector('h1')).not.toBeNull();
      expect(document.title).toBe(`${title} · Just Vintage, Not Forgotten`);
      unmount();
    }
    const pageRoutes = routes[0]!.children![0]!.children!;
    for (const path of ['design', 'saved', 'people/:personId']) {
      expect(pageRoutes.find((r) => r.path === path)?.lazy, path).toBeDefined();
    }
  });

  it('restores scroll positions from the page route, so a loading state never clamps them', () => {
    const pageRoute = routes[0]!.children![0]!;
    // While a page's code downloads, the router shows the loading state instead of this element,
    // and with it the scroll restoration inside it.
    expect((pageRoute.element as { type: unknown }).type).toBe(RoutedPage);
    expect(pageRoute.hydrateFallbackElement).toBeDefined();
    expect(pageRoute.errorElement).toBeDefined();
  });

  it('shows the error page inside the layout when a page’s code cannot be downloaded', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: <Layout />,
          children: [
            {
              errorElement: <ErrorPage />,
              hydrateFallbackElement: <p>Loading</p>,
              children: [
                {
                  path: 'design',
                  lazy: { Component: () => Promise.reject(new Error('Failed to fetch dynamically imported module')) },
                },
              ],
            },
          ],
        },
      ],
      { initialEntries: ['/design'] },
    );
    render(<RouterProvider router={router} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'This page did not load.' }, { timeout: 20_000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
    quiet.mockRestore();
    warn.mockRestore();
  });
});

describe('Black History Collection', () => {
  it('shows every approved Black History collage with its people linked to their pages', async () => {
    await renderAt('/collections/black-history');
    expect(screen.getByRole('heading', { level: 1, name: 'Black History Collection' })).toBeInTheDocument();
    const bhCollages = collages.filter((c) => c.collection === 'black-history');
    expect(bhCollages.length).toBeGreaterThan(0);
    for (const collage of bhCollages) {
      const section = screen.getByRole('region', { name: collage.title });
      expect(within(section).getByRole('img', { name: collage.alt })).toBeInTheDocument();
      for (const id of collage.personIds) {
        const person = getPerson(id)!;
        expect(within(section).getByRole('link', { name: person.displayName })).toHaveAttribute(
          'href',
          `/people/${person.id}`,
        );
      }
    }
    expect(document.title).toBe('Black History Collection · Just Vintage, Not Forgotten');
  });
});

describe('collage notes', () => {
  it('names the people whose mockup line differs from the documented version, under that collage only', async () => {
    await renderAt('/collections/black-history');
    for (const collage of collages.filter((c) => c.collection === 'black-history')) {
      const section = screen.getByRole('region', { name: collage.title });
      const noted = collage.personIds.map((id) => getPerson(id)!).filter((p) => p.mockupNote);
      const note = within(section).queryByTestId('collage-mockup-note');
      if (noted.length === 0) {
        expect(note, collage.id).toBeNull();
        continue;
      }
      expect(note, collage.id).not.toBeNull();
      for (const person of noted) expect(note!.textContent).toContain(person.displayName);
      expect(note!.textContent).toMatch(/product page explains the difference/);
    }
  });

  it('words the note for one person or several', () => {
    const noted = people.filter((p) => p.mockupNote);
    expect(collageMockupNote([noted[0]!])).toBe(
      `The line for ${noted[0]!.displayName} on this collage differs from the documented version. The product page explains the difference.`,
    );
    expect(collageMockupNote(noted.slice(0, 3))).toBe(
      `The lines for ${noted[0]!.displayName}, ${noted[1]!.displayName} and ${noted[2]!.displayName} on this collage differ from the documented versions. Each product page explains the difference.`,
    );
    expect(collageMockupNote(people.filter((p) => !p.mockupNote).slice(0, 4))).toBeNull();
  });
});

describe('Divine Nine Founders', () => {
  it('leads with the Omega Psi Phi collage and lists all nine organizations with their founders', async () => {
    await renderAt('/collections/divine-nine');
    expect(screen.getByRole('heading', { level: 1, name: 'Divine Nine Founders' })).toBeInTheDocument();

    const collageHeadings = collages
      .filter((c) => c.collection === 'divine-nine')
      .map((c) => screen.getByRole('heading', { level: 2, name: c.title }));
    const omega = screen.getByRole('heading', { level: 2, name: 'Omega Psi Phi Founders' });
    for (const heading of collageHeadings) {
      if (heading === omega) continue;
      // The Omega heading comes first in the document.
      expect(omega.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }

    expect(organizations).toHaveLength(9);
    for (const org of organizations) {
      const block = screen.getByRole('region', { name: org.name });
      const facts = block.querySelector('dl')!;
      expect(within(facts).getByText(org.greekLetters)).toBeInTheDocument();
      expect(within(facts).getByText(new RegExp(`^${org.foundingYear}`))).toBeInTheDocument();
      const founders = getFounders(org.id);
      expect(within(facts).getByText(`${founders.length} ${founders.length === 1 ? 'founder' : 'founders'}`)).toBeInTheDocument();
      for (const founder of founders) {
        expect(within(block).getByRole('link', { name: founder.displayName })).toHaveAttribute(
          'href',
          `/people/${founder.id}`,
        );
      }
      expect(within(block).getByRole('list', { name: 'Sources' })).toBeInTheDocument();
    }
  });

  it('counts every founder in the intro and prints the collar key as stacked lines', async () => {
    await renderAt('/collections/divine-nine');
    const founders = getPeopleByCollection('divine-nine').length;
    const intro = screen.getByRole('heading', { level: 1 }).closest('.page-intro') as HTMLElement;
    expect(within(intro).getByText(new RegExp(`${founders} founders from nine organizations`, 'i'))).toBeInTheDocument();
    const key = within(intro).getByRole('list', { name: 'How founder shirts are marked' });
    expect(within(key).getByText('JUST VINTAGE over NOT FORGOTTEN, with your size below')).toBeInTheDocument();
    // The visible mark keeps each brand line whole, like the collar print.
    const lines = [...key.querySelectorAll('.wordmark__line')].map((el) => el.textContent);
    expect(lines).toEqual(['Just Vintage', 'Not Forgotten']);
  });

  it('lists founders without an approved design as text-only roster cards', async () => {
    await renderAt('/collections/divine-nine');
    const delta = screen.getByRole('region', { name: 'Delta Sigma Theta' });
    const roster = within(delta).getByRole('list', { name: 'More Delta Sigma Theta founders' });
    const cards = roster.querySelectorAll('.person-card');
    expect(cards.length).toBe(getFounders('delta-sigma-theta').filter((p) => !p.mockup).length);
    for (const card of cards) expect(card.querySelector('.person-card__media')).toBeNull();
  });
});

describe('person page', () => {
  it('shows a personal quote with its type label and source link, and a customize link', async () => {
    const { person, quote } = personWithPersonalQuote();
    await renderAt(`/people/${person.id}`);
    expect(screen.getByRole('heading', { level: 1, name: person.displayName })).toBeInTheDocument();

    const quoteText = screen.getByText(`“${quote.text}”`);
    const item = quoteText.closest('li')!;
    expect(within(item).getByText('Personal quote')).toBeInTheDocument();
    const source = within(item).getByRole('link', { name: new RegExp(escapeRegExp(quote.sourceTitle)) });
    expect(source).toHaveAttribute('href', quote.sourceUrl);
    expect(source).toHaveAttribute('target', '_blank');

    const featuredId = person.featuredQuoteId ?? quote.id;
    expect(screen.getByRole('link', { name: /customize this shirt/i })).toHaveAttribute(
      'href',
      buildDesignPath({ personId: person.id, quoteId: featuredId }),
    );
    expect(document.title).toBe(`${person.displayName} · Just Vintage, Not Forgotten`);
  });

  it('leaves the color out of the customize link, so the next person starts on their own approved color', async () => {
    await renderAt('/people/edgar-amos-love');
    const href = screen.getByRole('link', { name: /customize this shirt/i }).getAttribute('href')!;
    const params = new URL(href, 'https://example.test').searchParams;
    expect(params.has('color')).toBe(false);

    // The customizer opens on Edgar Amos Love's approved color without the shopper picking it...
    const opened = parseDesignParams(params).selection;
    expect(resolveDesign(opened)!.garment.id).toBe(getPerson('edgar-amos-love')!.defaultGarmentId);
    // ...so choosing a founder of another organization shows that founder's approved color.
    const next = getFounders('alpha-kappa-alpha')[0]!;
    const changed = resolveDesign(choosePerson(opened, next.id))!;
    expect(changed.garment.id).toBe(next.defaultGarmentId);
    expect(changed.garment.id).not.toBe(getPerson('edgar-amos-love')!.defaultGarmentId);
  });

  it('labels an organization slogan as a slogan and never as the founder’s quote', async () => {
    const { person, slogan } = founderWithSlogan();
    await renderAt(`/people/${person.id}`);
    expect(screen.getByRole('heading', { level: 3, name: 'Organization slogan (not a personal quote)' })).toBeInTheDocument();
    const item = screen.getByText(`“${slogan.text}”`).closest('li')!;
    expect(within(item).getByText(getQuoteTypeLabel(slogan))).toBeInTheDocument();
    expect(within(item).getByText(/not a personal quote/i)).toBeInTheDocument();
    expect(within(item).getByText(new RegExp(`Honoring founder ${escapeRegExp(person.displayName)}`))).toBeInTheDocument();
    expect(within(item).queryByText('Personal quote')).not.toBeInTheDocument();
  });

  it('prints the organization slogan for a founder whose only option it is, like the customizer', async () => {
    const founders = sloganOnlyFounders();
    expect(founders.length).toBeGreaterThan(0);
    for (const founder of founders) {
      const slogan = getQuoteOptions(founder).slogans[0]!;
      expect(getFeaturedQuote(founder)?.id, founder.id).toBe(slogan.id);
    }

    const founder = founders[0]!;
    const slogan = getFeaturedQuote(founder)!;
    await renderAt(`/people/${founder.id}`);
    expect(screen.getByRole('link', { name: /customize this shirt/i })).toHaveAttribute(
      'href',
      buildDesignPath({ personId: founder.id, quoteId: slogan.id }),
    );
    // The hero shows the live shirt, with the labeled slogan and "Honoring founder", never a placeholder.
    const hero = screen.getByTestId('person-hero-preview');
    expect(within(hero).getByTestId('print-quote')).toHaveTextContent(slogan.text);
    expect(within(hero).getByTestId('print-label')).toHaveTextContent(slogan.label!);
    expect(within(hero).getByTestId('print-attribution')).toHaveTextContent(`Honoring founder ${founder.displayName}`);
    expect(screen.queryByTestId('print-placeholder')).not.toBeInTheDocument();
    expect(within(hero).getByTestId('shirt-front')).toHaveAttribute('aria-label', expect.stringContaining(slogan.text));
    expect(screen.getByText(/^Live preview in /)).toBeInTheDocument();
    // The name is the page title, not repeated in a placeholder card.
    expect(screen.getAllByText(founder.displayName, { selector: 'h1, .person-hero__type-name' })).toHaveLength(1);
  });

  it('shows the founding year, Greek letters and the preview for a Divine Nine founder', async () => {
    const founder = people.find((p) => p.organizationId === 'omega-psi-phi')!;
    await renderAt(`/people/${founder.id}`);
    const details = screen.getByRole('region', { name: 'Sleeves and inside collar' });
    const list = details.querySelector('dl')!;
    expect(within(list).getByText('1911, the founding year')).toBeInTheDocument();
    expect(within(list).getByText('ΩΨΦ')).toBeInTheDocument();
    expect(within(details).getByTestId('preview')).toBeInTheDocument();
  });

  it('explains under the mockup when it prints different words, on every collection', async () => {
    const noted = people.filter((p) => p.mockup && p.mockupNote);
    expect(noted.some((p) => p.collection === 'black-history')).toBe(true);
    for (const person of noted) {
      const { unmount, container } = await renderAt(`/people/${person.id}`);
      const caption = container.querySelector<HTMLElement>('.person-hero__figure figcaption')!;
      expect(caption, person.id).toHaveTextContent(/^Concept mockup/);
      expect(within(caption).getByTestId('mockup-note'), person.id).toHaveTextContent(person.mockupNote!);
      // The tag beside the documented quote never claims the mockup prints those exact words.
      expect(screen.queryByText('On the approved design'), person.id).not.toBeInTheDocument();
      unmount();
    }
  });

  it('flags the documented version of a mockup line differently from a line printed as is', () => {
    const differs = people.find((p) => p.mockupNote && getQuote(p.featuredQuoteId)?.onApprovedDesign)!;
    expect(approvedDesignFlag(getQuote(differs.featuredQuoteId)!, differs)).toBe(
      'Documented version of the approved design’s line',
    );
    const same = people.find((p) => !p.mockupNote && getQuote(p.featuredQuoteId)?.onApprovedDesign)!;
    expect(approvedDesignFlag(getQuote(same.featuredQuoteId)!, same)).toBe('On the approved design');
    const other = quotes.find((q) => q.personId === same.id && q.id !== same.featuredQuoteId);
    if (other) expect(approvedDesignFlag(other, same)).toBeNull();
  });

  it('turns web addresses inside quote context into named source links', async () => {
    const quote = quotes.find((q) => q.context?.includes('https://web.archive.org/'))!;
    const person = getPerson(quote.personId)!;
    await renderAt(`/people/${person.id}`);
    const item = screen.getByText(`“${quote.text}”`).closest('li')!;
    const context = item.querySelector('.quote-item__context')!;
    expect(context.textContent).not.toMatch(/https?:\/\//);
    const [url] = splitUrls(quote.context!).filter((part) => part.kind === 'url');
    const link = within(context as HTMLElement).getByRole('link', { name: new RegExp(escapeRegExp(hostnameOf((url as { href: string }).href))) });
    expect(link).toHaveAttribute('href', (url as { href: string }).href);
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('explains when a person has no documented quote yet', async () => {
    const quiet = people.find((p) => {
      const { personal, slogans } = getQuoteOptions(p);
      return personal.length + slogans.length === 0;
    });
    if (!quiet) return; // every person has a quote now; nothing to check
    await renderAt(`/people/${quiet.id}`);
    expect(screen.getByRole('heading', { level: 2, name: 'No quote to choose yet' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /customize this shirt/i })).toBeInTheDocument();
  });

  it('shows a friendly message for an unknown person', async () => {
    await renderAt('/people/nobody-by-this-name');
    const main = screen.getByRole('main');
    expect(within(main).getByRole('heading', { level: 1, name: 'We could not find that person.' })).toBeInTheDocument();
    expect(within(main).getByRole('link', { name: 'Black History Collection' })).toHaveAttribute(
      'href',
      '/collections/black-history',
    );
    expect(document.title).toBe('Person not found · Just Vintage, Not Forgotten');
  });
});

describe('quote context links', () => {
  it('splits prose into text and addresses without losing a character', () => {
    const text = 'The full text is at https://archive.org/details/rosaparksmystory00park_0. See also (https://example.org/a).';
    const parts = splitUrls(text);
    expect(parts.map((p) => (p.kind === 'text' ? p.text : p.href)).join('')).toBe(text);
    expect(parts.filter((p) => p.kind === 'url').map((p) => (p as { href: string }).href)).toEqual([
      'https://archive.org/details/rosaparksmystory00park_0',
      'https://example.org/a',
    ]);
    expect(splitUrls('No address here.')).toEqual([{ kind: 'text', text: 'No address here.' }]);
  });

  it('finds every address in the catalog’s quote context', () => {
    for (const quote of quotes) {
      if (!quote.context) continue;
      const urls = splitUrls(quote.context).filter((p) => p.kind === 'url') as { kind: 'url'; href: string }[];
      // Whole addresses (an archive address can contain a second "https://" inside it).
      expect(urls.length, quote.id).toBe((quote.context.match(/https?:\/\/\S+/g) ?? []).length);
      for (const { href } of urls) expect(() => new URL(href), href).not.toThrow();
    }
  });
});

describe('about and not found', () => {
  it('explains how quotes are chosen and that checkout is not open', async () => {
    await renderAt('/about');
    expect(screen.getByRole('heading', { level: 2, name: 'How quotes are chosen' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: /slogans are labeled, never attributed/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Checkout and production' })).toBeInTheDocument();
  });

  it('says excerpts keep their documented wording, not the mockup’s', async () => {
    await renderAt('/about');
    const rule = screen.getByRole('heading', { level: 3, name: 'Excerpts, in their documented wording' }).closest('li')!;
    expect(rule).toHaveTextContent(/the shirt prints the documented words/i);
    expect(screen.queryByText(/kept exactly as shown on the approved design/i)).not.toBeInTheDocument();
  });

  it('shows a not found page for unknown paths', async () => {
    await renderAt('/this/does/not/exist');
    expect(screen.getByRole('heading', { level: 1, name: 'We could not find that page.' })).toBeInTheDocument();
    expect(document.title).toBe('Page not found · Just Vintage, Not Forgotten');
  });
});

describe('error handling', () => {
  it('shows a friendly error inside the layout when a page fails to render', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    function Broken(): never {
      throw new Error('broken page');
    }
    const router = createMemoryRouter(
      [{ path: '/', element: <Layout />, children: [{ errorElement: <ErrorPage />, children: [{ index: true, element: <Broken /> }] }] }],
      { initialEntries: ['/'] },
    );
    render(<RouterProvider router={router} />);
    expect(screen.getByRole('heading', { level: 1, name: 'This page did not load.' })).toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    quiet.mockRestore();
  });
});

describe('scroll restoration key', () => {
  const at = (key: string, pathname: string, search = '', hash = '') =>
    ({ key, pathname, search, hash, state: null }) as Parameters<typeof getScrollKey>[0];

  beforeEach(() => {
    __resetScrollKeysForTests();
    window.sessionStorage.clear();
  });

  it('keeps one key while only the query string changes, and starts over on a new page or hash', () => {
    const first = getScrollKey(at('k1', '/design'));
    expect(getScrollKey(at('k2', '/design', '?person=a'))).toBe(first);
    expect(getScrollKey(at('k3', '/design', '?person=b'))).toBe(first);
    const saved = getScrollKey(at('k4', '/saved'));
    expect(saved).not.toBe(first);
    // Back to an entry seen before restores that visit's key.
    expect(getScrollKey(at('k3', '/design', '?person=b'))).toBe(first);
    const jump = getScrollKey(at('k5', '/design', '?person=b', '#preview'));
    expect(jump).not.toBe(first);
  });

  it('never shares React Router’s "default" first-entry key between pages', () => {
    const design = getScrollKey(at('default', '/design'));
    __resetScrollKeysForTests({ keepStorage: true }); // a fresh load of another page in the same tab
    const saved = getScrollKey(at('default', '/saved'));
    expect(saved).not.toBe(design);
    expect(saved).toBe('default:/saved');
  });

  it('restores a customizer visit after a reload, even when its entry key has changed', () => {
    const first = getScrollKey(at('k1', '/design'));
    getScrollKey(at('k2', '/design', '?person=a'));
    getScrollKey(at('k3', '/design', '?person=a&quote=b'));
    __resetScrollKeysForTests({ keepStorage: true }); // reload on the k3 entry
    expect(getScrollKey(at('k3', '/design', '?person=a&quote=b'))).toBe(first);
    expect(getScrollKey(at('k4', '/design', '?person=a&quote=c'))).toBe(first);
  });

  it('ignores unreadable stored visits', () => {
    window.sessionStorage.setItem('jvnf.v1.scrollVisits', '{not json');
    expect(getScrollKey(at('k1', '/about'))).toBe('k1');
    window.sessionStorage.setItem('jvnf.v1.scrollVisits', JSON.stringify([['k9', 7], 'x']));
    __resetScrollKeysForTests({ keepStorage: true });
    expect(getScrollKey(at('k9', '/about'))).toBe('k9');
  });

  it('gives a fresh page load its own history key and keeps an existing one', () => {
    window.history.replaceState(null, '');
    ensureInitialHistoryKey();
    const key = (window.history.state as { key: string }).key;
    expect(key).toMatch(/^[a-z0-9]{8}$/);
    ensureInitialHistoryKey();
    expect((window.history.state as { key: string }).key).toBe(key);

    const existing = { usr: null, key: 'abc12345', idx: 3 };
    window.history.replaceState(existing, '');
    ensureInitialHistoryKey();
    expect(window.history.state).toEqual(existing);

    window.history.replaceState({ idx: 0 }, '');
    ensureInitialHistoryKey();
    expect(window.history.state).toMatchObject({ idx: 0, key: expect.stringMatching(/^[a-z0-9]{8}$/) });
    window.history.replaceState(null, '');
  });
});

describe('copy rules', () => {
  it('never renders an em dash on the site pages', async () => {
    const paths = [
      '/',
      '/collections/black-history',
      '/collections/divine-nine',
      '/about',
      '/nope',
      ...people.map((p) => `/people/${p.id}`),
    ];
    for (const path of paths) {
      const { unmount, container } = await renderAt(path);
      expect(container.querySelector('#main h1'), path).not.toBeNull();
      const alts = [...container.querySelectorAll('[alt],[aria-label]')]
        .map((el) => `${el.getAttribute('alt') ?? ''} ${el.getAttribute('aria-label') ?? ''}`)
        .join(' ');
      // Quotes keep their original punctuation, so leave them out of the check.
      let text = `${container.textContent} ${alts}`;
      for (const quote of quotes) text = text.split(quote.text).join('');
      expect(text, path).not.toContain(EM_DASH);
      unmount();
    }
  }, 60_000);
});

const EM_DASH = String.fromCharCode(0x2014);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
