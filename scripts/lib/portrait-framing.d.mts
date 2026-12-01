/**
 * Types for portrait-framing.mjs, the checks and helpers for scripts/portrait-framing.json.
 * They let the unit tests (tests/unit/portrait-framing.test.ts) import the module under the
 * project's strict TypeScript settings.
 */
import type { FramingOverride, ToneSettings } from './portrait-halftone.mjs';

export declare const OVERRIDE_KEYS: string[];
export declare function overrideProblems(personId: string, entry: unknown, source?: string): string[];
export declare function checkFraming(framing: unknown, source?: string): Record<string, FramingOverride>;
export declare function toneFor(override?: FramingOverride, defaults?: ToneSettings): ToneSettings;
export declare function polygonsIn(
  polygons: number[][] | undefined,
  map: (fx: number, fy: number) => [number, number],
): number[][];
