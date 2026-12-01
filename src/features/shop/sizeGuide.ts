/**
 * Size guide numbers. These are sample measurements for a heavyweight garment-dyed tee; the final
 * numbers are confirmed when the garment supplier is chosen, and the page says so.
 * Inches, measured flat: chest across the front 1 inch below the armholes, body length from the
 * highest point of the shoulder to the hem.
 */
import type { SizeId } from '../../types/catalog';

export interface SizeMeasurement {
  size: SizeId;
  chestWidthIn: number;
  bodyLengthIn: number;
}

export const SIZE_GUIDE_NOTE =
  'Sample measurements for a heavyweight garment-dyed tee. Final measurements are confirmed when the garment supplier is chosen.';

export const SIZE_MEASUREMENTS: SizeMeasurement[] = [
  { size: 'S', chestWidthIn: 20, bodyLengthIn: 28 },
  { size: 'M', chestWidthIn: 22, bodyLengthIn: 29 },
  { size: 'L', chestWidthIn: 24, bodyLengthIn: 30 },
  { size: 'XL', chestWidthIn: 26, bodyLengthIn: 31 },
  { size: '2XL', chestWidthIn: 28, bodyLengthIn: 32 },
  { size: '3XL', chestWidthIn: 30, bodyLengthIn: 33 },
];

/** Inches to whole centimeters. */
export function toCm(inches: number): number {
  return Math.round(inches * 2.54);
}
