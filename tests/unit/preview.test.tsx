/**
 * Shirt preview renderer and preview panel: sleeve marks, collar print, slogan
 * label, portrait layer, states, accessible tabs and the fit search.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import type { DraftSelection, PortraitAsset, PreviewView, ResolvedDesign } from '../../src/types/catalog';
import { getGarment, quotes } from '../../src/data/catalog';
import { formatRatio } from '../../src/lib/contrast';
import { getInkMode, pickInk, pickPortraitInk } from '../../src/lib/ink';
import { resolveDesign } from '../../src/lib/resolveDesign';
import { PreviewPanel, ShirtPreview } from '../../src/preview';
import { attributionText, describeDesign, describeFront } from '../../src/preview/describe';
import { ONE_LINE_MAX, sizeQuote, TWO_LINE_MAX } from '../../src/preview/printType';
import { fitBlock, MIN_FIT } from '../../src/preview/useFitText';
import { getStyleReferences } from '../../src/preview/styleReference';

afterEach(cleanup);

/** Written as an escape so this file never contains the character itself. */
const EM_DASH = '\u2014';

function design(selection: DraftSelection): ResolvedDesign {
  const resolved = resolveDesign(selection);
  if (!resolved) throw new Error(`Could not resolve ${JSON.stringify(selection)}`);
  return resolved;
}

const omega = () =>
  design({ personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', garmentId: 'royal-purple', size: 'XL' });
const mamie = () =>
  design({ personId: 'mamie-till-mobley', quoteId: 'mamie-till-mobley-let-the-people-see', garmentId: 'sand', size: 'M' });
const slogan = () =>
  design({ personId: 'mary-lou-allison-gardner-little', quoteId: 'sigma-gamma-rho-slogan', garmentId: 'royal-blue', size: 'L' });

const PORTRAIT: PortraitAsset = {
  light: '/portraits/test-person-light.webp',
  dark: '/portraits/test-person-dark.webp',
  alt: 'Halftone portrait used by the unit tests',
  credit: 'Test',
  sourceUrl: 'https://example.org/',
  license: 'Test asset',
};

const withPortrait = (d: ResolvedDesign): ResolvedDesign => ({ ...d, person: { ...d.person, portrait: PORTRAIT } });

function withGarment(d: ResolvedDesign, garmentId: string): ResolvedDesign {
  const garment = getGarment(garmentId)!;
  const quoteInk = pickInk(garment, d.organization);
  const portrait = pickPortraitInk(garment, d.organization, quoteInk);
  return {
    ...d,
    garment,
    ink: { ...quoteInk.ink, contrast: quoteInk.contrast },
    inkMode: getInkMode(quoteInk.ink.hex, garment.hex),
    portraitInk: { ...portrait.ink, contrast: portrait.contrast },
    portraitInkMode: getInkMode(portrait.ink.hex, garment.hex),
  };
}

/** PreviewPanel with real view state, like the customizer. */
function Panel({ d, initial = 'front' as PreviewView, placeholderText }: { d: ResolvedDesign | null; initial?: PreviewView; placeholderText?: string }) {
  const [view, setView] = useState<PreviewView>(initial);
  return <PreviewPanel design={d} view={view} onViewChange={setView} placeholderText={placeholderText} />;
}

describe('Divine Nine sleeves', () => {
  it('puts the Omega founding year on the screen-left sleeve (wearer’s right) and the Greek letters on screen right, on the front', () => {
    render(<ShirtPreview design={omega()} view="front" />);
    const right = screen.getByTestId('sleeve-wearer-right');
    const left = screen.getByTestId('sleeve-wearer-left');
    expect(right).toHaveTextContent('1911');
    expect(right).toHaveAttribute('data-side', 'screen-left');
    expect(left).toHaveTextContent('ΩΨΦ');
    expect(left).toHaveAttribute('data-side', 'screen-right');
    // Positioned on the left and right sleeves respectively.
    expect(parseFloat(right.style.left)).toBeLessThan(50);
    expect(parseFloat(left.style.left)).toBeGreaterThan(50);
  });

  it('labels the sleeve close-ups from the wearer’s point of view, in screen order', () => {
    render(<ShirtPreview design={omega()} view="sleeves" />);
    const figures = screen.getAllByRole('figure');
    expect(figures).toHaveLength(2);
    const [screenLeft, screenRight] = figures as [HTMLElement, HTMLElement];
    expect(screenLeft).toHaveAttribute('data-side', 'screen-left');
    expect(within(screenLeft).getByText("Wearer's right sleeve")).toBeInTheDocument();
    expect(within(screenLeft).getByTestId('sleeve-wearer-right')).toHaveTextContent('1911');
    expect(within(screenLeft).getByTestId('sleeve-wearer-right')).toHaveAttribute('data-side', 'screen-left');
    expect(within(screenRight).getByText("Wearer's left sleeve")).toBeInTheDocument();
    expect(within(screenRight).getByTestId('sleeve-wearer-left')).toHaveTextContent('ΩΨΦ');
    expect(within(screenRight).getByTestId('sleeve-wearer-left')).toHaveAttribute('data-side', 'screen-right');
    expect(screen.getByText('Shown facing the shirt.')).toBeInTheDocument();
  });

  it('uses each organization’s own year and letters', () => {
    render(<ShirtPreview design={slogan()} view="front" />);
    expect(screen.getByTestId('sleeve-wearer-right')).toHaveTextContent('1922');
    expect(screen.getByTestId('sleeve-wearer-left')).toHaveTextContent('ΣΓΡ');
  });
});

describe('Black History sleeves', () => {
  it('has no sleeve marks in the DOM on the front or in the sleeves view', () => {
    const { rerender } = render(<ShirtPreview design={mamie()} view="front" />);
    expect(screen.queryByTestId('sleeve-wearer-right')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sleeve-wearer-left')).not.toBeInTheDocument();

    rerender(<ShirtPreview design={mamie()} view="sleeves" />);
    expect(screen.queryByTestId('sleeve-wearer-right')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sleeve-wearer-left')).not.toBeInTheDocument();
    expect(screen.getByText('Black History designs have plain sleeves.')).toBeInTheDocument();
    expect(screen.getByText("Wearer's right sleeve")).toBeInTheDocument();
    expect(screen.getByText("Wearer's left sleeve")).toBeInTheDocument();
  });

  it('clears the sleeve marks when the design switches from a founder to Black History', () => {
    const { rerender } = render(<ShirtPreview design={omega()} view="sleeves" />);
    expect(screen.getByTestId('sleeve-wearer-right')).toBeInTheDocument();
    rerender(<ShirtPreview design={mamie()} view="sleeves" />);
    expect(screen.queryByTestId('sleeve-wearer-right')).not.toBeInTheDocument();
  });
});

describe('inside collar', () => {
  it('prints the two-line brand mark with the size, and updates when the size changes', () => {
    const d = omega();
    const { rerender } = render(<ShirtPreview design={d} view="collar" />);
    expect(screen.getByTestId('collar-line-1')).toHaveTextContent('JUST VINTAGE');
    expect(screen.getByTestId('collar-line-2')).toHaveTextContent('NOT FORGOTTEN');
    expect(screen.getByTestId('collar-size')).toHaveTextContent('XL');
    expect(screen.getByTestId('collar-size')).not.toHaveAttribute('data-placeholder');

    rerender(<ShirtPreview design={{ ...d, size: '2XL' }} view="collar" />);
    expect(screen.getByTestId('collar-size')).toHaveTextContent('2XL');
  });

  it('shows a muted Size placeholder until a size is chosen', () => {
    render(<ShirtPreview design={{ ...omega(), size: undefined }} view="collar" />);
    expect(screen.getByTestId('collar-size')).toHaveTextContent('Size');
    expect(screen.getByTestId('collar-size')).toHaveAttribute('data-placeholder', 'true');
  });

  it('prints in the design ink', () => {
    const d = omega();
    render(<ShirtPreview design={d} view="collar" />);
    const print = screen.getByTestId('collar-line-1').parentElement!;
    expect(print.style.color).toBe(hexToRgb(d.ink.hex));
  });
});

describe('front print', () => {
  it('prints the quote and the attribution in the design ink', () => {
    const d = omega();
    render(<ShirtPreview design={d} view="front" />);
    expect(screen.getByTestId('print-quote')).toHaveTextContent(d.quote!.text);
    expect(screen.getByTestId('print-attribution')).toHaveTextContent('Edgar Amos Love');
    expect(screen.getByTestId('print-area').style.color).toBe(hexToRgb(d.ink.hex));
    expect(screen.queryByTestId('print-label')).not.toBeInTheDocument();
  });

  it('labels a slogan and presents the founder as honored, never as the author', () => {
    render(<ShirtPreview design={slogan()} view="front" />);
    expect(screen.getByTestId('print-quote')).toHaveTextContent('Greater Service, Greater Progress');
    expect(screen.getByTestId('print-label')).toHaveTextContent('Sigma Gamma Rho slogan');
    expect(screen.getByTestId('print-attribution')).toHaveTextContent('Honoring founder Mary Lou Allison Gardner Little');
    expect(attributionText(slogan())).toBe('Honoring founder Mary Lou Allison Gardner Little');
    expect(describeFront(slogan())).toContain('Sigma Gamma Rho slogan');
    expect(describeFront(slogan())).not.toMatch(/by Mary Lou/);
  });

  it('still labels a slogan that is missing its label', () => {
    const d = slogan();
    render(<ShirtPreview design={{ ...d, quote: { ...d.quote!, label: undefined } }} view="front" />);
    expect(screen.getByTestId('print-label')).toHaveTextContent('Organization slogan');
    expect(screen.getByTestId('print-attribution')).toHaveTextContent(/^Honoring founder /);
  });

  it('shows the attribution and a placeholder before a quote is chosen', () => {
    const d = { ...omega(), quote: undefined };
    render(<ShirtPreview design={d} view="front" placeholderText="Choose a quote" />);
    expect(screen.queryByTestId('print-quote')).not.toBeInTheDocument();
    expect(screen.getByTestId('print-placeholder')).toHaveTextContent('Choose a quote');
    expect(screen.getByTestId('print-attribution')).toHaveTextContent('Edgar Amos Love');
  });

  it('draws a blank Sand shirt with a prompt for a null design', () => {
    const { rerender } = render(<ShirtPreview design={null} view="front" />);
    const shirt = screen.getByTestId('shirt-front');
    expect(shirt).toHaveAttribute('data-garment', 'sand');
    expect(shirt).toHaveAttribute('aria-label', expect.stringContaining('Blank Sand T-shirt'));
    expect(screen.getByTestId('print-placeholder')).toHaveTextContent('Choose a person to start your design.');
    expect(screen.queryByTestId('print-attribution')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sleeve-wearer-right')).not.toBeInTheDocument();

    rerender(<ShirtPreview design={null} view="front" placeholderText="Choose a person to begin" />);
    expect(screen.getByTestId('print-placeholder')).toHaveTextContent('Choose a person to begin');
  });

  it('is one accessible image with a description of the design', () => {
    render(<ShirtPreview design={omega()} view="front" />);
    const shirt = screen.getByRole('img', { name: /Royal Purple T-shirt front printed in Old Gold/ });
    expect(shirt).toHaveAttribute('data-testid', 'shirt-front');
    expect(shirt.getAttribute('aria-label')).toContain("1911 on the wearer's right sleeve and ΩΨΦ on the wearer's left sleeve");
  });
});

describe('portrait layer', () => {
  it('renders only when the person has a portrait', () => {
    const d = mamie();
    expect(d.person.portrait).toBeUndefined();
    const { rerender } = render(<ShirtPreview design={d} view="front" />);
    expect(screen.queryByTestId('print-portrait')).not.toBeInTheDocument();
    expect(screen.getByTestId('print-area')).toHaveAttribute('data-layout', 'type');

    rerender(<ShirtPreview design={withPortrait(d)} view="front" />);
    const portrait = screen.getByTestId('print-portrait');
    expect(portrait).toHaveAttribute('role', 'img');
    expect(portrait).toHaveAttribute('aria-label', PORTRAIT.alt);
    expect(screen.getByTestId('print-area')).toHaveAttribute('data-layout', 'portrait');
  });

  it('masks a solid portrait-ink layer with the dark mask on light garments and the light mask on dark garments', () => {
    const light = withPortrait(mamie()); // Sand: Brick Red quote, Near Black portrait (as on the approved mockups)
    expect(light.portraitInkMode).toBe('dark-on-light');
    expect(light.portraitInk.id).toBe('ink-black');
    const { rerender } = render(<ShirtPreview design={light} view="front" />);
    let portrait = screen.getByTestId('print-portrait');
    expect(portrait.style.backgroundColor).toBe(hexToRgb(light.portraitInk.hex));
    expect(portrait.style.maskImage).toContain(PORTRAIT.dark);
    expect(portrait.getAttribute('style')).toContain(PORTRAIT.dark);

    const dark = withPortrait(omega()); // Royal Purple: Old Gold quote and Old Gold portrait
    expect(dark.portraitInkMode).toBe('light-on-dark');
    rerender(<ShirtPreview design={dark} view="front" />);
    portrait = screen.getByTestId('print-portrait');
    expect(portrait.style.backgroundColor).toBe(hexToRgb(dark.portraitInk.hex));
    expect(portrait.style.maskImage).toContain(PORTRAIT.light);
  });

  it('uses the dark mask and a readable ink on the light Divine Nine garments', () => {
    for (const garmentId of ['bone', 'salmon-pink']) {
      const d = withPortrait(withGarment(omega(), garmentId));
      expect(d.inkMode, garmentId).toBe('dark-on-light');
      expect(d.portraitInkMode, garmentId).toBe('dark-on-light');
      expect(d.ink.contrast, garmentId).toBeGreaterThanOrEqual(4.5);
      expect(d.portraitInk.contrast, garmentId).toBeGreaterThanOrEqual(3);
      const { unmount } = render(<ShirtPreview design={d} view="front" />);
      expect(screen.getByTestId('print-portrait').style.maskImage, garmentId).toContain(PORTRAIT.dark);
      expect(screen.getByTestId('shirt-front')).toHaveAttribute('data-garment', garmentId);
      unmount();
    }
  });

  it('sits after the type in the print area, so it can never cover the quote', () => {
    render(<ShirtPreview design={withPortrait(omega())} view="front" />);
    const area = screen.getByTestId('print-area');
    const quote = screen.getByTestId('print-quote');
    const portrait = screen.getByTestId('print-portrait');
    expect(area).toContainElement(portrait);
    expect(quote.compareDocumentPosition(portrait) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('thumbnail variant', () => {
  it('always shows the front with no captions', () => {
    render(<ShirtPreview design={omega()} view="sleeves" variant="thumb" />);
    expect(screen.getByTestId('shirt-front')).toBeInTheDocument();
    expect(screen.queryByText('Shown facing the shirt.')).not.toBeInTheDocument();
    expect(screen.queryByRole('figure')).not.toBeInTheDocument();
    expect(screen.getByTestId('shirt-preview-front')).toHaveAttribute('data-variant', 'thumb');
  });
});

describe('PreviewPanel', () => {
  it('exposes every preview test ID for a Divine Nine design', () => {
    render(<Panel d={omega()} />);
    for (const id of [
      'preview',
      'preview-view-front',
      'preview-view-sleeves',
      'preview-view-collar',
      'preview-panel-front',
      'shirt-front',
      'print-area',
      'print-quote',
      'print-attribution',
      'sleeve-wearer-right',
      'sleeve-wearer-left',
      'ink-readout',
      'style-reference',
    ]) {
      expect(screen.getByTestId(id), id).toBeInTheDocument();
    }
    fireEvent.click(screen.getByTestId('preview-view-collar'));
    for (const id of ['preview-panel-collar', 'collar-line-1', 'collar-line-2', 'collar-size']) {
      expect(screen.getByTestId(id), id).toBeInTheDocument();
    }
  });

  it('renders only the active view', () => {
    render(<Panel d={omega()} />);
    expect(screen.getByTestId('preview-panel-front')).toBeInTheDocument();
    expect(screen.queryByTestId('preview-panel-sleeves')).not.toBeInTheDocument();
    expect(screen.queryByTestId('preview-panel-collar')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('preview-view-sleeves'));
    expect(screen.getByTestId('preview-panel-sleeves')).toBeInTheDocument();
    expect(screen.queryByTestId('preview-panel-front')).not.toBeInTheDocument();
    expect(screen.queryByTestId('shirt-front')).not.toBeInTheDocument();
    expect(screen.queryByTestId('collar-size')).not.toBeInTheDocument();
  });

  it('has a Preview heading at the requested level', () => {
    const d = omega();
    const { rerender } = render(<PreviewPanel design={d} view="front" onViewChange={() => undefined} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Preview' })).toBeInTheDocument();
    rerender(<PreviewPanel design={d} view="front" onViewChange={() => undefined} headingLevel={3} />);
    expect(screen.getByRole('heading', { level: 3, name: 'Preview' })).toBeInTheDocument();
    expect(screen.getByTestId('preview')).toHaveAccessibleName('Preview');
  });

  it('shows the ink name and contrast ratio', () => {
    const d = omega();
    render(<Panel d={d} />);
    expect(screen.getByTestId('ink-readout')).toHaveTextContent(`Ink: ${d.ink.name} · ${formatRatio(d.ink.contrast)} contrast`);
    expect(d.ink.name).toBe('Old Gold');
  });

  it('describes the whole design in visible text', () => {
    const d = omega();
    render(<Panel d={d} />);
    expect(screen.getByText(describeDesign(d))).toBeInTheDocument();
    expect(describeDesign(d)).toContain("Sleeves: 1911 on the wearer's right, ΩΨΦ on the wearer's left.");
    expect(describeDesign(mamie())).toContain('Sleeves: plain.');
  });

  it('offers the approved mockup as a style reference when there is no portrait, and hides it with a portrait', () => {
    const d = omega();
    const { unmount } = render(<Panel d={d} />);
    const ref = screen.getByTestId('style-reference');
    expect(ref).toHaveTextContent('Style reference: approved concept mockup');
    expect(within(ref).getByRole('img')).toHaveAttribute('src', d.person.mockup!.image);
    unmount();

    render(<Panel d={withPortrait(d)} />);
    expect(screen.queryByTestId('style-reference')).not.toBeInTheDocument();
  });

  it('picks the mockup, then the person’s collage, then an organization collage for founders without a mockup', () => {
    const edgar = omega().person;
    expect(getStyleReferences(edgar).map((r) => r.kind)).toEqual(['mockup', 'collage']);
    const founderWithoutMockup = { ...edgar, id: 'test-founder-without-mockup', mockup: undefined };
    const refs = getStyleReferences(founderWithoutMockup);
    expect(refs).toHaveLength(1);
    expect(refs[0]!.kind).toBe('collage');
    expect(refs[0]!.label).toMatch(/^Style reference: .+ collage$/);
    const noOrg = { ...mamie().person, id: 'test-person-nowhere', mockup: undefined };
    expect(getStyleReferences(noOrg)).toEqual([]);
  });

  it('falls back to the collage when the mockup image fails to load', () => {
    render(<Panel d={mamie()} />);
    const img = within(screen.getByTestId('style-reference')).getByRole('img');
    fireEvent.error(img);
    const ref = screen.getByTestId('style-reference');
    expect(ref).toHaveAttribute('data-kind', 'collage');
    expect(ref).toHaveTextContent(/Style reference: .+ collage/);
  });

  it('works as accessible tabs with arrow keys, Home and End, and a roving tabindex', () => {
    render(<Panel d={omega()} />);
    const tablist = screen.getByRole('tablist', { name: 'Preview views' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Front', 'Sleeves', 'Inside Collar']);
    const [front, sleeves, collar] = tabs as [HTMLElement, HTMLElement, HTMLElement];
    const selected = () => tabs.find((t) => t.getAttribute('aria-selected') === 'true');

    expect(selected()).toBe(front);
    expect(front).toHaveAttribute('tabindex', '0');
    expect(sleeves).toHaveAttribute('tabindex', '-1');
    expect(collar).toHaveAttribute('tabindex', '-1');
    const panel = screen.getByRole('tabpanel');
    expect(front).toHaveAttribute('aria-controls', panel.id);
    expect(panel).toHaveAttribute('aria-labelledby', front.id);

    front.focus();
    fireEvent.keyDown(front, { key: 'ArrowRight' });
    expect(sleeves).toHaveFocus();
    expect(selected()).toBe(sleeves);
    expect(sleeves).toHaveAttribute('tabindex', '0');
    expect(front).toHaveAttribute('tabindex', '-1');
    expect(screen.getByTestId('preview-panel-sleeves')).toHaveAttribute('aria-labelledby', sleeves.id);

    fireEvent.keyDown(sleeves, { key: 'End' });
    expect(collar).toHaveFocus();
    expect(selected()).toBe(collar);

    fireEvent.keyDown(collar, { key: 'ArrowRight' });
    expect(front).toHaveFocus();
    expect(selected()).toBe(front);

    fireEvent.keyDown(front, { key: 'ArrowLeft' });
    expect(collar).toHaveFocus();
    expect(selected()).toBe(collar);

    fireEvent.keyDown(collar, { key: 'Home' });
    expect(front).toHaveFocus();
    expect(selected()).toBe(front);
  });

  it('reports view changes to the parent and leaves other keys alone', () => {
    const onViewChange = vi.fn();
    render(<PreviewPanel design={omega()} view="front" onViewChange={onViewChange} />);
    const front = screen.getByTestId('preview-view-front');
    fireEvent.keyDown(front, { key: 'ArrowRight' });
    expect(onViewChange).toHaveBeenLastCalledWith('sleeves');
    fireEvent.keyDown(front, { key: 'Tab' });
    fireEvent.keyDown(front, { key: 'a' });
    expect(onViewChange).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('preview-view-collar'));
    expect(onViewChange).toHaveBeenLastCalledWith('collar');
    fireEvent.click(front);
    expect(onViewChange).toHaveBeenCalledTimes(2);
  });

  it('handles a null design', () => {
    render(<Panel d={null} placeholderText="Choose a person to begin" />);
    expect(screen.getByTestId('preview')).toBeInTheDocument();
    expect(screen.queryByTestId('ink-readout')).not.toBeInTheDocument();
    expect(screen.getByTestId('print-placeholder')).toHaveTextContent('Choose a person to begin');
    fireEvent.click(screen.getByTestId('preview-view-collar'));
    expect(screen.getByTestId('collar-size')).toHaveTextContent('Size');
  });

  it('never writes an em dash in the text or labels it renders', () => {
    const designs = [omega(), mamie(), slogan(), withPortrait(omega()), { ...omega(), quote: undefined }, null];
    for (const d of designs) {
      for (const view of ['front', 'sleeves', 'collar'] as const) {
        const { container, unmount } = render(<PreviewPanel design={d} view={view} onViewChange={() => undefined} />);
        const labels = Array.from(container.querySelectorAll('[aria-label]')).map((el) => el.getAttribute('aria-label'));
        const quoteText = d?.quote?.text ?? '';
        const text = (container.textContent ?? '').replace(quoteText, '');
        expect(text).not.toContain(EM_DASH);
        expect(labels.join(' ').replace(quoteText, '')).not.toContain(EM_DASH);
        unmount();
      }
    }
  });
});

describe('type sizing', () => {
  // The line count printed in the browser is measured by tests/e2e/preview-print.spec.ts;
  // here we check the limit the fit step is told to enforce, and the size estimate.
  it('asks the fit step to keep every short catalog quote on one or two lines', () => {
    for (const q of quotes) {
      const expected = q.text.length <= ONE_LINE_MAX ? 1 : q.text.length <= TWO_LINE_MAX ? 2 : undefined;
      expect(sizeQuote(q.text, false).maxLines, q.id).toBe(expected);
      expect(sizeQuote(q.text, true).maxLines, q.id).toBe(expected);
    }
    expect(sizeQuote('Three word test', false).maxLines).toBe(1);
  });

  it('estimates one or two lines for short quotes at the starting size', () => {
    for (const q of quotes.filter((x) => x.text.length <= TWO_LINE_MAX)) {
      expect(sizeQuote(q.text, false).lines, q.id).toBeLessThanOrEqual(2);
      expect(sizeQuote(q.text, true).lines, q.id).toBeLessThanOrEqual(2);
    }
    expect(sizeQuote('Three word test', false).lines).toBe(1);
  });

  it('sets one-liners to fit one line, and from two lines up never grows as a quote gets longer', () => {
    for (let length = 1; length <= ONE_LINE_MAX; length += 1) {
      expect(sizeQuote('x'.repeat(length), false).lines).toBe(1);
    }
    for (const typeOnly of [false, true]) {
      let previous = Infinity;
      for (let length = ONE_LINE_MAX + 1; length <= 260; length += 1) {
        const size = sizeQuote('x'.repeat(length), typeOnly).quote;
        expect(size, `length ${length}`).toBeLessThanOrEqual(previous + 1e-9);
        previous = size;
      }
    }
  });
});

describe('fit search', () => {
  /** A fake block whose height scales with --fit (natural height 300, width always fits). */
  function fakeBlock(naturalHeight: number) {
    const el = document.createElement('div');
    const fit = () => parseFloat(el.style.getPropertyValue('--fit') || '1');
    Object.defineProperty(el, 'scrollHeight', { get: () => naturalHeight * fit() });
    Object.defineProperty(el, 'scrollWidth', { get: () => 100 });
    Object.defineProperty(el, 'clientWidth', { get: () => 100 });
    return el;
  }

  it('leaves text that already fits at full size', () => {
    const el = fakeBlock(80);
    expect(fitBlock(el, 100)).toBe(1);
    expect(el.style.getPropertyValue('--fit')).toBe('1.0000');
  });

  it('finds close to the largest size that fits', () => {
    const el = fakeBlock(300);
    const fit = fitBlock(el, 120);
    // Within the half-pixel tolerance of the exact answer (0.4).
    expect(300 * fit).toBeLessThanOrEqual(120.5);
    expect(fit).toBeGreaterThan(0.39);
  });

  it('stops at the minimum instead of vanishing', () => {
    const el = fakeBlock(10000);
    expect(fitBlock(el, 50)).toBe(MIN_FIT);
  });
});

function hexToRgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}
