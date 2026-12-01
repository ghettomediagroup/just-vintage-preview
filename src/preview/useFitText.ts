/**
 * Shrink-to-fit for the printed quote block.
 *
 * Type sizes are set in container query units, so the print already scales with
 * the shirt. This hook only corrects what a length-based size cannot predict
 * (long words, real word breaks, many lines, font fallback): it writes a `--fit`
 * multiplier onto the block and binary-searches the largest value that keeps the
 * block inside its allotted height and width and, for short quotes, keeps the
 * quote within its line limit. It runs before paint (layout effect), again when
 * the limit element is resized, and once more when web fonts finish loading.
 */
import { useLayoutEffect, type RefObject } from 'react';

/** Smallest multiplier we allow, so even a very long quote stays printable. */
export const MIN_FIT = 0.3;
/**
 * A line limit may shrink the type to this share of the size that fits the
 * space. Short quotes only ever need a few percent (0.86 to 0.97 in the
 * catalog); past this, a third line reads better than tiny type.
 */
export const LINE_FIT_FLOOR = 0.7;
const STEPS = 9;

export interface FitOptions {
  /** Most lines the quote (`.jvp-print__quote` inside the block) may take. */
  maxLines?: number;
}

/** Rendered line count of a text element, from its height and line height. 0 when it has no layout. */
export function countLines(el: Element | null): number {
  if (!el) return 0;
  const height = el.getBoundingClientRect().height;
  if (!(height > 0)) return 0;
  const style = getComputedStyle(el);
  const fontSize = parseFloat(style.fontSize);
  let lineHeight = parseFloat(style.lineHeight);
  if (!style.lineHeight.endsWith('px')) {
    // A unitless value multiplies the font size; "normal" is about 1.2.
    lineHeight = (Number.isFinite(lineHeight) ? lineHeight : 1.2) * fontSize;
  }
  if (!(lineHeight > 0)) return 0;
  return Math.max(1, Math.round(height / lineHeight));
}

/**
 * Largest value in [lo, hi] for which `ok` holds, assuming `ok(lo)` holds and
 * `ok` only fails above some threshold. Leaves the block set to that value.
 */
function search(set: (value: number) => void, lo: number, hi: number, ok: () => boolean): number {
  for (let i = 0; i < STEPS; i += 1) {
    const mid = (lo + hi) / 2;
    set(mid);
    if (ok()) lo = mid;
    else hi = mid;
  }
  set(lo);
  return lo;
}

export function fitBlock(block: HTMLElement, allottedHeight: number, options: FitOptions = {}): number {
  const set = (value: number) => block.style.setProperty('--fit', value.toFixed(4));
  const boxFits = () =>
    block.scrollHeight <= allottedHeight + 0.5 && block.scrollWidth <= block.clientWidth + 0.5 && childrenFit(block);
  const { maxLines } = options;
  const quote = maxLines ? block.querySelector('.jvp-print__quote') : null;
  const linesFit = () => !quote || countLines(quote) <= maxLines!;

  set(1);
  if (allottedHeight <= 0) return 1;
  if (boxFits() && linesFit()) return 1;

  // The size that fits the space: the hard limit.
  let fit = 1;
  if (!boxFits()) {
    set(MIN_FIT);
    fit = search(set, MIN_FIT, 1, boxFits);
  }
  if (linesFit()) return fit;

  // A short quote wrapped onto an extra line: shrink a little more, within reason.
  const floor = Math.max(MIN_FIT, fit * LINE_FIT_FLOOR);
  set(floor);
  if (!linesFit()) {
    set(fit);
    return fit;
  }
  return search(set, floor, fit, () => linesFit() && boxFits());
}

/** A single long word can overflow its own line box even when the block looks fine. */
function childrenFit(block: HTMLElement): boolean {
  for (const child of Array.from(block.children)) {
    const el = child as HTMLElement;
    if (el.scrollWidth > el.clientWidth + 0.5) return false;
  }
  return true;
}

/**
 * @param blockRef element whose content must fit (its height is measured)
 * @param limitRef element that defines the available space (its height times `ratio`)
 * @param ratio share of the limit's height the block may use
 * @param key changes whenever the text or base sizes change
 * @param maxLines most lines the quote may take, when it is short
 */
export function useFitText(
  blockRef: RefObject<HTMLElement | null>,
  limitRef: RefObject<HTMLElement | null>,
  ratio: number,
  key: string,
  maxLines?: number,
): void {
  useLayoutEffect(() => {
    const block = blockRef.current;
    const limit = limitRef.current;
    if (!block || !limit) return;

    let lastHeight = -1;
    let lastWidth = -1;
    const run = (force = false) => {
      const height = limit.clientHeight;
      const width = limit.clientWidth;
      if (!force && height === lastHeight && width === lastWidth) return;
      lastHeight = height;
      lastWidth = width;
      if (height > 0) fitBlock(block, height * ratio, { maxLines });
    };
    run(true);

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => run());
      observer.observe(limit);
    }

    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    let cancelled = false;
    const refit = () => {
      if (!cancelled) run(true);
    };
    fonts?.ready.then(refit).catch(() => undefined);
    fonts?.addEventListener?.('loadingdone', refit);

    return () => {
      cancelled = true;
      observer?.disconnect();
      fonts?.removeEventListener?.('loadingdone', refit);
    };
  }, [blockRef, limitRef, ratio, key, maxLines]);
}
