// @vitest-environment node
/**
 * Per-person portrait corrections (scripts/portrait-framing.json, checked by
 * scripts/lib/portrait-framing.mjs): the real file is valid, every correction belongs to an
 * accepted portrait and says why it exists, bad entries are reported clearly, and the helpers
 * that apply corrections behave. The framing they produce is checked on the generated masks:
 * every bust runs down into the bottom fade, so the portraits print at a consistent size.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { OVERRIDE_KEYS, checkFraming, overrideProblems, polygonsIn, toneFor } from '../../scripts/lib/portrait-framing.mjs';
import { TONE_DEFAULTS } from '../../scripts/lib/portrait-halftone.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const framingFile = path.join(root, 'scripts/portrait-framing.json');
const framing: Record<string, Record<string, unknown>> = JSON.parse(fs.readFileSync(framingFile, 'utf8'));
const LONG_DASHES = /[\u2013\u2014]/;
const manifestFile = path.join(root, 'research/portraits/manifest.json');
const manifest: { personId: string; light: string; dark: string }[] = fs.existsSync(manifestFile)
  ? JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
  : [];
const WIDTH = 800;
const HEIGHT = 960;

async function readAlpha(publicPath: string): Promise<Uint8Array> {
  const { data, info } = await sharp(path.join(root, 'public', publicPath)).extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual([WIDTH, HEIGHT]);
  return new Uint8Array(data.buffer, data.byteOffset, WIDTH * HEIGHT);
}

/** Lowest row (fraction of the height) whose mean ink coverage is above 2%. */
function inkExtent(rowMeans: Float64Array): number {
  for (let y = HEIGHT - 1; y >= 0; y--) if (rowMeans[y] > 0.02) return (y + 1) / HEIGHT;
  return 0;
}

function rowMeans(alpha: Uint8Array): Float64Array {
  const means = new Float64Array(HEIGHT);
  for (let y = 0; y < HEIGHT; y++) {
    let sum = 0;
    for (let x = 0; x < WIDTH; x++) sum += alpha[y * WIDTH + x];
    means[y] = sum / (WIDTH * 255);
  }
  return means;
}

/** Mean ink coverage (0..1) inside a box of the mask, in output pixels. */
function boxMean(alpha: Uint8Array, x0: number, x1: number, y0: number, y1: number): number {
  let sum = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += alpha[y * WIDTH + x];
  return sum / ((x1 - x0) * (y1 - y0) * 255);
}

describe('scripts/portrait-framing.json', () => {
  it('is valid', () => {
    expect(() => checkFraming(framing)).not.toThrow();
  });

  it('only corrects accepted portraits, and says why for each one', () => {
    const problems: string[] = [];
    for (const [personId, entry] of Object.entries(framing)) {
      const file = path.join(root, 'research/portraits', `${personId}.json`);
      if (!fs.existsSync(file)) {
        problems.push(`${personId}: no provenance record`);
        continue;
      }
      const record = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (record.status !== 'accepted') problems.push(`${personId}: portrait is ${record.status}, so its correction is dead weight`);
      if (typeof entry.note !== 'string' || entry.note.trim().length < 10) problems.push(`${personId}: needs a note explaining the correction`);
      else if (LONG_DASHES.test(entry.note)) problems.push(`${personId}: note uses a long dash`);
    }
    expect(problems).toEqual([]);
  });
});

describe('overrideProblems', () => {
  it('accepts every documented setting', () => {
    const entry = {
      note: 'All settings at once',
      scale: 0.9,
      offsetX: -20,
      offsetY: 12,
      vignette: false,
      fadeBottom: [0.55, 0.8],
      erase: [[0, 0, 0.2, 0, 0.2, 0.2]],
      keep: [[0, 0, 1, 0, 1, 1, 0, 1]],
      fill: [[0.4, 0.5, 0.42, 0.5, 0.42, 0.6, 0.4, 0.6]],
      contrast: 0.6,
      tone: { light: { black: 0.05, gamma: 0.6 }, dark: { white: 1, gamma: 1.4, tint: 0.15 } },
    };
    // endAt is the photo-space alternative to fadeBottom; the two cannot be combined.
    expect([...Object.keys(entry), 'endAt'].sort()).toEqual([...OVERRIDE_KEYS].sort());
    expect(overrideProblems('someone', entry)).toEqual([]);
    const { fadeBottom: _fade, ...rest } = entry;
    expect(overrideProblems('someone', { ...rest, endAt: 0.6 })).toEqual([]);
  });

  it('checks the cut line and the tint', () => {
    expect(overrideProblems('someone', { endAt: 0.1 }).join('\n')).toContain('someone.endAt must be a fraction of the photo height');
    expect(overrideProblems('someone', { endAt: 1.2 }).join('\n')).toContain('someone.endAt');
    expect(overrideProblems('someone', { endAt: 0.6, fadeBottom: [0.5, 0.8] }).join('\n')).toContain('use one of them');
    expect(overrideProblems('someone', { tone: { dark: { tint: 0.5 } } }).join('\n')).toContain('someone.tone.dark.tint is out of range');
    expect(overrideProblems('someone', { fill: [[0, 0, 1]] }).join('\n')).toContain('someone.fill[0]');
  });

  it('reports each kind of mistake', () => {
    const problems = overrideProblems('someone', {
      scale: 'big',
      offsetX: 9000,
      vignette: 'yes',
      fadeBottom: [0.9, 0.5],
      erase: [[0, 0, 1]],
      keep: [],
      contrast: 2,
      tone: { light: { black: 0.6, white: 0.4 }, mid: {}, dark: { gamma: 0 } },
      typo: 1,
    });
    const text = problems.join('\n');
    for (const fragment of [
      'someone.scale',
      'someone.offsetX',
      'someone.vignette',
      'someone.fadeBottom',
      'someone.erase[0]',
      'someone.keep must be a list of polygons',
      'someone.contrast',
      'someone.tone.light: black must be below white',
      'someone.tone.mid is not supported',
      'someone.tone.dark.gamma is out of range',
      'someone.typo is not a known setting',
    ]) {
      expect(text).toContain(fragment);
    }
    expect(overrideProblems('someone', 'not an object')).toEqual(['scripts/portrait-framing.json: someone must be an object']);
    expect(() => checkFraming({ someone: { scale: 0 } })).toThrow(/someone\.scale/);
    expect(() => checkFraming([])).toThrow(/object keyed by personId/);
  });
});

describe('correction helpers', () => {
  it('merges partial tone curves into the defaults without changing them', () => {
    const before = JSON.stringify(TONE_DEFAULTS);
    const tone = toneFor({ tone: { dark: { gamma: 2 } } });
    expect(tone.dark).toEqual({ ...TONE_DEFAULTS.dark, gamma: 2 });
    expect(tone.light).toEqual(TONE_DEFAULTS.light);
    expect(tone.floor).toBe(TONE_DEFAULTS.floor);
    expect(toneFor()).toEqual(TONE_DEFAULTS);
    expect(JSON.stringify(TONE_DEFAULTS)).toBe(before);
  });

  it('maps polygons from fractions of the photo to pixels', () => {
    const polygons = polygonsIn([[0, 0, 0.5, 0, 0.5, 1]], (fx, fy) => [fx * 200, fy * 100]);
    expect(polygons).toEqual([[0, 0, 100, 0, 100, 100]]);
    expect(polygonsIn(undefined, (fx, fy) => [fx, fy])).toEqual([]);
  });
});

describe('framing of the generated masks', () => {
  it('lists masks to check', () => {
    expect(manifest.length).toBeGreaterThan(0);
  });

  // The ink extent is the lowest row with more than 2% mean ink coverage. Before framing was
  // normalized, busts ended anywhere from 56% to 95% of the frame, which left an empty band
  // above the hem and made some portraits print visibly smaller than their neighbors.
  it.each(manifest.map((entry) => [entry.personId, entry] as const))('%s runs the bust into the bottom fade', async (_id, entry) => {
    const light = rowMeans(await readAlpha(entry.light));
    const dark = rowMeans(await readAlpha(entry.dark));
    const either = new Float64Array(HEIGHT);
    for (let y = 0; y < HEIGHT; y++) either[y] = Math.max(light[y], dark[y]);
    expect(inkExtent(either)).toBeGreaterThanOrEqual(0.85);
    // Each mask on its own: a dark suit carries less light ink, so allow a little less.
    expect(inkExtent(light)).toBeGreaterThanOrEqual(0.82);
    expect(inkExtent(dark)).toBeGreaterThanOrEqual(0.82);
    // And no ink below the end of the fade.
    expect(inkExtent(either)).toBeLessThanOrEqual(0.985);
  });

  it('keeps the James Baldwin flagship free of the dark patch above the hem', async () => {
    const dark = await readAlpha('/portraits/james-baldwin-dark.webp');
    // The shadow under his sleeve and his forearm once printed here as a dense smear (8.8% ink).
    expect(boxMean(dark, 60, 200, 810, 880)).toBeLessThan(0.03);
    // The white shirt now prints as a pale tint, so the shoulders register on light garments.
    expect(boxMean(dark, 160, 640, 560, 760)).toBeGreaterThan(0.1);
  });
});
