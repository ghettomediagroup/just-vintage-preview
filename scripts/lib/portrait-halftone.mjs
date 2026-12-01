/**
 * Image math for the portrait pipeline (scripts/process-portraits.mjs).
 *
 * Everything here is pure: typed arrays in, typed arrays out, no file access, so the
 * pieces can be unit tested (tests/unit/portrait-halftone.test.ts).
 *
 * Conventions
 * - Images are row-major. Gray images are Float32Array values in 0..1.
 * - "coverage" means ink coverage: 0 = bare garment, 1 = solid ink.
 * - The output masks are 800x960. The top of the head sits 6% from the top.
 */

export const OUTPUT_WIDTH = 800;
export const OUTPUT_HEIGHT = 960;
/** Top of the head, as a fraction of the output height. */
export const HEAD_TOP_FRACTION = 0.06;
/** Width of the Vision face box, as a fraction of the output width. */
export const FACE_WIDTH_FRACTION = 0.33;
/** Width of the head, as a fraction of the output width (used when no face is found). */
export const HEAD_WIDTH_FRACTION = 0.36;
/**
 * The subject (or the photo, or an `endAt` cut line, whichever ends first) should reach this
 * far down the frame, so every bust runs into the bottom fade and the portraits print at a
 * consistent overall size.
 */
export const FILL_BOTTOM_FRACTION = 0.93;
/**
 * Largest zoom used to make a tightly cropped photo, or a bust cut short above props, reach
 * FILL_BOTTOM_FRACTION. A full bust matters more on the shirt than an identical face size (a
 * short bust leaves an empty band above the hem), so the face may print up to 45% larger than
 * the standard; the approved mockups print faces at about that size.
 */
export const MAX_FILL_ZOOM = 1.45;
/** Length of the bottom fade that ends at an `endAt` cut line, as a fraction of the frame height. */
export const CUT_FADE_FRACTION = 0.22;

export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

export function smoothstep(edge0, edge1, x) {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Linear remap of x from [lo, hi] to [0, 1], clamped. */
export const remap01 = (x, lo, hi) => clamp01((x - lo) / (hi - lo));

// ---------------------------------------------------------------------------
// Random numbers (deterministic, so reruns produce identical files)
// ---------------------------------------------------------------------------

/** 32-bit FNV-1a hash of a string, used to seed per-person randomness. */
export function seedFromString(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Small, fast seeded PRNG (mulberry32). Returns floats in [0, 1). */
export function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Blur
// ---------------------------------------------------------------------------

function boxSizesForGauss(sigma, passes) {
  const ideal = Math.sqrt((12 * sigma * sigma) / passes + 1);
  let lower = Math.floor(ideal);
  if (lower % 2 === 0) lower--;
  const upper = lower + 2;
  const m = Math.round(
    (12 * sigma * sigma - passes * lower * lower - 4 * passes * lower - 3 * passes) / (-4 * lower - 4),
  );
  return Array.from({ length: passes }, (_, i) => (i < m ? lower : upper));
}

function boxBlurHorizontal(src, dst, width, height, radius) {
  const scale = 1 / (2 * radius + 1);
  const last = width - 1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += src[row + Math.min(last, Math.max(0, k))];
    for (let x = 0; x < width; x++) {
      dst[row + x] = acc * scale;
      acc += src[row + Math.min(last, x + radius + 1)] - src[row + Math.max(0, x - radius)];
    }
  }
}

function boxBlurVertical(src, dst, width, height, radius) {
  const scale = 1 / (2 * radius + 1);
  const last = height - 1;
  for (let x = 0; x < width; x++) {
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += src[Math.min(last, Math.max(0, k)) * width + x];
    for (let y = 0; y < height; y++) {
      dst[y * width + x] = acc * scale;
      acc += src[Math.min(last, y + radius + 1) * width + x] - src[Math.max(0, y - radius) * width + x];
    }
  }
}

/** Gaussian blur approximated by three box blurs. Edges are clamped. Returns a new array. */
export function gaussianBlur(data, width, height, sigma) {
  const out = Float32Array.from(data);
  if (!(sigma > 0.3)) return out;
  const scratch = new Float32Array(data.length);
  for (const size of boxSizesForGauss(sigma, 3)) {
    const radius = (size - 1) / 2;
    if (radius < 1) continue;
    boxBlurHorizontal(out, scratch, width, height, radius);
    boxBlurVertical(scratch, out, width, height, radius);
  }
  return out;
}

/** Grayscale erosion with a square window of radius `radius` (minimum filter). */
export function erode(data, width, height, radius) {
  if (radius < 1) return Float32Array.from(data);
  const scratch = new Float32Array(data.length);
  const out = new Float32Array(data.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let min = 1;
      for (let k = Math.max(0, x - radius); k <= Math.min(width - 1, x + radius); k++) {
        if (data[row + k] < min) min = data[row + k];
      }
      scratch[row + x] = min;
    }
  }
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      let min = 1;
      for (let k = Math.max(0, y - radius); k <= Math.min(height - 1, y + radius); k++) {
        if (scratch[k * width + x] < min) min = scratch[k * width + x];
      }
      out[y * width + x] = min;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------

/**
 * Weighted percentiles of values in 0..1 (histogram based).
 * @returns {number[]} one value per requested fraction
 */
export function weightedPercentiles(values, weights, fractions, bins = 1024) {
  const histogram = new Float64Array(bins);
  let total = 0;
  for (let i = 0; i < values.length; i++) {
    const w = weights ? weights[i] : 1;
    if (w <= 0) continue;
    histogram[Math.min(bins - 1, Math.max(0, Math.floor(values[i] * bins)))] += w;
    total += w;
  }
  if (total <= 0) return fractions.map(() => 0.5);
  return fractions.map((fraction) => {
    const target = fraction * total;
    let acc = 0;
    for (let b = 0; b < bins; b++) {
      acc += histogram[b];
      if (acc >= target) return (b + 0.5) / bins;
    }
    return 1;
  });
}

// ---------------------------------------------------------------------------
// Halftone screens
// ---------------------------------------------------------------------------

/**
 * Euclidean spot function on a cell spanning [-1, 1] squared: round dots in the light
 * tones, a checkerboard at 50%, round holes in the dark tones. Higher values ink first.
 */
export function euclideanSpot(u, v) {
  const au = Math.abs(u);
  const av = Math.abs(v);
  if (au + av > 1) return (au - 1) * (au - 1) + (av - 1) * (av - 1) - 1;
  return 1 - (au * au + av * av);
}

/**
 * Turns a spot function into a tone-calibrated threshold: for a spot value s, returns the
 * fraction of the cell that inks before s. Thresholding a uniform tone c against it inks
 * exactly c of the cell, so the printed tone matches the photo.
 */
function spotRankFunction(spot, gridSize = 1024) {
  const count = gridSize * gridSize;
  const values = new Float32Array(count);
  let k = 0;
  for (let j = 0; j < gridSize; j++) {
    const v = ((j + 0.5) / gridSize) * 2 - 1;
    for (let i = 0; i < gridSize; i++) values[k++] = spot(((i + 0.5) / gridSize) * 2 - 1, v);
  }
  values.sort();
  return (s) => {
    let lo = 0;
    let hi = count;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (values[mid] > s) hi = mid;
      else lo = mid + 1;
    }
    return (count - lo) / count;
  };
}

/**
 * Amplitude-modulated round-dot screen at 45 degrees.
 *
 * The lattice step along x and y is a half-integer number of pixels, so the screen repeats
 * exactly every `period` pixels and every dot is rasterized identically (no beating against
 * the pixel grid). The default cell is 4.5 * sqrt(2) = 6.36 px, about 126 lines across
 * 800 px. Each pixel is supersampled `superSample` squared times for clean, round edges.
 */
export function createDotScreen({ cellPx = 6.36, superSample = 8 } = {}) {
  const step = Math.max(1.5, Math.round((cellPx / Math.SQRT2) * 2) / 2);
  const period = Math.round(step * 2);
  const rank = spotRankFunction(euclideanSpot);
  const samples = superSample * superSample;
  const tile = new Float32Array(period * period * samples);
  const list = new Float32Array(samples);
  for (let py = 0; py < period; py++) {
    for (let px = 0; px < period; px++) {
      let k = 0;
      for (let j = 0; j < superSample; j++) {
        for (let i = 0; i < superSample; i++) {
          const x = px + (i + 0.5) / superSample;
          const y = py + (j + 0.5) / superSample;
          const u = (x + y) / (2 * step);
          const v = (y - x) / (2 * step);
          list[k++] = rank(euclideanSpot(2 * (u - Math.floor(u) - 0.5), 2 * (v - Math.floor(v) - 0.5)));
        }
      }
      list.sort();
      tile.set(list, (py * period + px) * samples);
    }
  }
  return { kind: 'dots', cellPx: step * Math.SQRT2, angle: 45, period, samples, tile };
}

/**
 * Stochastic grain screen: blurred white noise, rank normalized to a uniform threshold.
 * Gives a mezzotint-like grain that stays even when the mask is scaled down.
 * Built at `scale` times the output size and averaged back down for smooth grain edges.
 */
export function createGrainScreen({ width, height, grainPx = 1.2, seed = 1, scale = 2 } = {}) {
  const w = width * scale;
  const h = height * scale;
  const random = createRandom(seed);
  const noise = new Float32Array(w * h);
  for (let i = 0; i < noise.length; i++) noise[i] = random();
  const blurred = gaussianBlur(noise, w, h, grainPx * scale * 0.5);
  let min = Infinity;
  let max = -Infinity;
  for (const value of blurred) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const bins = 65536;
  const histogram = new Float64Array(bins);
  const span = max - min || 1;
  for (const value of blurred) histogram[Math.min(bins - 1, Math.floor(((value - min) / span) * bins))]++;
  const cdf = new Float32Array(bins);
  let acc = 0;
  for (let b = 0; b < bins; b++) {
    cdf[b] = (acc + histogram[b] / 2) / blurred.length;
    acc += histogram[b];
  }
  const thresholds = new Float32Array(w * h);
  for (let i = 0; i < blurred.length; i++) {
    thresholds[i] = cdf[Math.min(bins - 1, Math.floor(((blurred[i] - min) / span) * bins))];
  }
  return { kind: 'grain', grainPx, scale, width, height, thresholds };
}

/**
 * Screens a coverage map into an 8-bit alpha mask (0 = no ink, 255 = solid ink).
 * @param {Float32Array} coverage values in 0..1
 */
export function applyScreen(coverage, width, height, screen) {
  const out = new Uint8Array(width * height);
  if (screen.kind === 'dots') {
    const { period, samples, tile } = screen;
    for (let y = 0; y < height; y++) {
      const tileRow = (y % period) * period;
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const c = coverage[i];
        if (c <= 0) continue;
        if (c >= 1) {
          out[i] = 255;
          continue;
        }
        const base = (tileRow + (x % period)) * samples;
        let lo = 0;
        let hi = samples;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (tile[base + mid] < c) lo = mid + 1;
          else hi = mid;
        }
        out[i] = Math.round((lo / samples) * 255);
      }
    }
    return out;
  }
  if (screen.kind === 'grain') {
    const { scale, thresholds } = screen;
    const w = width * scale;
    const softness = 0.06;
    const area = scale * scale;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const c = coverage[i];
        if (c <= 0) continue;
        if (c >= 1) {
          out[i] = 255;
          continue;
        }
        let sum = 0;
        for (let j = 0; j < scale; j++) {
          const row = (y * scale + j) * w + x * scale;
          for (let k = 0; k < scale; k++) sum += clamp01((c - thresholds[row + k]) / softness + 0.5);
        }
        out[i] = Math.round((sum / area) * 255);
      }
    }
    return out;
  }
  throw new Error(`Unknown screen kind: ${screen.kind}`);
}

// ---------------------------------------------------------------------------
// Fades
// ---------------------------------------------------------------------------

/**
 * Multiplier (0..1) that dissolves the print into the garment: a long fade over the bottom
 * quarter, soft side and top edges, a rounded shoulder falloff, and a fade toward any edge
 * of the source photo that falls inside the frame (so a tightly cropped photo never leaves
 * a hard line). Optional `vignette` adds an elliptical fade for photos that could not be
 * cut out.
 *
 * Fractions are of the frame width (sides) or height (top, bottom).
 *
 * @param {object} [options]
 * @param {{x0:number,y0:number,x1:number,y1:number}} [options.valid] photo bounds in output px
 * @param {{top:number,side:number,bottom:number}} [options.validFade] fade lengths toward
 *   the photo bounds
 * @param {{cx:number,cy:number,rx:number,ry:number,inner?:number,outer?:number}} [options.vignette]
 *   ellipse in output px; the fade runs from `inner` to `outer` times the radii
 */
export function buildFadeMask(width, height, options = {}) {
  const {
    bottomStart = 0.74,
    bottomEnd = 0.985,
    side = 0.085,
    top = 0.012,
    shoulder = { cx: 0.5, cy: 0.38, rx: 0.64, ry: 0.68, inner: 0.8, outer: 1.02 },
    valid = null,
    validFade = { top: 0.012, side: 0.07, bottom: 0.14 },
    vignette = null,
  } = options;
  const fade = new Float32Array(width * height);
  const sideRow = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const fx = (x + 0.5) / width;
    sideRow[x] = smoothstep(0, side, fx) * smoothstep(0, side, 1 - fx);
  }
  for (let y = 0; y < height; y++) {
    const fy = (y + 0.5) / height;
    const vertical = (1 - smoothstep(bottomStart, bottomEnd, fy)) * smoothstep(0, top, fy);
    for (let x = 0; x < width; x++) {
      let m = vertical * sideRow[x];
      if (m <= 0) continue;
      if (shoulder) {
        const dx = ((x + 0.5) / width - shoulder.cx) / shoulder.rx;
        const dy = (fy - shoulder.cy) / shoulder.ry;
        m *= 1 - smoothstep(shoulder.inner, shoulder.outer, Math.sqrt(dx * dx + dy * dy));
      }
      if (valid && m > 0) {
        const px = x + 0.5;
        const py = y + 0.5;
        m *=
          smoothstep(0, validFade.side * width, px - valid.x0) *
          smoothstep(0, validFade.side * width, valid.x1 - px) *
          smoothstep(0, validFade.top * height, py - valid.y0) *
          smoothstep(0, validFade.bottom * height, valid.y1 - py);
      }
      if (vignette && m > 0) {
        const dx = (x + 0.5 - vignette.cx) / vignette.rx;
        const dy = (y + 0.5 - vignette.cy) / vignette.ry;
        m *= 1 - smoothstep(vignette.inner ?? 0.62, vignette.outer ?? 1, Math.sqrt(dx * dx + dy * dy));
      }
      fade[y * width + x] = m;
    }
  }
  return fade;
}

// ---------------------------------------------------------------------------
// Regions
// ---------------------------------------------------------------------------

/** Even-odd point in polygon test. `points` is a flat [x0, y0, x1, y1, ...] list. */
export function pointInPolygon(x, y, points) {
  let inside = false;
  const n = points.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = points[i * 2];
    const yi = points[i * 2 + 1];
    const xj = points[j * 2];
    const yj = points[j * 2 + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Rasterizes polygons into a coverage map: 1 inside any polygon, 0 outside, with
 * `superSample` squared samples per pixel for smooth edges and an optional Gaussian
 * `feather` (in pixels) so a cut never reads as a hard line. Each polygon is a flat
 * [x0, y0, x1, y1, ...] list in pixels; overlapping polygons combine.
 */
export function rasterizePolygons(polygons, width, height, { feather = 0, superSample = 2 } = {}) {
  const out = new Float32Array(width * height);
  const samples = superSample * superSample;
  for (const points of polygons ?? []) {
    if (!points || points.length < 6) continue;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < points.length; i += 2) {
      minX = Math.min(minX, points[i]);
      maxX = Math.max(maxX, points[i]);
      minY = Math.min(minY, points[i + 1]);
      maxY = Math.max(maxY, points[i + 1]);
    }
    const x0 = Math.max(0, Math.floor(minX));
    const x1 = Math.min(width - 1, Math.ceil(maxX));
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(height - 1, Math.ceil(maxY));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        let hits = 0;
        for (let j = 0; j < superSample; j++) {
          for (let i = 0; i < superSample; i++) {
            if (pointInPolygon(x + (i + 0.5) / superSample, y + (j + 0.5) / superSample, points)) hits++;
          }
        }
        const index = y * width + x;
        if (hits / samples > out[index]) out[index] = hits / samples;
      }
    }
  }
  return feather > 0.3 ? gaussianBlur(out, width, height, feather) : out;
}

/**
 * Multiplier (0..1) that keeps only what lies inside the `keep` polygons (when any are given)
 * and removes what lies inside the `erase` polygons. Polygons are in output pixels.
 */
export function regionMask(width, height, { keep = [], erase = [], feather = 0 } = {}) {
  const mask = new Float32Array(width * height).fill(1);
  if (keep.length) {
    const kept = rasterizePolygons(keep, width, height, { feather });
    for (let i = 0; i < mask.length; i++) mask[i] = kept[i];
  }
  if (erase.length) {
    const erased = rasterizePolygons(erase, width, height, { feather });
    for (let i = 0; i < mask.length; i++) mask[i] *= 1 - erased[i];
  }
  return mask;
}

/**
 * Paints over thin objects in front of the subject (a lab rod, a wire, a microphone stand):
 * where `region` is set (0..1), luma takes the tone of the subject around it, so the object
 * disappears while the subject keeps printing there. The fill is a normalized blur of the
 * known pixels (inside the subject, outside the region) at a few scales: the smallest scale
 * that has enough known neighbors wins, so a narrow strip takes the tone of its own edges.
 * Works best for strips a few halftone cells wide; a large object leaves a smooth smear.
 *
 * @param {ArrayLike<number>} luma 0..1
 * @param {ArrayLike<number>|null} matte subject coverage 0..1 (null: the whole frame)
 * @param {ArrayLike<number>} region 0..1, where to paint over
 * @returns {Float32Array}
 */
export function fillRegions(luma, matte, region, width, height, { sigmas = [24, 8, 3] } = {}) {
  const size = luma.length;
  const known = new Float32Array(size);
  const weighted = new Float32Array(size);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < size; i++) {
    known[i] = (1 - region[i]) * (matte ? smoothstep(0.5, 0.9, matte[i]) : 1);
    weighted[i] = luma[i] * known[i];
    sum += weighted[i];
    count += known[i];
  }
  const estimate = new Float32Array(size).fill(count > 0 ? sum / count : 0.5);
  // Coarse to fine: each finer scale replaces the estimate where it has support.
  for (const sigma of [...sigmas].sort((a, b) => b - a)) {
    const num = gaussianBlur(weighted, width, height, sigma);
    const den = gaussianBlur(known, width, height, sigma);
    for (let i = 0; i < size; i++) {
      if (region[i] <= 0 || den[i] <= 1e-4) continue;
      const t = smoothstep(0.02, 0.25, den[i]);
      estimate[i] += (num[i] / den[i] - estimate[i]) * t;
    }
  }
  const out = Float32Array.from(luma);
  for (let i = 0; i < size; i++) if (region[i] > 0) out[i] = luma[i] + (estimate[i] - luma[i]) * Math.min(1, region[i]);
  return out;
}

// ---------------------------------------------------------------------------
// Framing
// ---------------------------------------------------------------------------

/**
 * Finds the head and shoulders in a subject matte and returns the transform that puts the
 * top of the head 6% from the top of an 800x960 frame, centered, at a consistent size.
 *
 * Coordinates are in the matte's pixels. With a face box (from Vision), the face width sets
 * the scale and the head is centered between the face center and the hair outline. Without
 * one, the head width is estimated from the top of the silhouette. Pass `alpha: null` when
 * the photo could not be cut out: the top of the head is then estimated from the face box,
 * and with no face either the whole photo is shown ("full-frame").
 *
 * The bust then has to reach FILL_BOTTOM_FRACTION of the frame: when the subject, the photo
 * or the `endAt` cut line (a line in the photo above hands, props or lettering, as a fraction
 * of the photo height) ends higher, the frame zooms in, up to MAX_FILL_ZOOM, with the top of
 * the head kept in place. A `scale` correction applies before that zoom.
 *
 * @param {object} input
 * @param {Uint8Array|null} input.alpha matte, 0..255, `width` x `height` (null: no cutout)
 * @param {{x:number,y:number,width:number,height:number}[]} [input.faces] largest first
 * @param {{scale?:number, offsetX?:number, offsetY?:number, fadeBottom?:[number, number], endAt?:number}} [input.override]
 * @returns {{scale:number, left:number, top:number, headTop:number, centerX:number, method:string, fillZoom:number, bustBottom:number, cutY:number|null}}
 *   `scale` is output px per matte px; (`left`, `top`) is the matte point at output (0, 0).
 *   `method` is "face", "silhouette" or "full-frame"; `fillZoom` is the extra zoom used to
 *   reach the bottom fade (1 when none was needed); `bustBottom` is where the subject, the
 *   photo or the cut line ends in the frame, in output px; `cutY` is where the `endAt` line
 *   falls in the frame, in output px (null without `endAt`).
 */
export function computeFraming({
  alpha,
  width,
  height,
  faces = [],
  override = {},
  outputWidth = OUTPUT_WIDTH,
  outputHeight = OUTPUT_HEIGHT,
}) {
  const hasMatte = Boolean(alpha);
  if (!hasMatte) alpha = new Uint8Array(width * height).fill(255);
  const solid = 128;
  const minRun = Math.max(2, Math.round(height * 0.006));
  const rowCount = new Int32Array(height);
  for (let y = 0; y < height; y++) {
    let count = 0;
    const row = y * width;
    for (let x = 0; x < width; x++) if (alpha[row + x] >= solid) count++;
    rowCount[y] = count;
  }
  const countInColumns = (y, x0, x1) => {
    let count = 0;
    const row = y * width;
    for (let x = Math.max(0, x0); x <= Math.min(width - 1, x1); x++) if (alpha[row + x] >= solid) count++;
    return count;
  };
  /** First row from which `minRun` consecutive rows each have at least `need` solid pixels. */
  const firstSolidRow = (need, x0 = 0, x1 = width - 1, yEnd = height) => {
    let run = 0;
    for (let y = 0; y < yEnd; y++) {
      const count = x0 === 0 && x1 === width - 1 ? rowCount[y] : countInColumns(y, x0, x1);
      run = count >= need ? run + 1 : 0;
      if (run >= minRun) return y - minRun + 1;
    }
    return -1;
  };
  /** Midpoint of the solid run through column `cx` on row `y`, or NaN. */
  const runMidpoint = (y, cx) => {
    const row = y * width;
    let x = Math.round(cx);
    if (x < 0 || x >= width || alpha[row + x] < solid) return Number.NaN;
    let left = x;
    let right = x;
    while (left > 0 && alpha[row + left - 1] >= solid) left--;
    while (right < width - 1 && alpha[row + right + 1] >= solid) right++;
    return (left + right) / 2;
  };
  const median = (list) => {
    const sorted = list.filter(Number.isFinite).sort((a, b) => a - b);
    return sorted.length ? sorted[Math.floor(sorted.length / 2)] : Number.NaN;
  };

  const need = Math.max(2, Math.round(width * 0.004));
  const globalTop = firstSolidRow(need);
  const face = faces[0];
  let scale;
  let headTop;
  let centerX;
  let method;

  if (face && face.width > 4) {
    method = 'face';
    scale = (FACE_WIDTH_FRACTION * outputWidth) / face.width;
    const faceCx = face.x + face.width / 2;
    const x0 = Math.round(face.x - 0.4 * face.width);
    const x1 = Math.round(face.x + 1.4 * face.width);
    const yEnd = Math.min(height, Math.round(face.y + face.height * 0.5));
    headTop = hasMatte ? firstSolidRow(Math.max(2, Math.round(face.width * 0.06)), x0, x1, yEnd) : -1;
    const hairEstimate = face.y - 0.42 * face.height;
    if (headTop < 0 || headTop > face.y) headTop = hairEstimate;
    headTop = Math.max(headTop, face.y - 1.45 * face.height);
    const mids = [];
    if (hasMatte) {
      for (let y = Math.round(face.y + 0.1 * face.height); y <= Math.round(face.y + 0.6 * face.height); y++) {
        if (y >= 0 && y < height) mids.push(runMidpoint(y, faceCx));
      }
    }
    const headMid = median(mids);
    centerX = Number.isFinite(headMid) ? 0.5 * faceCx + 0.5 * headMid : faceCx;
  } else if (hasMatte && globalTop >= 0) {
    method = 'silhouette';
    headTop = globalTop;
    let bottom = height - 1;
    while (bottom > headTop && rowCount[bottom] < need) bottom--;
    const subjectHeight = Math.max(1, bottom - headTop);
    const widths = [];
    const mids = [];
    for (let y = Math.round(headTop + 0.06 * subjectHeight); y <= Math.round(headTop + 0.2 * subjectHeight); y++) {
      const row = y * width;
      let left = -1;
      let right = -1;
      for (let x = 0; x < width; x++) {
        if (alpha[row + x] >= solid) {
          if (left < 0) left = x;
          right = x;
        }
      }
      if (left >= 0) {
        widths.push(right - left + 1);
        mids.push((left + right) / 2);
      }
    }
    const headWidth = median(widths);
    scale = Number.isFinite(headWidth) && headWidth > 4 ? (HEAD_WIDTH_FRACTION * outputWidth) / headWidth : outputWidth / width;
    centerX = Number.isFinite(median(mids)) ? median(mids) : width / 2;
  } else {
    method = 'full-frame';
    scale = outputWidth / width;
    headTop = 0;
    centerX = width / 2;
  }

  const anchorX = outputWidth / 2 + (override.offsetX ?? 0);
  const anchorY = HEAD_TOP_FRACTION * outputHeight + (override.offsetY ?? 0);
  // A size correction (a tight face box, say) comes first, so the fill below starts from it.
  scale *= override.scale ?? 1;

  // A photo cropped just under the chin, or a bust cut short above props, would leave the
  // lower frame empty. Zoom in, up to MAX_FILL_ZOOM, until the subject (or the photo, or the
  // `endAt` cut line, whichever ends first) reaches the bottom fade. The top of the head stays
  // where it is. When the print is set to fade out early (override.fadeBottom), the subject
  // only has to reach the end of that fade.
  let subjectBottom = height - 1;
  while (subjectBottom > headTop && rowCount[subjectBottom] < need) subjectBottom--;
  const cut = typeof override.endAt === 'number' && Number.isFinite(override.endAt) ? override.endAt * height : null;
  if (cut !== null) subjectBottom = Math.min(subjectBottom, Math.max(headTop + 1, Math.ceil(cut) - 1));
  const bottomInFrame = anchorY + (subjectBottom + 1 - headTop) * scale;
  const fadeEnd = Array.isArray(override.fadeBottom) ? override.fadeBottom[1] : 1;
  const fillTarget = Math.min(FILL_BOTTOM_FRACTION, fadeEnd) * outputHeight;
  let fillZoom = 1;
  if (method !== 'full-frame' && bottomInFrame > anchorY && bottomInFrame < fillTarget) {
    fillZoom = Math.min(MAX_FILL_ZOOM, (fillTarget - anchorY) / (bottomInFrame - anchorY));
    scale *= fillZoom;
  }

  return {
    scale,
    left: centerX - anchorX / scale,
    top: headTop - anchorY / scale,
    headTop,
    centerX,
    method,
    fillZoom,
    bustBottom: anchorY + (subjectBottom + 1 - headTop) * scale,
    cutY: cut === null ? null : anchorY + (cut - headTop) * scale,
  };
}

/**
 * The bottom fade for an `endAt` cut line: it ends at the line (never below the default end
 * of the fade) and runs CUT_FADE_FRACTION of the frame height above it.
 * @param {number} cutY where the line falls in the frame, in output px
 * @returns {{bottomStart:number, bottomEnd:number}} fractions of the frame height
 */
export function cutFade(cutY, outputHeight = OUTPUT_HEIGHT) {
  const bottomEnd = Math.min(0.985, Math.max(0.2, cutY / outputHeight));
  return { bottomStart: Math.max(0.05, bottomEnd - CUT_FADE_FRACTION), bottomEnd };
}

// ---------------------------------------------------------------------------
// Tone
// ---------------------------------------------------------------------------

/**
 * Splits a framed RGBA image into a cleaned luminance image and a print matte.
 *
 * - Luma is taken from the gamma-encoded RGB, so sepia and tinted photos turn neutral.
 * - Subject mattes run a few pixels past the true outline, and the pixels there carry
 *   background color, which would print as a light or dark rim. The matte is eroded by
 *   `fringe` pixels to find the trustworthy subject, and every pixel outside that core takes
 *   the tone of the subject next to it (the background is filled the same way). This
 *   removes halos and keeps the local contrast step from inventing edges.
 * - The print matte is pulled in by `choke` pixels and feathered by `feather` so hair and
 *   shoulders dissolve over a few halftone cells instead of ending in a hard cut line.
 *
 * @param {Uint8Array|Buffer} rgba straight RGBA, 4 bytes per pixel
 * @returns {{luma: Float32Array, matte: Float32Array}}
 */
export function splitLumaAndMatte(rgba, width, height, { useAlpha = true, fringe = 3, choke = 1, feather = 1.5 } = {}) {
  const size = width * height;
  const luma = new Float32Array(size);
  const alpha = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const p = i * 4;
    luma[i] = (0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]) / 255;
    alpha[i] = useAlpha ? rgba[p + 3] / 255 : 1;
  }
  if (!useAlpha) return { luma, matte: alpha };

  const core = erode(alpha, width, height, fringe);
  const solid = new Float32Array(size);
  const weighted = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    solid[i] = smoothstep(0.75, 0.98, core[i]);
    weighted[i] = luma[i] * solid[i];
  }
  const nearNum = gaussianBlur(weighted, width, height, 2.5);
  const nearDen = gaussianBlur(solid, width, height, 2.5);
  const farNum = gaussianBlur(weighted, width, height, 24);
  const farDen = gaussianBlur(solid, width, height, 24);
  let meanNum = 0;
  let meanDen = 0;
  for (let i = 0; i < size; i++) {
    meanNum += weighted[i];
    meanDen += solid[i];
  }
  const mean = meanDen > 0 ? meanNum / meanDen : 0.5;
  for (let i = 0; i < size; i++) {
    if (solid[i] >= 1) continue;
    const far = farDen[i] > 1e-4 ? farNum[i] / farDen[i] : mean;
    const near = nearDen[i] > 1e-4 ? nearNum[i] / nearDen[i] : far;
    const fill = far + (near - far) * smoothstep(0.02, 0.25, nearDen[i]);
    luma[i] = solid[i] * luma[i] + (1 - solid[i]) * fill;
  }

  const pulled = erode(alpha, width, height, choke);
  for (let i = 0; i < size; i++) pulled[i] = smoothstep(0.3, 0.85, pulled[i]);
  const matte = gaussianBlur(pulled, width, height, feather);
  return { luma, matte };
}

/**
 * Stretches the subject's tones to the full range: the darkest 0.5% go to black and the
 * brightest 0.5% to white, measured only where `weights` (the matte) is set.
 */
export function stretchLevels(luma, weights, { low = 0.005, high = 0.995 } = {}) {
  const [lo, hi] = weightedPercentiles(luma, weights, [low, high]);
  const span = Math.max(0.05, hi - lo);
  const out = new Float32Array(luma.length);
  for (let i = 0; i < luma.length; i++) out[i] = clamp01((luma[i] - lo) / span);
  return { luma: out, lo, hi };
}

/** Unsharp mask: luma + amount * (luma - blur(luma, sigma)). */
export function unsharp(luma, width, height, { sigma = 1.2, amount = 0.6 } = {}) {
  const blurred = gaussianBlur(luma, width, height, sigma);
  const out = new Float32Array(luma.length);
  for (let i = 0; i < luma.length; i++) out[i] = clamp01(luma[i] + amount * (luma[i] - blurred[i]));
  return out;
}

/**
 * Default tone curves. LIGHT ink on a dark garment prints the highlights; DARK ink on a
 * light garment prints the shadows. Coverage below `floor` drops out and coverage above
 * `ceiling` goes solid, like a real screen that cannot hold the tiniest dots.
 */
export const TONE_DEFAULTS = {
  light: { black: 0.12, white: 0.9, gamma: 0.72 },
  dark: { black: 0.06, white: 0.94, gamma: 0.9 },
  floor: 0.04,
  ceiling: 0.96,
};

/**
 * Builds the ink coverage for both masks. A curve's optional `tint` (0 to 0.3) is the least
 * coverage anywhere inside the subject: it lays a light screen under the whole figure, so a
 * white shirt still prints as a pale shape (with its folds on top) instead of vanishing into
 * a light garment. The fades still dissolve it at the edges.
 * @returns {{light: Float32Array, dark: Float32Array}}
 */
export function coverageMaps(luma, matte, fade, tone = TONE_DEFAULTS) {
  const size = luma.length;
  const light = new Float32Array(size);
  const dark = new Float32Array(size);
  const { floor, ceiling } = tone;
  const lightTint = tone.light.tint ?? 0;
  const darkTint = tone.dark.tint ?? 0;
  for (let i = 0; i < size; i++) {
    const m = matte[i] * fade[i];
    if (m <= 0) continue;
    const l = luma[i];
    let cl = Math.pow(remap01(l, tone.light.black, tone.light.white), tone.light.gamma);
    let cd = Math.pow(remap01(1 - l, 1 - tone.dark.white, 1 - tone.dark.black), tone.dark.gamma);
    if (lightTint) cl = lightTint + (1 - lightTint) * cl;
    if (darkTint) cd = darkTint + (1 - darkTint) * cd;
    light[i] = remap01(cl, floor, ceiling) * m;
    dark[i] = remap01(cd, floor, ceiling) * m;
  }
  return { light, dark };
}
