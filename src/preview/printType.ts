/**
 * Picks the starting type size for the front print from the length of the text.
 *
 * Sizes are in container query units of the shirt (1cqi = 1% of the shirt width).
 * The size falls with the square root of the length, so quotes cover a similar
 * area of the chest like the approved mockups, with a gentler falloff for long
 * quotes so they stay readable. Caps keep very short lines on one line and short
 * quotes on two balanced lines, and from two lines up a longer quote is never set
 * larger than a shorter one.
 *
 * These sizes are estimates from an average character width. The fit step
 * (useFitText) measures the real text and enforces `maxLines`: real word breaks
 * can leave one line longer than average, and the browser would then wrap a
 * short quote onto a third line.
 */
import { PRINT_AREA } from './geometry';

export interface PrintSizes {
  /** Quote size, cqi. */
  quote: number;
  /** Attribution size, cqi. */
  attribution: number;
  /**
   * Estimated line count at this size, from the average character width. Only
   * an estimate: the rendered count depends on the words (see `maxLines`).
   */
  lines: number;
  /** Most lines the quote may take, enforced by the fit step: 1 up to ONE_LINE_MAX, 2 up to TWO_LINE_MAX. */
  maxLines?: number;
}

/** Average advance of Source Serif 4 Bold (optical size 20) per character, in em. Measured on catalog quotes. */
export const AVG_CHAR_EM = 0.465;
/** Share of the print width a balanced line may fill before wrapping. */
const LINE_FILL = 0.9;
/** Chest coverage constant: quote size = COVERAGE / sqrt(length). */
const COVERAGE = 31.8;
/** Past this length the size falls more slowly. */
const LONG = 80;

export const MIN_QUOTE = 2.4;
export const MAX_QUOTE = 6.6;
/** Quotes up to this length stay on one line. */
export const ONE_LINE_MAX = 20;
/** Quotes up to this length stay on two lines (the approved mockups set longer quotes on three). */
export const TWO_LINE_MAX = 48;

/** Attribution limits, cqi. The approved mockups print the name at about 3.3 to 3.9% of the shirt width. */
export const MIN_ATTRIBUTION = 3;
export const MAX_ATTRIBUTION = 3.9;

const LINE_WIDTH = PRINT_AREA.width * LINE_FILL;

/** Largest size at which `length` characters fit on `lines` balanced lines. */
function capForLines(length: number, lines: number): number {
  return (LINE_WIDTH * lines) / (length * AVG_CHAR_EM);
}

export function sizeQuote(text: string, typeOnly: boolean): PrintSizes {
  const length = Math.max(1, text.trim().length);
  const boost = typeOnly ? 1.28 : 1;
  const coverage =
    length <= LONG
      ? COVERAGE / Math.sqrt(length)
      : (COVERAGE / Math.sqrt(LONG)) * Math.pow(LONG / length, 0.35);
  let quote = Math.min(MAX_QUOTE * (typeOnly ? 1.1 : 1), Math.max(MIN_QUOTE, coverage * boost));
  if (length <= ONE_LINE_MAX) quote = Math.min(quote, capForLines(length, 1));
  else if (length <= TWO_LINE_MAX) quote = Math.min(quote, capForLines(length, 2));
  // Past the two-line range, never print larger than the longest two-line quote,
  // so from two lines up a longer quote is never set bigger than a shorter one.
  else quote = Math.min(quote, capForLines(TWO_LINE_MAX, 2));
  // The name reads at a steady size like the mockups, but never larger than the quote above it.
  const attribution = Math.min(quote, Math.min(MAX_ATTRIBUTION, Math.max(MIN_ATTRIBUTION, quote * 0.75)));
  // The small allowance keeps a size capped for exactly two lines from rounding up to three.
  const lines = Math.max(1, Math.ceil((length * AVG_CHAR_EM * quote) / LINE_WIDTH - 1e-9));
  const maxLines = length <= ONE_LINE_MAX ? 1 : length <= TWO_LINE_MAX ? 2 : undefined;
  return { quote: round(quote), attribution: round(attribution), lines, maxLines };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
