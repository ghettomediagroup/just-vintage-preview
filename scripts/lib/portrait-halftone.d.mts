/**
 * Types for portrait-halftone.mjs, the image math behind scripts/process-portraits.mjs.
 * They let the unit tests (tests/unit/portrait-halftone.test.ts) import the module under
 * the project's strict TypeScript settings.
 */

export declare const OUTPUT_WIDTH: number;
export declare const OUTPUT_HEIGHT: number;
export declare const HEAD_TOP_FRACTION: number;
export declare const FACE_WIDTH_FRACTION: number;
export declare const HEAD_WIDTH_FRACTION: number;
export declare const FILL_BOTTOM_FRACTION: number;
export declare const MAX_FILL_ZOOM: number;
export declare const CUT_FADE_FRACTION: number;

export declare function clamp01(x: number): number;
export declare function smoothstep(edge0: number, edge1: number, x: number): number;
export declare function remap01(x: number, lo: number, hi: number): number;

export declare function seedFromString(text: string): number;
export declare function createRandom(seed: number): () => number;

export declare function gaussianBlur(data: ArrayLike<number>, width: number, height: number, sigma: number): Float32Array;
export declare function erode(data: ArrayLike<number>, width: number, height: number, radius: number): Float32Array;
export declare function weightedPercentiles(
  values: ArrayLike<number>,
  weights: ArrayLike<number> | null | undefined,
  fractions: number[],
  bins?: number,
): number[];

export declare function euclideanSpot(u: number, v: number): number;

export interface DotScreen {
  kind: 'dots';
  cellPx: number;
  angle: number;
  period: number;
  samples: number;
  tile: Float32Array;
}

export interface GrainScreen {
  kind: 'grain';
  grainPx: number;
  scale: number;
  width: number;
  height: number;
  thresholds: Float32Array;
}

export type HalftoneScreen = DotScreen | GrainScreen;

export declare function createDotScreen(options?: { cellPx?: number; superSample?: number }): DotScreen;
export declare function createGrainScreen(options: {
  width: number;
  height: number;
  grainPx?: number;
  seed?: number;
  scale?: number;
}): GrainScreen;
export declare function applyScreen(
  coverage: ArrayLike<number>,
  width: number,
  height: number,
  screen: HalftoneScreen,
): Uint8Array;

export interface PixelRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface FadeEllipse {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  inner?: number;
  outer?: number;
}

export interface FadeOptions {
  bottomStart?: number;
  bottomEnd?: number;
  side?: number;
  top?: number;
  shoulder?: { cx: number; cy: number; rx: number; ry: number; inner: number; outer: number } | null;
  valid?: PixelRect | null;
  validFade?: { top: number; side: number; bottom: number };
  vignette?: FadeEllipse | null;
}

export declare function buildFadeMask(width: number, height: number, options?: FadeOptions): Float32Array;

export declare function pointInPolygon(x: number, y: number, points: ArrayLike<number>): boolean;
export declare function rasterizePolygons(
  polygons: ArrayLike<number>[] | null | undefined,
  width: number,
  height: number,
  options?: { feather?: number; superSample?: number },
): Float32Array;
export declare function regionMask(
  width: number,
  height: number,
  options?: { keep?: ArrayLike<number>[]; erase?: ArrayLike<number>[]; feather?: number },
): Float32Array;

export declare function fillRegions(
  luma: ArrayLike<number>,
  matte: ArrayLike<number> | null,
  region: ArrayLike<number>,
  width: number,
  height: number,
  options?: { sigmas?: number[] },
): Float32Array;

export interface FaceBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One entry of scripts/portrait-framing.json (see docs/portrait-pipeline.md). */
export interface FramingOverride {
  note?: string;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  vignette?: boolean;
  /** [start, end] of the bottom fade as fractions of the frame height. */
  fadeBottom?: [number, number];
  /** End the print at this line of the photo (a fraction of its height); the frame zooms in to fill. */
  endAt?: number;
  /** Polygons as flat [x0, y0, x1, y1, ...] lists in fractions of the photo. */
  erase?: number[][];
  keep?: number[][];
  /** Polygons painted over with the subject's surrounding tone (thin props in front of the body). */
  fill?: number[][];
  /** CLAHE mix, 0 to 1. */
  contrast?: number;
  tone?: { light?: Partial<ToneCurve>; dark?: Partial<ToneCurve> };
}

export interface Framing {
  scale: number;
  left: number;
  top: number;
  headTop: number;
  centerX: number;
  method: 'face' | 'silhouette' | 'full-frame';
  fillZoom: number;
  /** Where the subject, the photo or the `endAt` line ends in the frame, in output px. */
  bustBottom: number;
  /** Where the `endAt` line falls in the frame, in output px (null without `endAt`). */
  cutY: number | null;
}

export declare function computeFraming(input: {
  alpha: Uint8Array | null;
  width: number;
  height: number;
  faces?: FaceBox[];
  override?: FramingOverride;
  outputWidth?: number;
  outputHeight?: number;
}): Framing;

export declare function cutFade(cutY: number, outputHeight?: number): { bottomStart: number; bottomEnd: number };

export declare function splitLumaAndMatte(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  options?: { useAlpha?: boolean; fringe?: number; choke?: number; feather?: number },
): { luma: Float32Array; matte: Float32Array };

export declare function stretchLevels(
  luma: ArrayLike<number>,
  weights: ArrayLike<number> | null,
  options?: { low?: number; high?: number },
): { luma: Float32Array; lo: number; hi: number };

export declare function unsharp(
  luma: ArrayLike<number>,
  width: number,
  height: number,
  options?: { sigma?: number; amount?: number },
): Float32Array;

export interface ToneCurve {
  black: number;
  white: number;
  gamma: number;
  /** Least coverage anywhere inside the subject, 0 to 0.3 (default 0). */
  tint?: number;
}

export interface ToneSettings {
  light: ToneCurve;
  dark: ToneCurve;
  floor: number;
  ceiling: number;
}

export declare const TONE_DEFAULTS: ToneSettings;

export declare function coverageMaps(
  luma: ArrayLike<number>,
  matte: ArrayLike<number>,
  fade: ArrayLike<number>,
  tone?: ToneSettings,
): { light: Float32Array; dark: Float32Array };
