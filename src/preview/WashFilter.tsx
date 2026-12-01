/**
 * Washed-cotton texture as one SVG filter: a fine heather grain plus a soft,
 * large-scale mineral-wash mottle. The output is black and white at low
 * opacity, so it sits on any garment color. Apply it to a single rect per
 * drawing so the browser renders the filter once.
 *
 * The approved photographs show a subtle wash: the grain stays fine and faint,
 * and the mottle is a gentle cloudiness rather than distinct blotches, so the
 * mottle uses two soft octaves at low strength.
 */
import type { GarmentTone } from './color';

interface WashFilterProps {
  id: string;
  width: number;
  height: number;
  tone: GarmentTone;
  /** Zoom factor of the drawing (sleeve close-ups) so the grain stays fine on screen. */
  zoom?: number;
  /** Base frequency of the fine grain, per user unit. */
  grain?: number;
  /** Base frequency of the mottle, per user unit. */
  mottle?: number;
  seed?: number;
}

const f = (value: number) => +value.toFixed(4);

export function WashFilter({ id, width, height, tone, zoom = 1, grain = 0.32, mottle = 0.028, seed = 3 }: WashFilterProps) {
  // Noise channels sit around 0.5; each layer prints only one side of it, at these strengths.
  const grainDark = f(0.5 * tone.washDark);
  const grainLight = f(0.26 * tone.washLight);
  const mottleLight = f(0.13 * tone.washLight);
  const mottleDark = f(0.2 * tone.washDark);
  return (
    <filter
      id={id}
      filterUnits="userSpaceOnUse"
      x="0"
      y="0"
      width={width}
      height={height}
      colorInterpolationFilters="sRGB"
    >
      <feTurbulence type="fractalNoise" baseFrequency={f(grain * zoom)} numOctaves={1} seed={seed + 5} result="grain" />
      <feColorMatrix
        in="grain"
        type="matrix"
        values={`0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${grainDark} 0 0 0 ${f(-grainDark * 0.5)}`}
        result="grainDark"
      />
      <feColorMatrix
        in="grain"
        type="matrix"
        values={`0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  ${-grainLight} 0 0 0 ${f(grainLight * 0.5)}`}
        result="grainLight"
      />
      <feTurbulence
        type="fractalNoise"
        baseFrequency={`${f(mottle * zoom)} ${f(mottle * 1.35 * zoom)}`}
        numOctaves={2}
        seed={seed}
        result="mottle"
      />
      <feColorMatrix
        in="mottle"
        type="matrix"
        values={`0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  ${mottleLight} 0 0 0 ${f(-mottleLight * 0.5)}`}
        result="mottleLight"
      />
      <feColorMatrix
        in="mottle"
        type="matrix"
        values={`0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${-mottleDark} 0 0 0 ${f(mottleDark * 0.5)}`}
        result="mottleDark"
      />
      <feMerge>
        <feMergeNode in="mottleDark" />
        <feMergeNode in="mottleLight" />
        <feMergeNode in="grainDark" />
        <feMergeNode in="grainLight" />
      </feMerge>
    </filter>
  );
}
