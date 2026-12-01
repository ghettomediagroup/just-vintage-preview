/**
 * Per-person portrait corrections (scripts/portrait-framing.json): validation and the small
 * helpers that apply them. Shared by scripts/process-portraits.mjs and the unit tests
 * (tests/unit/portrait-framing.test.ts). Pure: no file access.
 *
 * Every entry is keyed by personId and may hold (docs/portrait-pipeline.md, "Framing corrections"):
 *   note        why the correction exists (ignored by the pipeline)
 *   scale       multiplies the automatic size (the top of the head stays put)
 *   offsetX/Y   moves the subject, in pixels of the 800x960 frame
 *   vignette    true: skip the cutout and use an oval vignette
 *   fadeBottom  [start, end]: dissolve the print earlier, as fractions of the frame height
 *   endAt       end the print at this line of the photo (a fraction of its height) above hands,
 *               props or lettering; the frame zooms in so the bust still reaches the bottom fade
 *   erase       polygons (fractions of the photo) taken out of the subject
 *   fill        polygons (fractions of the photo) painted over with the subject's surrounding
 *               tone, for thin objects in front of the body (rods, wires, a microphone stand)
 *   keep        polygons (fractions of the photo); only what they cover is printed
 *   contrast    local contrast (CLAHE) mix, 0 to 1
 *   tone        { light: {black, white, gamma, tint}, dark: {...} } merged into the default curves
 */
import { TONE_DEFAULTS } from './portrait-halftone.mjs';

export const OVERRIDE_KEYS = ['note', 'scale', 'offsetX', 'offsetY', 'vignette', 'fadeBottom', 'endAt', 'erase', 'keep', 'fill', 'contrast', 'tone'];

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * Lists every problem with one entry (an empty list means it is valid).
 * @param {string} personId
 * @param {unknown} entry
 * @param {string} [source] file name used in the messages
 * @returns {string[]}
 */
export function overrideProblems(personId, entry, source = 'scripts/portrait-framing.json') {
  const problems = [];
  const where = (key) => `${source}: ${personId}.${key}`;
  if (!isObject(entry)) return [`${source}: ${personId} must be an object`];
  const checkPolygons = (key, value) => {
    if (!Array.isArray(value) || !value.length) {
      problems.push(`${where(key)} must be a list of polygons`);
      return;
    }
    value.forEach((points, i) => {
      const valid =
        Array.isArray(points) && points.length >= 6 && points.length % 2 === 0 && points.every((n) => isNumber(n) && n >= -0.5 && n <= 1.5);
      if (!valid) problems.push(`${where(key)}[${i}] must list at least three x, y pairs as fractions of the photo (0 to 1)`);
    });
  };
  const checkCurve = (key, curve) => {
    if (!isObject(curve)) {
      problems.push(`${where(key)} must be an object`);
      return;
    }
    const max = { black: 1, white: 1, gamma: 4, tint: 0.3 };
    for (const [name, value] of Object.entries(curve)) {
      if (!(name in max)) problems.push(`${where(`${key}.${name}`)} is not a tone setting (black, white, gamma, tint)`);
      else if (!isNumber(value) || value < 0 || value > max[name] || (name === 'gamma' && value === 0)) {
        problems.push(`${where(`${key}.${name}`)} is out of range`);
      }
    }
    if (isNumber(curve.black) && isNumber(curve.white) && curve.black >= curve.white) problems.push(`${where(key)}: black must be below white`);
  };
  for (const [key, value] of Object.entries(entry)) {
    if (key === 'note') {
      if (typeof value !== 'string') problems.push(`${where(key)} must be a string`);
    } else if (key === 'scale') {
      if (!isNumber(value) || value <= 0.2 || value > 5) problems.push(`${where(key)} must be a number between 0.2 and 5`);
    } else if (key === 'offsetX' || key === 'offsetY') {
      if (!isNumber(value) || Math.abs(value) > 800) problems.push(`${where(key)} must be a number of pixels (800x960 frame)`);
    } else if (key === 'vignette') {
      if (typeof value !== 'boolean') problems.push(`${where(key)} must be true or false`);
    } else if (key === 'fadeBottom') {
      const valid = Array.isArray(value) && value.length === 2 && value.every(isNumber) && value[0] >= 0.3 && value[0] < value[1] && value[1] <= 0.985;
      if (!valid) problems.push(`${where(key)} must be [start, end] with 0.3 <= start < end <= 0.985`);
    } else if (key === 'endAt') {
      if (!isNumber(value) || value < 0.2 || value > 1) problems.push(`${where(key)} must be a fraction of the photo height from 0.2 to 1`);
      else if ('fadeBottom' in entry) problems.push(`${where(key)} and fadeBottom both set the bottom fade: use one of them`);
    } else if (key === 'erase' || key === 'keep' || key === 'fill') {
      checkPolygons(key, value);
    } else if (key === 'contrast') {
      if (!isNumber(value) || value < 0 || value > 1) problems.push(`${where(key)} must be a number from 0 to 1`);
    } else if (key === 'tone') {
      if (!isObject(value)) problems.push(`${where(key)} must be an object`);
      else {
        for (const [part, curve] of Object.entries(value)) {
          if (part === 'light' || part === 'dark') checkCurve(`tone.${part}`, curve);
          else problems.push(`${where(`tone.${part}`)} is not supported (use tone.light and tone.dark)`);
        }
      }
    } else {
      problems.push(`${where(key)} is not a known setting (${OVERRIDE_KEYS.join(', ')})`);
    }
  }
  return problems;
}

/**
 * Checks a whole corrections file and returns it, or throws with every problem listed.
 * @param {unknown} framing parsed JSON
 * @param {string} [source] file name used in the messages
 */
export function checkFraming(framing, source = 'scripts/portrait-framing.json') {
  if (!isObject(framing)) throw new Error(`${source} must be an object keyed by personId`);
  const problems = Object.entries(framing).flatMap(([personId, entry]) => overrideProblems(personId, entry, source));
  if (problems.length) throw new Error(problems.join('\n'));
  return framing;
}

/** Tone settings for one person: the defaults with that person's corrections merged in. */
export function toneFor(override = {}, defaults = TONE_DEFAULTS) {
  const tone = override.tone ?? {};
  return {
    ...defaults,
    light: { ...defaults.light, ...tone.light },
    dark: { ...defaults.dark, ...tone.dark },
  };
}

/**
 * Converts polygons given as fractions of the photo into pixel polygons.
 * @param {number[][] | undefined} polygons flat [x0, y0, x1, y1, ...] lists
 * @param {(fx: number, fy: number) => [number, number]} map fraction of the photo to pixels
 */
export function polygonsIn(polygons, map) {
  return (polygons ?? []).map((points) => {
    const out = [];
    for (let i = 0; i < points.length; i += 2) out.push(...map(points[i], points[i + 1]));
    return out;
  });
}
