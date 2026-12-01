/**
 * Where the ink of a portrait starts and ends, measured from its masks, so the
 * front print can stand every portrait on the hem the way the approved mockups
 * do. The masks follow one framing contract (head top about 6% from the top),
 * but they dissolve at different heights: the portrait pipeline ends some prints
 * early, above hands, props or lettering. Both masks of a portrait are measured:
 * their combined extent sets the size, so a portrait prints at the same scale on
 * light and dark garments, and the mask on show sets how low it stands.
 *
 * Each mask is measured once per page (results are cached by URL). Where it
 * cannot be measured (no canvas, a blocked or randomized canvas read, a failed
 * download), the contract values are used.
 */
import { useEffect, useState } from 'react';
import type { PortraitAsset } from '../types/catalog';

export interface InkExtent {
  /** First row with visible ink, as a share of the mask height. */
  top: number;
  /** End of the last row with visible ink, as a share of the mask height. */
  bottom: number;
}

/** The framing contract: head top 6% from the top, fade finished by about 94%. */
export const DEFAULT_EXTENT: Readonly<InkExtent> = { top: 0.06, bottom: 0.94 };

/** A row counts as ink when its mean coverage passes this (2%, like the pipeline's own checks). */
const ROW_THRESHOLD = 0.02;
/** Measuring resolution. The masks are 800 x 960; an eighth keeps it cheap and precise to about 1%. */
const SAMPLE_W = 100;
const SAMPLE_H = 120;
/**
 * Rows of safety margin at each end. Averaging rows can hide the faint first
 * and last rows of ink, and a head top read too low would be clipped.
 */
const MARGIN_ROWS = 1;
/** Give up on a mask that has not loaded by then and use the contract values. */
const TIMEOUT_MS = 6000;

/**
 * Extent of the ink in an alpha channel stored row by row. `stride` and
 * `offset` read one channel out of interleaved data (RGBA: stride 4, offset 3).
 * Returns null when there is no ink or the result is not a believable portrait,
 * for example a canvas read that a privacy setting turned into solid color.
 */
export function extentFromAlpha(
  data: ArrayLike<number>,
  width: number,
  height: number,
  stride = 1,
  offset = 0,
): InkExtent | null {
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    let sum = 0;
    const row = y * width;
    for (let x = 0; x < width; x += 1) sum += data[(row + x) * stride + offset]!;
    if (sum / width / 255 > ROW_THRESHOLD) {
      if (top < 0) top = y;
      bottom = y;
    }
  }
  if (top < 0) return null;
  const extent = {
    top: Math.max(0, top - MARGIN_ROWS) / height,
    bottom: Math.min(height, bottom + 1 + MARGIN_ROWS) / height,
  };
  return isPlausible(extent) ? extent : null;
}

/** A head and shoulders portrait starts near the top, ends well below it, and never covers the whole frame. */
export function isPlausible({ top, bottom }: InkExtent): boolean {
  if (!(top >= 0 && bottom <= 1 && bottom > top)) return false;
  if (top > 0.35 || bottom < 0.45 || bottom - top < 0.3) return false;
  return !(top < 0.01 && bottom > 0.99);
}

/** Combined extent of the masks that could be measured, or the contract values when none could. */
export function combineExtents(...extents: Array<InkExtent | null | undefined>): InkExtent {
  const found = extents.filter((e): e is InkExtent => Boolean(e));
  if (found.length === 0) return { ...DEFAULT_EXTENT };
  return {
    top: Math.min(...found.map((e) => e.top)),
    bottom: Math.max(...found.map((e) => e.bottom)),
  };
}

const measured = new Map<string, InkExtent | null>();
const pending = new Map<string, Promise<InkExtent | null>>();
/** Bumped by a reset, so a measurement still in flight cannot write into the fresh cache. */
let generation = 0;

function canMeasure(): boolean {
  return typeof window !== 'undefined' && typeof Image !== 'undefined' && typeof document !== 'undefined';
}

function readMask(img: HTMLImageElement): InkExtent | null {
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_W;
  canvas.height = SAMPLE_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, SAMPLE_W, SAMPLE_H);
  const { data } = ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H);
  return extentFromAlpha(data, SAMPLE_W, SAMPLE_H, 4, 3);
}

/** Measures one mask (cached by URL). Resolves null when it cannot be measured. */
export function measureMask(url: string): Promise<InkExtent | null> {
  if (measured.has(url)) return Promise.resolve(measured.get(url)!);
  const inFlight = pending.get(url);
  if (inFlight) return inFlight;
  const started = generation;
  const promise = new Promise<InkExtent | null>((resolve) => {
    if (!canMeasure()) {
      resolve(null);
      return;
    }
    const img = new Image();
    const timer = window.setTimeout(() => resolve(null), TIMEOUT_MS);
    img.decoding = 'async';
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        resolve(readMask(img));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  }).then((extent) => {
    if (started === generation) {
      measured.set(url, extent);
      pending.delete(url);
    }
    return extent;
  });
  pending.set(url, promise);
  return promise;
}

/** Ink extents of a portrait's two masks. */
export interface PortraitExtents {
  light: InkExtent;
  dark: InkExtent;
}

/**
 * Both masks' extents, each falling back to the other mask's and then to the
 * contract values when it could not be measured.
 */
export function portraitExtents(light: InkExtent | null | undefined, dark: InkExtent | null | undefined): PortraitExtents {
  return {
    light: { ...(light ?? dark ?? DEFAULT_EXTENT) },
    dark: { ...(dark ?? light ?? DEFAULT_EXTENT) },
  };
}

function knownExtents(portrait: PortraitAsset): PortraitExtents | undefined {
  if (!measured.has(portrait.light) || !measured.has(portrait.dark)) return undefined;
  return portraitExtents(measured.get(portrait.light), measured.get(portrait.dark));
}

/**
 * The measured ink extents of a portrait's masks. Undefined while they are
 * being measured (the caller keeps the portrait hidden meanwhile, so it never
 * jumps), and always undefined without a portrait.
 */
export function usePortraitExtents(portrait: PortraitAsset | undefined): PortraitExtents | undefined {
  const key = portrait ? `${portrait.light}\n${portrait.dark}` : '';
  const [state, setState] = useState<{ key: string; extents?: PortraitExtents }>(() => ({
    key,
    extents: portrait ? knownExtents(portrait) : undefined,
  }));

  useEffect(() => {
    if (!portrait || knownExtents(portrait)) return;
    let alive = true;
    Promise.all([measureMask(portrait.light), measureMask(portrait.dark)]).then(([light, dark]) => {
      if (alive) setState({ key, extents: portraitExtents(light, dark) });
    });
    return () => {
      alive = false;
    };
    // The key covers both mask URLs, so it stands in for the portrait object.
  }, [key]);

  if (!portrait) return undefined;
  return knownExtents(portrait) ?? (state.key === key ? state.extents : undefined);
}

/** Test hook: forget every measurement. */
export function resetInkExtentCache(): void {
  generation += 1;
  measured.clear();
  pending.clear();
}
