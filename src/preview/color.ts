/**
 * Small color helpers for the garment drawing. Shading is drawn with black and
 * white at low opacity so one drawing works for every garment color; the tone
 * only decides how strong those overlays are.
 */
import { parseHex, relativeLuminance } from '../lib/contrast';

export function mixHex(a: string, b: string, t: number): string {
  const ca = parseHex(a);
  const cb = parseHex(b);
  const mixed = ca.map((v, i) => Math.round(v + (cb[i]! - v) * t));
  return `#${mixed.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export interface GarmentTone {
  /** Sand, Bone White, Salmon Pink and similar. */
  light: boolean;
  /** Multipliers for the black (shadow) and white (highlight) overlays. */
  shadow: number;
  highlight: number;
  /** Opacity of the washed-cotton texture layers. */
  washDark: number;
  washLight: number;
}

/** 0 for grays, up to 1 for fully saturated colors. */
export function chroma(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
}

export function garmentTone(hex: string): GarmentTone {
  const lum = relativeLuminance(hex);
  // White wash over a strong color reads as chalk (Royal Blue, Cardinal Red), so saturated garments get less of it.
  const tint = 1 - 0.6 * chroma(hex);
  if (lum > 0.25) {
    // Light garments: shadows read strongly, so keep them soft; whites barely show.
    return { light: true, shadow: 0.62, highlight: 0.7, washDark: 0.5, washLight: +(0.85 * tint).toFixed(3) };
  }
  if (lum < 0.03) {
    // Very dark garments (Washed Black, Royal Purple): a little more light wash lifts the fabric.
    return { light: false, shadow: 1.2, highlight: 1.15, washDark: 0.7, washLight: +(0.9 * tint).toFixed(3) };
  }
  return { light: false, shadow: 1, highlight: 1, washDark: 0.75, washLight: +(0.8 * tint).toFixed(3) };
}
