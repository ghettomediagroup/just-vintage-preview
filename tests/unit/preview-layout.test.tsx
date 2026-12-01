/**
 * Front print layout and polish: print area geometry, the line limit in the fit
 * search, measured portrait ink, portrait inks in the readout and descriptions,
 * the compact phone panel, mockup notes in the style reference, collar
 * lettering per collage, placeholders in full ink, the raster wear texture, and
 * lab fixtures kept out of the production build.
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import type { DraftSelection, PortraitAsset, PreviewView, ResolvedDesign } from '../../src/types/catalog';
import { getPerson } from '../../src/data/catalog';
import { resolveDesign } from '../../src/lib/resolveDesign';
import { PreviewPanel, ShirtPreview } from '../../src/preview';
import { collarStyle } from '../../src/preview/collarStyle';
import { describeDesign, describeFront } from '../../src/preview/describe';
import { HEM_L, NECKLINE_Y, PRINT_AREA, SHIRT_H, SHIRT_W, TYPE_AREA } from '../../src/preview/geometry';
import {
  DEFAULT_EXTENT,
  combineExtents,
  extentFromAlpha,
  isPlausible,
  portraitExtents,
  resetInkExtentCache,
} from '../../src/preview/inkExtent';
import { MAX_ATTRIBUTION, MIN_ATTRIBUTION, sizeQuote } from '../../src/preview/printType';
import { LINE_FIT_FLOOR, countLines, fitBlock } from '../../src/preview/useFitText';
import { COMPACT_QUERY } from '../../src/preview/PreviewPanel';
import { standInPortrait, withPortrait as labWithPortrait, withTestText } from '../../src/preview/lab/fixtures';

const root = path.resolve(__dirname, '../..');

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetInkExtentCache();
});

function design(selection: DraftSelection): ResolvedDesign {
  const resolved = resolveDesign(selection);
  if (!resolved) throw new Error(`Could not resolve ${JSON.stringify(selection)}`);
  return resolved;
}

const omega = () =>
  design({ personId: 'edgar-amos-love', quoteId: 'edgar-amos-love-shining-light', garmentId: 'royal-purple', size: 'XL' });
const mamie = () =>
  design({ personId: 'mamie-till-mobley', quoteId: 'mamie-till-mobley-let-the-people-see', garmentId: 'sand', size: 'M' });

const PORTRAIT: PortraitAsset = {
  light: '/portraits/test-person-light.webp',
  dark: '/portraits/test-person-dark.webp',
  alt: 'Halftone portrait used by the unit tests',
  credit: 'Test',
  sourceUrl: 'https://example.org/',
  license: 'Test asset',
};
const withPortrait = (d: ResolvedDesign): ResolvedDesign => ({ ...d, person: { ...d.person, portrait: PORTRAIT } });

function Panel({ d, initial = 'front' as PreviewView }: { d: ResolvedDesign | null; initial?: PreviewView }) {
  const [view, setView] = useState<PreviewView>(initial);
  return <PreviewPanel design={d} view={view} onViewChange={setView} />;
}

/** Makes window.matchMedia report phone width (or not) for the compact panel. */
function mockPhone(matches: boolean) {
  const fake = (query: string) => ({
    matches: query === COMPACT_QUERY ? matches : false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  });
  vi.stubGlobal('matchMedia', fake);
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: fake });
}

describe('print geometry', () => {
  it('starts a portrait design well below the collar and runs its print area to the hem', () => {
    const topY = (PRINT_AREA.top / 100) * SHIRT_H;
    const gapBelowNeck = (topY - NECKLINE_Y) / SHIRT_W;
    // The approved mockups start the quote 13% to 21% of the shirt width below the neckline.
    expect(gapBelowNeck).toBeGreaterThanOrEqual(0.13);
    expect(gapBelowNeck).toBeLessThanOrEqual(0.2);
    const bottomY = ((PRINT_AREA.top + PRINT_AREA.height) / 100) * SHIRT_H;
    expect(bottomY).toBeGreaterThan(HEM_L[1]);
    expect(bottomY).toBeLessThanOrEqual(845);
  });

  it('centers a type-only design on the chest, clear of the collar', () => {
    const center = TYPE_AREA.top + TYPE_AREA.height / 2;
    expect(center).toBeGreaterThanOrEqual(37);
    expect(center).toBeLessThanOrEqual(44);
    expect((TYPE_AREA.top / 100) * SHIRT_H).toBeGreaterThan(NECKLINE_Y + 60);
    expect(TYPE_AREA.left).toBe(PRINT_AREA.left);
    expect(TYPE_AREA.width).toBe(PRINT_AREA.width);
  });

  it('places the print area by layout', () => {
    const { rerender } = render(<ShirtPreview design={mamie()} view="front" />);
    const area = () => screen.getByTestId('print-area');
    expect(area()).toHaveAttribute('data-layout', 'type');
    expect(area().style.top).toBe(`${TYPE_AREA.top}%`);
    expect(area().style.height).toBe(`${TYPE_AREA.height}%`);
    rerender(<ShirtPreview design={withPortrait(mamie())} view="front" />);
    expect(area()).toHaveAttribute('data-layout', 'portrait');
    expect(area().style.top).toBe(`${PRINT_AREA.top}%`);
    expect(area().style.height).toBe(`${PRINT_AREA.height}%`);
  });
});

describe('attribution size', () => {
  it('reads at the mockups’ steady size, but never larger than the quote', () => {
    for (const length of [5, 13, 20, 30, 48, 60, 90, 140, 260]) {
      for (const typeOnly of [false, true]) {
        const sizes = sizeQuote('x'.repeat(length), typeOnly);
        expect(sizes.attribution, `length ${length}`).toBeLessThanOrEqual(sizes.quote);
        expect(sizes.attribution).toBeLessThanOrEqual(MAX_ATTRIBUTION);
        if (sizes.quote >= MIN_ATTRIBUTION) expect(sizes.attribution).toBeGreaterThanOrEqual(MIN_ATTRIBUTION);
      }
    }
    // A two-line quote like Frederick Douglass's prints the name at about 3.5% of the shirt width.
    const douglass = sizeQuote('Power concedes nothing without a demand.', false);
    expect(douglass.attribution).toBeGreaterThanOrEqual(3.4);
  });
});

describe('fit search line limit', () => {
  /**
   * A fake block whose quote wraps to `linesAt(fit)` lines of 20px. Its height
   * shrinks with --fit; the width always fits.
   */
  function fakeBlock(linesAt: (fit: number) => number, naturalHeight = 100) {
    const block = document.createElement('div');
    const quote = document.createElement('p');
    quote.className = 'jvp-print__quote';
    quote.style.lineHeight = '20px';
    block.appendChild(quote);
    // Computed styles need the element in the document.
    document.body.appendChild(block);
    const fit = () => parseFloat(block.style.getPropertyValue('--fit') || '1');
    Object.defineProperty(block, 'scrollHeight', { get: () => naturalHeight * fit() });
    Object.defineProperty(block, 'scrollWidth', { get: () => 100 });
    Object.defineProperty(block, 'clientWidth', { get: () => 100 });
    quote.getBoundingClientRect = () => ({ height: linesAt(fit()) * 20 }) as DOMRect;
    return { block, quote };
  }

  it('counts rendered lines from the height and line height', () => {
    const el = document.createElement('p');
    document.body.appendChild(el);
    el.style.lineHeight = '20px';
    el.getBoundingClientRect = () => ({ height: 61 }) as DOMRect;
    expect(countLines(el)).toBe(3);
    el.style.lineHeight = '1.25';
    el.style.fontSize = '16px';
    expect(countLines(el)).toBe(3);
    el.getBoundingClientRect = () => ({ height: 0 }) as DOMRect;
    expect(countLines(el)).toBe(0);
    expect(countLines(null)).toBe(0);
  });

  it('shrinks a short quote just enough to come back to its line limit', () => {
    // Three lines at full size, two from 0.96 down (like "Freedom Is a Constant Struggle").
    const { block, quote } = fakeBlock((fit) => (fit > 0.96 ? 3 : 2));
    const fit = fitBlock(block, 1000, { maxLines: 2 });
    expect(fit).toBeLessThanOrEqual(0.96);
    expect(fit).toBeGreaterThan(0.94);
    expect(countLines(quote)).toBe(2);
  });

  it('leaves the size alone without a line limit, or when the quote already fits it', () => {
    const wraps = (fit: number) => (fit > 0.96 ? 3 : 2);
    expect(fitBlock(fakeBlock(wraps).block, 1000)).toBe(1);
    expect(fitBlock(fakeBlock(() => 2).block, 1000, { maxLines: 2 })).toBe(1);
  });

  it('prefers an extra line to type shrunk past the floor', () => {
    const { block } = fakeBlock((fit) => (fit > LINE_FIT_FLOOR - 0.1 ? 3 : 2));
    expect(fitBlock(block, 1000, { maxLines: 2 })).toBe(1);
  });

  it('applies the line limit on top of the space limit', () => {
    // The block needs 0.5 to fit its space, and two lines need 0.45 or less.
    const { block, quote } = fakeBlock((fit) => (fit > 0.45 ? 3 : 2), 300);
    const fit = fitBlock(block, 150, { maxLines: 2 });
    expect(fit).toBeLessThanOrEqual(0.45);
    expect(fit).toBeGreaterThan(0.42);
    expect(countLines(quote)).toBe(2);
  });
});

describe('portrait ink extent', () => {
  /** Alpha rows for a W x H mask with ink between rows `from` and `to` (inclusive). */
  function alphaRows(width: number, height: number, from: number, to: number, stride = 1, offset = 0): Uint8ClampedArray {
    const data = new Uint8ClampedArray(width * height * stride);
    for (let y = from; y <= to; y += 1) for (let x = 0; x < width; x += 2) data[(y * width + x) * stride + offset] = 255;
    return data;
  }

  it('finds the first and last rows with ink, with a row of margin', () => {
    const extent = extentFromAlpha(alphaRows(10, 20, 2, 15), 10, 20)!;
    expect(extent.top).toBeCloseTo(1 / 20);
    expect(extent.bottom).toBeCloseTo(17 / 20);
    const rgba = extentFromAlpha(alphaRows(10, 20, 2, 15, 4, 3), 10, 20, 4, 3)!;
    expect(rgba).toEqual(extent);
  });

  it('rejects empty, solid and implausible masks', () => {
    expect(extentFromAlpha(new Uint8ClampedArray(200), 10, 20)).toBeNull();
    expect(extentFromAlpha(new Uint8ClampedArray(200).fill(255), 10, 20)).toBeNull();
    expect(extentFromAlpha(alphaRows(10, 20, 17, 19), 10, 20)).toBeNull();
    expect(isPlausible({ top: 0.06, bottom: 0.94 })).toBe(true);
    expect(isPlausible({ top: 0.5, bottom: 0.94 })).toBe(false);
  });

  it('combines both masks and falls back to the contract values', () => {
    expect(combineExtents({ top: 0.06, bottom: 0.56 }, { top: 0.07, bottom: 0.65 })).toEqual({ top: 0.06, bottom: 0.65 });
    expect(combineExtents(null, undefined)).toEqual(DEFAULT_EXTENT);
    expect(portraitExtents(null, { top: 0.1, bottom: 0.8 })).toEqual({ light: { top: 0.1, bottom: 0.8 }, dark: { top: 0.1, bottom: 0.8 } });
    expect(portraitExtents(null, null).light).toEqual(DEFAULT_EXTENT);
  });

  it('measures both masks, keeps the portrait hidden until then, and stands the mask on show on the hem', async () => {
    // Fake image loading and canvas reads: the light mask ends at row 69 of 120, the dark one at row 89.
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      decoding = 'auto';
      private url = '';
      set src(value: string) {
        this.url = value;
        setTimeout(() => this.onload?.(), 0);
      }
      get src() {
        return this.url;
      }
    }
    vi.stubGlobal('Image', FakeImage);
    let drawn = '';
    const ctx = {
      drawImage: (img: FakeImage) => {
        drawn = img.src;
      },
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        data: alphaRows(w, h, 7, drawn.includes('-light') ? 69 : 89, 4, 3),
      }),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);

    const d = withPortrait(omega()); // Royal Purple: light mask on show
    render(<ShirtPreview design={d} view="front" />);
    const portrait = screen.getByTestId('print-portrait');
    expect(portrait).toHaveAttribute('data-extent', 'pending');
    await waitFor(() => expect(portrait).toHaveAttribute('data-extent', 'ready'));
    // Scale from both masks (rows 6 to 91 of 120), position from the light mask (ends at row 71).
    expect(parseFloat(portrait.style.getPropertyValue('--ink-span'))).toBeCloseTo((91 - 6) / 120, 2);
    expect(parseFloat(portrait.style.getPropertyValue('--ink-end'))).toBeCloseTo(71 / 120, 2);
  });
});

describe('portrait ink in the readout and descriptions', () => {
  it('names the portrait ink when it differs from the quote ink', () => {
    const d = withPortrait(mamie()); // Sand: Brick Red quote, Near Black portrait
    expect(d.portraitInk.name).toBe('Near Black');
    expect(describeFront(d)).toContain('Halftone portrait of Mamie Till-Mobley below the quote, printed in Near Black.');
    expect(describeDesign(d)).toContain('Halftone portrait below, in Near Black.');
    render(<Panel d={d} />);
    expect(screen.getByTestId('ink-readout')).toHaveTextContent(`Ink: ${d.ink.name}`);
    expect(screen.getByTestId('portrait-ink-readout')).toHaveTextContent('Portrait: Near Black');
  });

  it('says nothing extra when the portrait prints in the quote ink, or without a portrait', () => {
    const d = withPortrait(omega()); // Omega: Old Gold for both
    expect(d.portraitInk.id).toBe(d.ink.id);
    expect(describeDesign(d)).toContain('Halftone portrait below.');
    expect(describeFront(d)).toContain('below the quote.');
    const { unmount } = render(<Panel d={d} />);
    expect(screen.queryByTestId('portrait-ink-readout')).not.toBeInTheDocument();
    unmount();
    render(<Panel d={mamie()} />);
    expect(screen.queryByTestId('portrait-ink-readout')).not.toBeInTheDocument();
  });
});

describe('compact phone panel', () => {
  it('puts the description in a disclosure and keeps the shirt fully described', () => {
    mockPhone(true);
    const d = mamie();
    render(<Panel d={d} />);
    expect(screen.getByTestId('preview')).toHaveClass('jvp-panel--compact');
    const summary = screen.getByText('Design details');
    const details = summary.closest('details')!;
    expect(details).not.toHaveAttribute('open');
    expect(within(details).getByText(describeDesign(d))).toBeInTheDocument();
    // The description wrapper keeps its class, so pages that restyle it still find it.
    expect(details.parentElement).toHaveClass('jvp-panel__desc');
    expect(screen.getByTestId('shirt-front')).toHaveAttribute('aria-label', describeFront(d));
  });

  it('shrinks the style reference to a thumbnail and one line, with the explanation on demand', () => {
    mockPhone(true);
    render(<Panel d={mamie()} />);
    const ref = screen.getByTestId('style-reference');
    expect(ref).toHaveClass('jvp-ref--compact');
    expect(within(ref).getByRole('img')).toBeInTheDocument();
    const more = within(ref).getByText('About this reference').closest('details')!;
    expect(within(more).getByText(/is not ready yet/)).toBeInTheDocument();
  });

  it('shows the plain description and full style reference on wider screens', () => {
    mockPhone(false);
    const d = mamie();
    render(<Panel d={d} />);
    expect(screen.getByTestId('preview')).not.toHaveClass('jvp-panel--compact');
    expect(screen.queryByText('Design details')).not.toBeInTheDocument();
    expect(screen.getByText(describeDesign(d)).closest('details')).toBeNull();
    expect(screen.getByTestId('style-reference')).not.toHaveClass('jvp-ref--compact');
  });
});

describe('mockup notes in the style reference', () => {
  const withNote = () => {
    const ali = getPerson('muhammad-ali')!;
    expect(ali.mockupNote).toBeTruthy();
    expect(ali.portrait).toBeUndefined();
    return design({ personId: ali.id, quoteId: ali.featuredQuoteId });
  };

  it('captions the approved mockup with the note when its line differs from the documented quote', () => {
    const d = withNote();
    render(<Panel d={d} />);
    const ref = screen.getByTestId('style-reference');
    expect(ref).toHaveAttribute('data-kind', 'mockup');
    expect(within(ref).getByText(d.person.mockupNote!)).toBeInTheDocument();
  });

  it('keeps the note with the collage fallback and inside the phone disclosure', () => {
    const d = withNote();
    const { unmount } = render(<Panel d={d} />);
    fireEvent.error(within(screen.getByTestId('style-reference')).getByRole('img'));
    expect(screen.getByTestId('style-reference')).toHaveAttribute('data-kind', 'collage');
    expect(within(screen.getByTestId('style-reference')).getByText(d.person.mockupNote!)).toBeInTheDocument();
    unmount();

    mockPhone(true);
    render(<Panel d={d} />);
    const more = within(screen.getByTestId('style-reference')).getByText('About this reference').closest('details')!;
    expect(within(more).getByText(d.person.mockupNote!)).toBeInTheDocument();
  });

  it('shows no note for a person whose mockup matches the documented quote', () => {
    render(<Panel d={mamie()} />);
    expect(screen.getByTestId('style-reference').querySelector('.jvp-ref__note')).toBeNull();
  });
});

describe('collar lettering per collage', () => {
  it('follows the approved collage of the design', () => {
    expect(collarStyle(mamie())).toBe('heritage');
    expect(collarStyle(null)).toBe('heritage');
    expect(collarStyle(omega())).toBe('omega');
    expect(collarStyle(design({ personId: 'ethel-hedgeman-lyle' }))).toBe('spaced');
    expect(collarStyle(design({ personId: 'henry-arthur-callis' }))).toBe('spaced');
    expect(collarStyle(design({ personId: 'arizona-cleaver-stemons' }))).toBe('classic');
    expect(collarStyle(design({ personId: 'mary-lou-allison-gardner-little' }))).toBe('classic');
  });

  it('prints rules beside the size only on the Omega collar', () => {
    const { container, rerender } = render(<ShirtPreview design={mamie()} view="collar" />);
    expect(container.querySelector('[data-collar-style]')).toHaveAttribute('data-collar-style', 'heritage');
    expect(container.querySelectorAll('.jvp-collar__rule')).toHaveLength(0);
    expect(screen.getByTestId('collar-line-1')).toHaveTextContent('JUST VINTAGE');
    expect(screen.getByTestId('collar-line-2')).toHaveTextContent('NOT FORGOTTEN');
    expect(screen.getByTestId('collar-size')).toHaveTextContent('M');
    rerender(<ShirtPreview design={omega()} view="collar" />);
    expect(container.querySelector('[data-collar-style]')).toHaveAttribute('data-collar-style', 'omega');
    expect(container.querySelectorAll('.jvp-collar__rule')).toHaveLength(2);
  });
});

describe('preview stylesheet', () => {
  const css = fs.readFileSync(path.join(root, 'src/preview/preview.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  /** Declarations of every rule whose selector list includes `selector`. */
  const rulesFor = (selector: string) =>
    Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
      .filter(([, selectors]) => selectors!.split(',').some((s) => s.trim() === selector))
      .map(([, , body]) => body!);

  it('prints placeholders and prompts in full ink, never faded', () => {
    for (const selector of ['.jvp-print__quote--placeholder', '.jvp-print__prompt', '.jvp-collar__size--placeholder']) {
      const bodies = rulesFor(selector);
      expect(bodies.length, selector).toBeGreaterThan(0);
      for (const body of bodies) expect(body, selector).not.toMatch(/opacity/);
    }
  });

  it('wears the type with a raster tile instead of an SVG turbulence filter', () => {
    expect(css).not.toMatch(/feTurbulence/);
    expect(css).toMatch(/url\('\.\/wear-tile\.png'\)/);
    const tile = fs.readFileSync(path.join(root, 'src/preview/wear-tile.png'));
    expect(tile.subarray(1, 4).toString('latin1')).toBe('PNG');
    // IHDR: width and height, big-endian, at bytes 16 and 20.
    expect(tile.readUInt32BE(16)).toBe(256);
    expect(tile.readUInt32BE(20)).toBe(256);
  });

  it('never lets the measured type transition', () => {
    const bodies = rulesFor('.jvp-print__block *');
    expect(bodies.join(' ')).toMatch(/transition-property:\s*none/);
  });
});

describe('screen-print wear', () => {
  it('applies to the type zone of a full preview, not to the portrait or thumbnails', () => {
    const { container, rerender } = render(<ShirtPreview design={withPortrait(omega())} view="front" />);
    const worn = container.querySelector('.jvp-worn')!;
    expect(worn).toHaveClass('jvp-print__zone');
    expect(worn).toContainElement(screen.getByTestId('print-quote'));
    expect(worn).not.toContainElement(screen.getByTestId('print-portrait'));
    expect(screen.getByTestId('print-area')).not.toHaveClass('jvp-worn');
    rerender(<ShirtPreview design={withPortrait(omega())} view="front" variant="thumb" />);
    expect(container.querySelector('.jvp-worn')).toBeNull();
  });
});

describe('preview lab fixtures', () => {
  it('ship nothing in public/ and use catalog portraits', () => {
    expect(fs.existsSync(path.join(root, 'public/portraits/_lab'))).toBe(false);
    const fixtures = fs.readFileSync(path.join(root, 'src/preview/lab/fixtures.ts'), 'utf8');
    expect(fixtures).not.toMatch(/_lab/);
    const douglass = design({ personId: 'frederick-douglass' });
    expect(labWithPortrait(douglass).person.portrait).toEqual(douglass.person.portrait);
    const standIn = labWithPortrait(mamie()).person.portrait!;
    expect(standIn.alt).toBe('Stand-in portrait for a layout test');
    expect(standIn.light).toMatch(/^\/portraits\/[a-z0-9-]+-light\.webp$/);
    expect(standInPortrait().alt).toBe('Stand-in portrait for a layout test');
  });

  it('mark test sentences with a fixture name and a stand-in portrait label', () => {
    const d = withTestText(design({ personId: 'frederick-douglass' }), 'Three word test');
    expect(d.person.displayName).toBe('Lab Fixture Name');
    expect(d.person.portrait?.alt).toBe('Stand-in portrait for a layout test');
    expect(d.quote?.sourceTitle).toBe('Preview lab test sentence');
  });
});
