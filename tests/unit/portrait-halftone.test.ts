// @vitest-environment node
/**
 * Image math behind the portrait masks (scripts/lib/portrait-halftone.mjs): the halftone
 * screens print the tone they are given, the fades dissolve to nothing at the frame edges,
 * framing puts the top of the head 6% from the top at a consistent size, correction regions
 * cut softly, and cutout fringes cannot print halos.
 */
import { describe, expect, it } from 'vitest';
import {
  CUT_FADE_FRACTION,
  FACE_WIDTH_FRACTION,
  FILL_BOTTOM_FRACTION,
  HEAD_TOP_FRACTION,
  MAX_FILL_ZOOM,
  OUTPUT_HEIGHT,
  OUTPUT_WIDTH,
  TONE_DEFAULTS,
  applyScreen,
  buildFadeMask,
  computeFraming,
  coverageMaps,
  createDotScreen,
  createGrainScreen,
  createRandom,
  cutFade,
  fillRegions,
  pointInPolygon,
  rasterizePolygons,
  regionMask,
  seedFromString,
  splitLumaAndMatte,
} from '../../scripts/lib/portrait-halftone.mjs';

const HEAD_TOP_PX = HEAD_TOP_FRACTION * OUTPUT_HEIGHT;

function meanAlpha(alpha: Uint8Array): number {
  let sum = 0;
  for (const value of alpha) sum += value;
  return sum / (alpha.length * 255);
}

/**
 * A 400x600 matte of a bust: an elliptical head (top at row 75) on a neck and shoulders that
 * widen to the full width. `bottom` cuts the matte off, like a tightly cropped photo.
 */
function bustMatte(bottom = 600): Uint8Array {
  const width = 400;
  const alpha = new Uint8Array(width * 600);
  for (let y = 0; y < bottom; y++) {
    for (let x = 0; x < width; x++) {
      const head = ((x - 200) / 60) ** 2 + ((y - 150) / 75) ** 2 <= 1;
      const neck = y >= 215 && y < 260 && Math.abs(x - 200) <= 28;
      const shoulders = y >= 260 && Math.abs(x - 200) <= Math.min(200, 80 + (y - 260) * 1.2);
      if (head || neck || shoulders) alpha[y * width + x] = 255;
    }
  }
  return alpha;
}
const FACE = { x: 155, y: 110, width: 90, height: 100 };

describe('dot screen', () => {
  const screen = createDotScreen({ cellPx: 6.36, superSample: 4 });

  it('is a 45 degree screen of about 6.4 px cells that repeats every 9 px', () => {
    expect(screen.period).toBe(9);
    expect(screen.cellPx).toBeCloseTo(6.364, 2);
    const coverage = new Float32Array(36 * 36).fill(0.3);
    const alpha = applyScreen(coverage, 36, 36, screen);
    for (let y = 0; y < 27; y++) {
      for (let x = 0; x < 27; x++) {
        expect(alpha[y * 36 + x + 9]).toBe(alpha[y * 36 + x]);
        expect(alpha[(y + 9) * 36 + x]).toBe(alpha[y * 36 + x]);
      }
    }
  });

  it('grows round dots from the cell centers and leaves the cell corners empty in light tones', () => {
    const coverage = new Float32Array(18 * 18).fill(0.2);
    const alpha = applyScreen(coverage, 18, 18, screen);
    expect(alpha[4 * 18 + 0]).toBe(255); // pixel (0, 4) holds a dot center
    expect(alpha[4 * 18 + 4]).toBe(0); // pixel (4, 4) is a cell corner
  });

  it('prints the tone it is given (tone calibrated)', () => {
    for (const tone of [0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95]) {
      const coverage = new Float32Array(90 * 90).fill(tone);
      expect(Math.abs(meanAlpha(applyScreen(coverage, 90, 90, screen)) - tone)).toBeLessThan(0.015);
    }
  });

  it('keeps bare garment bare and solid ink solid', () => {
    expect(meanAlpha(applyScreen(new Float32Array(81), 9, 9, screen))).toBe(0);
    expect(meanAlpha(applyScreen(new Float32Array(81).fill(1), 9, 9, screen))).toBe(1);
  });
});

describe('grain screen', () => {
  it('prints the tone it is given and is reproducible', () => {
    const make = () => createGrainScreen({ width: 160, height: 160, grainPx: 1.2, seed: 7, scale: 2 });
    const screen = make();
    for (const tone of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const coverage = new Float32Array(160 * 160).fill(tone);
      expect(Math.abs(meanAlpha(applyScreen(coverage, 160, 160, screen)) - tone)).toBeLessThan(0.02);
    }
    const coverage = new Float32Array(160 * 160).fill(0.4);
    expect(applyScreen(coverage, 160, 160, make())).toEqual(applyScreen(coverage, 160, 160, screen));
  });
});

describe('fade mask', () => {
  const w = OUTPUT_WIDTH;
  const h = OUTPUT_HEIGHT;
  const at = (fade: Float32Array, x: number, y: number) => fade[y * w + x];

  it('dissolves to nothing at the edges and over the bottom quarter', () => {
    const fade = buildFadeMask(w, h);
    expect(at(fade, 400, 300)).toBeCloseTo(1, 5);
    for (let x = 0; x < w; x++) expect(at(fade, x, h - 1)).toBe(0);
    for (const [x, y] of [[0, 0], [w - 1, 0], [0, 600], [w - 1, 600]]) expect(at(fade, x, y)).toBeLessThan(0.001);
    let previous = Infinity;
    for (let y = Math.round(h * 0.74); y < h; y++) {
      expect(at(fade, 400, y)).toBeLessThanOrEqual(previous + 1e-6);
      previous = at(fade, 400, y);
    }
    expect(at(fade, 400, Math.round(h * 0.86))).toBeGreaterThan(0.2);
    expect(at(fade, 400, Math.round(h * 0.86))).toBeLessThan(0.8);
  });

  it('fades out before any edge of the photo that falls inside the frame', () => {
    const fade = buildFadeMask(w, h, { valid: { x0: 100, y0: 0, x1: 700, y1: 700 } });
    expect(at(fade, 50, 400)).toBe(0);
    expect(at(fade, 400, 699)).toBeLessThan(0.01);
    expect(at(fade, 400, 750)).toBe(0);
    expect(at(fade, 400, 300)).toBeCloseTo(1, 5);
  });

  it('ends the fade at an endAt cut line', () => {
    const { bottomStart, bottomEnd } = cutFade(0.8 * h);
    expect(bottomEnd).toBeCloseTo(0.8, 6);
    expect(bottomStart).toBeCloseTo(0.8 - CUT_FADE_FRACTION, 6);
    const fade = buildFadeMask(w, h, { bottomStart, bottomEnd });
    for (let y = Math.ceil(0.8 * h); y < h; y++) expect(at(fade, 400, y)).toBe(0);
    expect(at(fade, 400, Math.round((bottomStart - 0.02) * h))).toBeGreaterThan(0.95);
    // A line below the frame keeps the default end of the fade.
    expect(cutFade(1.2 * h).bottomEnd).toBe(0.985);
  });

  it('adds an oval vignette for photos without a cutout', () => {
    const fade = buildFadeMask(w, h, { vignette: { cx: 400, cy: 499, rx: 416, ry: 499, inner: 0.62, outer: 1 } });
    expect(at(fade, 400, 1)).toBeLessThan(0.01);
    expect(at(fade, 400, 350)).toBeCloseTo(1, 5);
  });
});

describe('framing', () => {
  const base = { width: 400, height: 600, faces: [FACE] };

  it('puts the top of the head 6% from the top and centers the head', () => {
    const framing = computeFraming({ ...base, alpha: bustMatte() });
    expect(framing.method).toBe('face');
    expect(framing.fillZoom).toBe(1);
    expect(framing.scale * FACE.width).toBeCloseTo(FACE_WIDTH_FRACTION * OUTPUT_WIDTH, 5);
    expect(Math.abs((75 - framing.top) * framing.scale - HEAD_TOP_PX)).toBeLessThan(8);
    expect((200 - framing.left) * framing.scale).toBeCloseTo(OUTPUT_WIDTH / 2, 5);
  });

  it('zooms a slightly short photo until the shoulders reach the bottom fade', () => {
    const framing = computeFraming({ ...base, alpha: bustMatte(330) });
    expect(framing.fillZoom).toBeGreaterThan(1.05);
    expect(framing.fillZoom).toBeLessThan(MAX_FILL_ZOOM);
    expect(Math.abs((330 - framing.top) * framing.scale - 0.93 * OUTPUT_HEIGHT)).toBeLessThan(10);
    expect(Math.abs((75 - framing.top) * framing.scale - HEAD_TOP_PX)).toBeLessThan(10);
  });

  it('zooms a photo cropped under the chin until the bust fills the frame', () => {
    const framing = computeFraming({ ...base, alpha: bustMatte(300) });
    expect(framing.fillZoom).toBeGreaterThan(1.2);
    expect(framing.fillZoom).toBeLessThan(MAX_FILL_ZOOM);
    expect(framing.bustBottom).toBeCloseTo(FILL_BOTTOM_FRACTION * OUTPUT_HEIGHT, 0);
    expect(Math.abs((75 - framing.top) * framing.scale - HEAD_TOP_PX)).toBeLessThan(10);
  });

  it('caps the zoom so a face never prints more than 45% larger than the standard', () => {
    expect(MAX_FILL_ZOOM).toBeLessThanOrEqual(1.5);
    const framing = computeFraming({ ...base, alpha: bustMatte(240) });
    expect(framing.fillZoom).toBe(MAX_FILL_ZOOM);
    expect(framing.scale * FACE.width).toBeCloseTo(FACE_WIDTH_FRACTION * OUTPUT_WIDTH * MAX_FILL_ZOOM, 5);
    expect(framing.bustBottom).toBeLessThan(FILL_BOTTOM_FRACTION * OUTPUT_HEIGHT);
    expect(Math.abs((75 - framing.top) * framing.scale - HEAD_TOP_PX)).toBeLessThan(10);
  });

  it('zooms until an endAt cut line above props reaches the bottom fade, and reports where it falls', () => {
    const auto = computeFraming({ ...base, alpha: bustMatte() });
    expect(auto.cutY).toBeNull();
    // A cut line at half the photo height (props below it) lands at about 75% of the frame at
    // the standard size, so the frame zooms in until it reaches the fill target.
    const framing = computeFraming({ ...base, alpha: bustMatte(), override: { endAt: 0.5 } });
    expect(framing.fillZoom).toBeGreaterThan(1);
    expect(framing.cutY).toBeCloseTo(FILL_BOTTOM_FRACTION * OUTPUT_HEIGHT, 0);
    expect(framing.bustBottom).toBeCloseTo(FILL_BOTTOM_FRACTION * OUTPUT_HEIGHT, 0);
    expect(Math.abs((75 - framing.top) * framing.scale - HEAD_TOP_PX)).toBeLessThan(10);
    // A cut line that already sits low in the frame needs no zoom.
    const low = computeFraming({ ...base, alpha: bustMatte(), override: { endAt: 0.99 } });
    expect(low.fillZoom).toBe(1);
    expect(low.cutY ?? 0).toBeGreaterThan(OUTPUT_HEIGHT);
  });

  it('applies a size correction before the fill zoom, so a corrected tight photo still fills', () => {
    const plain = computeFraming({ ...base, alpha: bustMatte(330) });
    const corrected = computeFraming({ ...base, alpha: bustMatte(330), override: { scale: 0.9 } });
    expect(corrected.bustBottom).toBeCloseTo(plain.bustBottom, 3);
    expect(corrected.scale).toBeCloseTo(plain.scale, 6);
    expect(corrected.fillZoom).toBeCloseTo(plain.fillZoom / 0.9, 6);
  });

  it('only zooms to the end of an early bottom fade', () => {
    const framing = computeFraming({ ...base, alpha: bustMatte(300), override: { fadeBottom: [0.5, 0.7] } });
    expect(framing.fillZoom).toBe(1);
    expect(framing.scale * FACE.width).toBeCloseTo(FACE_WIDTH_FRACTION * OUTPUT_WIDTH, 5);
  });

  it('applies per-person overrides around the head anchor', () => {
    const auto = computeFraming({ ...base, alpha: bustMatte() });
    const framing = computeFraming({ ...base, alpha: bustMatte(), override: { scale: 1.25, offsetX: 40, offsetY: -10 } });
    expect(framing.scale).toBeCloseTo(auto.scale * 1.25, 6);
    expect((framing.centerX - framing.left) * framing.scale).toBeCloseTo(OUTPUT_WIDTH / 2 + 40, 5);
    expect((framing.headTop - framing.top) * framing.scale).toBeCloseTo(HEAD_TOP_PX - 10, 5);
  });

  it('estimates the head from the silhouette when no face was detected', () => {
    const framing = computeFraming({ alpha: bustMatte(), width: 400, height: 600 });
    expect(framing.method).toBe('silhouette');
    expect(Math.abs((75 - framing.top) * framing.scale - HEAD_TOP_PX)).toBeLessThan(8);
    expect((200 - framing.left) * framing.scale).toBeCloseTo(OUTPUT_WIDTH / 2, 0);
  });

  it('frames from the face alone when the photo could not be cut out', () => {
    const face = { x: 100, y: 200, width: 80, height: 90 };
    const framing = computeFraming({ alpha: null, width: 400, height: 600, faces: [face] });
    expect(framing.method).toBe('face');
    expect(framing.headTop).toBeCloseTo(200 - 0.42 * 90, 5);
    expect(framing.centerX).toBeCloseTo(140, 5);
    expect(computeFraming({ alpha: null, width: 400, height: 600 }).method).toBe('full-frame');
  });
});

describe('regions', () => {
  const sum = (data: Float32Array) => data.reduce((a, b) => a + b, 0);

  it('tests points against convex and concave polygons', () => {
    const square = [0, 0, 10, 0, 10, 10, 0, 10];
    expect(pointInPolygon(5, 5, square)).toBe(true);
    expect(pointInPolygon(15, 5, square)).toBe(false);
    const notch = [0, 0, 10, 0, 10, 3, 3, 3, 3, 7, 10, 7, 10, 10, 0, 10];
    expect(pointInPolygon(1, 5, notch)).toBe(true);
    expect(pointInPolygon(6, 5, notch)).toBe(false);
  });

  it('rasterizes polygons with anti-aliased edges, combined as a union', () => {
    const rect = rasterizePolygons([[10, 10, 30, 10, 30, 20, 10, 20]], 40, 40);
    expect(sum(rect)).toBeCloseTo(200, 0);
    expect(rect[15 * 40 + 20]).toBe(1);
    expect(rect[5 * 40 + 5]).toBe(0);
    const half = rasterizePolygons([[10.5, 10, 30, 10, 30, 20, 10.5, 20]], 40, 40);
    expect(half[15 * 40 + 10]).toBeCloseTo(0.5, 5);
    const union = rasterizePolygons([[0, 0, 20, 0, 20, 20, 0, 20], [10, 10, 30, 10, 30, 30, 10, 30]], 40, 40);
    expect(Math.max(...union)).toBe(1);
    expect(sum(union)).toBeCloseTo(400 + 400 - 100, 0);
  });

  it('feathers region edges so a cut never reads as a hard line', () => {
    const soft = rasterizePolygons([[10, 10, 30, 10, 30, 30, 10, 30]], 40, 40, { feather: 2 });
    expect(sum(soft)).toBeCloseTo(400, -1);
    expect(soft[20 * 40 + 9]).toBeGreaterThan(0.05);
    expect(soft[20 * 40 + 9]).toBeLessThan(0.5);
    expect(soft[20 * 40 + 20]).toBeCloseTo(1, 2);
  });

  it('keeps only the keep regions and removes the erase regions', () => {
    const keep = [[0, 0, 30, 0, 30, 30, 0, 30]];
    const erase = [[10, 10, 20, 10, 20, 20, 10, 20]];
    const mask = regionMask(40, 40, { keep, erase });
    expect(mask[5 * 40 + 5]).toBe(1);
    expect(mask[15 * 40 + 15]).toBe(0);
    expect(mask[35 * 40 + 35]).toBe(0);
    expect(Math.min(...regionMask(40, 40))).toBe(1);
    const erased = regionMask(40, 40, { erase });
    expect(erased[15 * 40 + 15]).toBe(0);
    expect(erased[35 * 40 + 35]).toBe(1);
  });
});

describe('fill regions', () => {
  it('paints over a thin bright rod with the tone around it and leaves the rest alone', () => {
    const size = 60;
    const luma = new Float32Array(size * size).fill(0.2);
    for (let y = 10; y < 50; y++) for (let x = 28; x < 32; x++) luma[y * size + x] = 0.95; // a light rod in a dark coat
    luma[5 * size + 5] = 0.7; // a detail outside the region must survive
    const region = rasterizePolygons([[26, 8, 34, 8, 34, 52, 26, 52]], size, size);
    const out = fillRegions(luma, null, region, size, size);
    for (let y = 12; y < 48; y++) for (let x = 28; x < 32; x++) expect(Math.abs(out[y * size + x] - 0.2)).toBeLessThan(0.02);
    expect(out[5 * size + 5]).toBeCloseTo(0.7, 6);
    expect(out[30 * size + 10]).toBeCloseTo(0.2, 6);
  });

  it('only borrows tone from the subject, not the background around it', () => {
    const size = 60;
    const luma = new Float32Array(size * size).fill(1); // white backdrop
    const matte = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < 40; x++) { matte[y * size + x] = 1; luma[y * size + x] = 0.3; }
    for (let y = 20; y < 40; y++) for (let x = 34; x < 38; x++) luma[y * size + x] = 0.9; // rod near the subject edge
    const region = rasterizePolygons([[33, 18, 39, 18, 39, 42, 33, 42]], size, size);
    const out = fillRegions(luma, matte, region, size, size);
    for (let y = 22; y < 38; y++) expect(Math.abs(out[y * size + 36] - 0.3)).toBeLessThan(0.03);
  });
});

describe('edge cleanup and tone', () => {
  it('replaces the background-colored fringe of a cutout with the subject tone (no halo)', () => {
    const size = 120;
    const rgba = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const r = Math.hypot(x + 0.5 - 60, y + 0.5 - 60);
        const p = (y * size + x) * 4;
        const value = r < 30 ? 50 : 230; // dark subject, light background
        rgba[p] = rgba[p + 1] = rgba[p + 2] = value;
        rgba[p + 3] = r < 33 ? 255 : 0; // the matte runs 3 px past the subject
      }
    }
    const { luma, matte } = splitLumaAndMatte(rgba, size, size);
    const ring: number[] = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const r = Math.hypot(x + 0.5 - 60, y + 0.5 - 60);
        if (r > 30.5 && r < 32.5) ring.push(luma[y * size + x]);
      }
    }
    expect(Math.max(...ring)).toBeLessThan(0.35);
    expect(matte[60 * size + 60]).toBeCloseTo(1, 3);
    expect(matte[60 * size + 105]).toBeLessThan(0.01);
  });

  it('puts light ink on highlights and dark ink on shadows, and nothing outside the print', () => {
    const n = 101;
    const luma = Float32Array.from({ length: n }, (_, i) => i / (n - 1));
    const ones = new Float32Array(n).fill(1);
    const { light, dark } = coverageMaps(luma, ones, ones);
    for (let i = 1; i < n; i++) {
      expect(light[i]).toBeGreaterThanOrEqual(light[i - 1]);
      expect(dark[i]).toBeLessThanOrEqual(dark[i - 1]);
    }
    expect(light[0]).toBe(0);
    expect(light[n - 1]).toBe(1);
    expect(dark[0]).toBe(1);
    expect(dark[n - 1]).toBe(0);
    const none = coverageMaps(luma, ones, new Float32Array(n));
    expect(Math.max(...none.light, ...none.dark)).toBe(0);
  });

  it('lays a tint under the whole figure only when asked', () => {
    const luma = Float32Array.from([1, 0.9, 0.5]);
    const ones = new Float32Array(3).fill(1);
    const plain = coverageMaps(luma, ones, ones);
    expect(plain.dark[0]).toBe(0);
    const tone = { ...TONE_DEFAULTS, dark: { ...TONE_DEFAULTS.dark, tint: 0.16 } };
    const tinted = coverageMaps(luma, ones, ones, tone);
    // Paper white inside the subject now carries the tint (after the screen's floor).
    expect(tinted.dark[0]).toBeCloseTo((0.16 - TONE_DEFAULTS.floor) / (TONE_DEFAULTS.ceiling - TONE_DEFAULTS.floor), 5);
    for (let i = 0; i < 3; i++) expect(tinted.dark[i]).toBeGreaterThanOrEqual(plain.dark[i]);
    expect(tinted.light).toEqual(plain.light);
    // Outside the subject (matte 0) nothing prints, tint or not.
    expect(Math.max(...coverageMaps(luma, new Float32Array(3), ones, tone).dark)).toBe(0);
  });

  it('is deterministic', () => {
    expect(seedFromString('frederick-douglass')).toBe(seedFromString('frederick-douglass'));
    expect(seedFromString('frederick-douglass')).not.toBe(seedFromString('ida-b-wells'));
    const a = createRandom(42);
    const b = createRandom(42);
    for (let i = 0; i < 5; i++) expect(a()).toBe(b());
  });
});
