#!/usr/bin/env node
/**
 * Regenerates the site's web images from the untouched originals in design-kit/.
 *
 *   node scripts/build-images.mjs                  build everything
 *   node scripts/build-images.mjs --only mockups   build some parts: collages, mockups, collar, icons
 *                                                  (comma separated)
 *   node scripts/build-images.mjs --debug <dir>    also write masks and background plates to <dir>
 *
 * Reads:  design-kit/** (never modified), scripts/crop-boxes.json,
 *         src/data/catalog/collages.json, src/data/catalog/people.json
 * Writes: public/collections/<collageId>-480.webp, -800.webp, -full.webp
 *         public/mockups/<personId>.webp   one whole shirt per image, from the approved collage
 *         public/collar/<collageId>.webp   the inside-collar detail
 *         public/favicon.svg, public/favicon-32.png, public/apple-touch-icon.png, public/og-image.jpg
 *
 * Mockup crops: the shirts in the collages sit only a few pixels apart, and the top row touches the
 * image edge. To give every shirt the same small margin on all sides, each crop ("frame" in
 * crop-boxes.json) keeps the real photo inside the shirt's own box and wherever the page background
 * is clean, and replaces anything else inside the frame (a neighboring shirt, the collar detail, or
 * the area past the image edge) with a background plate: a smooth fill of the surrounding page
 * background plus grain taken from a clean patch of the same collage.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const BRAND = { red: '#9F3028', oatmeal: '#E7DAC5', ink: '#252220' };

// ---------------------------------------------------------------------------------------------
// Arguments

const args = process.argv.slice(2);
const argValue = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const PARTS = ['collages', 'mockups', 'collar', 'icons'];
const only = argValue('--only')?.split(',').map((s) => s.trim()).filter(Boolean) ?? PARTS;
for (const p of only) {
  if (!PARTS.includes(p)) {
    console.error(`Unknown part "${p}". Use one or more of: ${PARTS.join(', ')}`);
    process.exit(1);
  }
}
const DEBUG_DIR = argValue('--debug') ? path.resolve(argValue('--debug')) : null;

// ---------------------------------------------------------------------------------------------
// Inputs

const readJson = async (p) => JSON.parse(await fs.readFile(path.join(ROOT, p), 'utf8'));
const cropBoxes = await readJson('scripts/crop-boxes.json');
const collages = await readJson('src/data/catalog/collages.json');
const people = await readJson('src/data/catalog/people.json');
const OUT = cropBoxes.output;
const WEBP = { quality: OUT.webpQuality, effort: 6, smartSubsample: true };

/** Catalog IDs become file names, so only plain slugs are accepted. */
function safeId(id) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Error(`Unexpected catalog id "${id}"`);
  return id;
}

const written = [];
async function save(pipeline, relPath) {
  const abs = path.join(PUBLIC, relPath);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  const info = await pipeline.toFile(abs);
  written.push({ relPath, bytes: info.size, width: info.width, height: info.height });
  return info;
}
async function saveDebug(name, rgbOrGray, width, height, channels) {
  if (!DEBUG_DIR) return;
  await fs.mkdir(DEBUG_DIR, { recursive: true });
  await sharp(rgbOrGray, { raw: { width, height, channels } }).png().toFile(path.join(DEBUG_DIR, name));
}

async function loadRgb(relPath) {
  const { data, info } = await sharp(path.join(ROOT, relPath))
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

// ---------------------------------------------------------------------------------------------
// Small float image helpers (row-major, interleaved channels)

/** Separable Gaussian blur with clamped edges. */
function blur(src, width, height, channels, sigma) {
  const r = Math.max(1, Math.ceil(sigma * 3));
  const kernel = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    kernel[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
    sum += kernel[i + r];
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < channels; c++) {
        let acc = 0;
        for (let i = -r; i <= r; i++) {
          const xx = Math.min(width - 1, Math.max(0, x + i));
          acc += src[(y * width + xx) * channels + c] * kernel[i + r];
        }
        tmp[(y * width + x) * channels + c] = acc;
      }
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < channels; c++) {
        let acc = 0;
        for (let i = -r; i <= r; i++) {
          const yy = Math.min(height - 1, Math.max(0, y + i));
          acc += tmp[(yy * width + x) * channels + c] * kernel[i + r];
        }
        out[(y * width + x) * channels + c] = acc;
      }
    }
  }
  return out;
}

/**
 * Push-pull hole filling (Gortler et al.): `rgb` holds colors, `weight` is 1 where the color is
 * known and 0 where it must be filled. Returns a full RGB image that equals the input where the
 * weight is 1 and smoothly interpolates (or extrapolates) everywhere else.
 */
function pushPull(rgb, weight, width, height) {
  const levels = [];
  let w = width;
  let h = height;
  let C = new Float32Array(width * height * 3);
  let A = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const a = weight[i];
    A[i] = a;
    C[i * 3] = rgb[i * 3] * a;
    C[i * 3 + 1] = rgb[i * 3 + 1] * a;
    C[i * 3 + 2] = rgb[i * 3 + 2] * a;
  }
  levels.push({ w, h, C, A });
  while (w > 1 || h > 1) {
    const nw = Math.max(1, Math.ceil(w / 2));
    const nh = Math.max(1, Math.ceil(h / 2));
    const NC = new Float32Array(nw * nh * 3);
    const NA = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        let sa = 0;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        for (let dy = 0; dy < 2; dy++) {
          const sy = 2 * y + dy;
          if (sy >= h) continue;
          for (let dx = 0; dx < 2; dx++) {
            const sx = 2 * x + dx;
            if (sx >= w) continue;
            const j = sy * w + sx;
            sa += A[j];
            sr += C[j * 3];
            sg += C[j * 3 + 1];
            sb += C[j * 3 + 2];
          }
        }
        if (sa > 0) {
          const o = y * nw + x;
          const na = Math.min(1, sa);
          const k = na / sa;
          NA[o] = na;
          NC[o * 3] = sr * k;
          NC[o * 3 + 1] = sg * k;
          NC[o * 3 + 2] = sb * k;
        }
      }
    }
    levels.push({ w: nw, h: nh, C: NC, A: NA });
    w = nw;
    h = nh;
    C = NC;
    A = NA;
  }
  const top = levels[levels.length - 1];
  let F = new Float32Array(3);
  const a0 = top.A[0] || 1;
  F[0] = top.C[0] / a0;
  F[1] = top.C[1] / a0;
  F[2] = top.C[2] / a0;
  for (let k = levels.length - 2; k >= 0; k--) {
    const L = levels[k];
    const P = levels[k + 1];
    const NF = new Float32Array(L.w * L.h * 3);
    for (let y = 0; y < L.h; y++) {
      const fy = Math.min(P.h - 1, Math.max(0, (y + 0.5) / 2 - 0.5));
      const y0 = Math.floor(fy);
      const y1 = Math.min(P.h - 1, y0 + 1);
      const ty = fy - y0;
      for (let x = 0; x < L.w; x++) {
        const fx = Math.min(P.w - 1, Math.max(0, (x + 0.5) / 2 - 0.5));
        const x0 = Math.floor(fx);
        const x1 = Math.min(P.w - 1, x0 + 1);
        const tx = fx - x0;
        const i = y * L.w + x;
        const a = L.A[i];
        for (let c = 0; c < 3; c++) {
          const up =
            F[(y0 * P.w + x0) * 3 + c] * (1 - tx) * (1 - ty) +
            F[(y0 * P.w + x1) * 3 + c] * tx * (1 - ty) +
            F[(y1 * P.w + x0) * 3 + c] * (1 - tx) * ty +
            F[(y1 * P.w + x1) * 3 + c] * tx * ty;
          NF[i * 3 + c] = L.C[i * 3 + c] + (1 - a) * up;
        }
      }
    }
    F = NF;
  }
  return F;
}

const mirror = (i, n) => {
  const t = ((i % (2 * n)) + 2 * n) % (2 * n);
  return t < n ? t : 2 * n - 1 - t;
};
const inRect = (x, y, [x0, y0, x1, y1], grow = 0) =>
  x >= x0 - grow && x < x1 + grow && y >= y0 - grow && y < y1 + grow;

// ---------------------------------------------------------------------------------------------
// Background plate for one collage

/**
 * Builds the page background with every shirt and the collar detail removed, on a canvas padded by
 * `pad` pixels on each side so frames can reach past the image edge.
 */
function buildPlate(img, cfg, pad) {
  const { data, width: W, height: H } = img;
  const PW = W + 2 * pad;
  const PH = H + 2 * pad;
  const rgb = new Float32Array(PW * PH * 3);
  const weight = new Float32Array(PW * PH);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const si = (y * W + x) * 3;
      const di = (y + pad) * PW + (x + pad);
      rgb[di * 3] = data[si];
      rgb[di * 3 + 1] = data[si + 1];
      rgb[di * 3 + 2] = data[si + 2];
      weight[di] = 1;
    }
  }
  const clear = ([x0, y0, x1, y1], grow) => {
    for (let y = Math.max(0, y0 - grow); y < Math.min(H, y1 + grow); y++) {
      for (let x = Math.max(0, x0 - grow); x < Math.min(W, x1 + grow); x++) {
        weight[(y + pad) * PW + (x + pad)] = 0;
      }
    }
  };
  for (const s of cfg.shirts) clear(s.box, 2);
  for (const r of cfg.exclude) clear(r, 2);

  const fill = pushPull(rgb, weight, PW, PH);

  // Grain: the high-frequency part of a clean background patch, mirror-tiled.
  const [tx0, ty0, tx1, ty1] = cfg.texture;
  const tw = tx1 - tx0;
  const th = ty1 - ty0;
  const patch = new Float32Array(tw * th * 3);
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const si = ((y + ty0) * W + (x + tx0)) * 3;
      const di = (y * tw + x) * 3;
      patch[di] = data[si];
      patch[di + 1] = data[si + 1];
      patch[di + 2] = data[si + 2];
    }
  }
  const patchLow = blur(patch, tw, th, 3, 3);
  const softWeight = blur(weight, PW, PH, 1, 1.5);
  const plate = new Float32Array(PW * PH * 3);
  for (let Y = 0; Y < PH; Y++) {
    const v = mirror(Y, th);
    for (let X = 0; X < PW; X++) {
      const u = mirror(X, tw);
      const i = Y * PW + X;
      const t = 1 - softWeight[i];
      const pi = (v * tw + u) * 3;
      for (let c = 0; c < 3; c++) {
        plate[i * 3 + c] = fill[i * 3 + c] + (patch[pi + c] - patchLow[pi + c]) * t;
      }
    }
  }
  return { plate, weight, PW, PH, pad };
}

/** Rows at the bottom of a box where only the hem's own width belongs to the shirt. */
const HEM_BAND = 14;
/** How far another shirt's box is grown when deciding what must not show. */
const NEIGHBOR_GROW = 2;
const smoothstep = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Composes one shirt's frame from the real photo and the background plate.
 *
 * Every pixel of the frame is one of:
 * - the shirt itself (inside its box; near the bottom of the box only across the hem): real photo;
 * - foreign (past the image edge, near another shirt's box, or in an excluded area): plate;
 * - contested (both of the above, for example the single row where two stacked shirts meet): real
 *   photo only where it clearly differs from the clean background, such as the tips of a collar,
 *   so a fading shadow from the shirt above does not leave a line;
 * - plain background: real photo, feathered into the plate next to foreign areas.
 */
function composeFrame(img, plateInfo, cfg, frame, ownShirts) {
  const { data, width: W, height: H } = img;
  const { plate, PW, pad } = plateInfo;
  const [fx0, fy0, fx1, fy1] = frame;
  const FW = fx1 - fx0;
  const FH = fy1 - fy0;
  const keep = new Float32Array(FW * FH);
  const forced = new Float32Array(FW * FH).fill(-1); // >= 0: fixed keep weight, -1: feathered
  const others = cfg.shirts.filter((s) => !ownShirts.includes(s));
  const isOwn = (X, Y) =>
    ownShirts.some(({ box: [bx0, by0, bx1, by1], hem }) => {
      const [hem0, hem1] = hem ?? [bx0, bx1];
      return (
        X >= bx0 && X < bx1 && Y >= by0 && Y < by1 &&
        !(Y >= by1 - HEM_BAND && (X < hem0 - 3 || X >= hem1 + 3))
      );
    });
  const plateAt = (X, Y, c) => plate[((Y + pad) * PW + (X + pad)) * 3 + c];
  for (let fy = 0; fy < FH; fy++) {
    for (let fx = 0; fx < FW; fx++) {
      const X = fx + fx0;
      const Y = fy + fy0;
      const i = fy * FW + fx;
      const outside = X < 0 || Y < 0 || X >= W || Y >= H;
      const own = !outside && isOwn(X, Y);
      const foreign =
        outside ||
        others.some((s) => inRect(X, Y, s.box, NEIGHBOR_GROW)) ||
        cfg.exclude.some((r) => inRect(X, Y, r, 1));
      if (own && foreign) {
        const p = (Y * W + X) * 3;
        const d = Math.hypot(
          data[p] - plateAt(X, Y, 0),
          data[p + 1] - plateAt(X, Y, 1),
          data[p + 2] - plateAt(X, Y, 2),
        );
        forced[i] = smoothstep(18, 34, d);
        keep[i] = forced[i];
      } else if (own) {
        forced[i] = 1;
        keep[i] = 1;
      } else if (foreign) {
        forced[i] = 0;
        keep[i] = 0;
      } else {
        keep[i] = 1;
      }
    }
  }
  const soft = blur(keep, FW, FH, 1, 1.2);
  const out = Buffer.alloc(FW * FH * 3);
  const mask = DEBUG_DIR ? Buffer.alloc(FW * FH) : null;
  for (let fy = 0; fy < FH; fy++) {
    for (let fx = 0; fx < FW; fx++) {
      const X = fx + fx0;
      const Y = fy + fy0;
      const i = fy * FW + fx;
      const k = forced[i] >= 0 ? forced[i] : soft[i];
      const pi = ((Y + pad) * PW + (X + pad)) * 3;
      for (let c = 0; c < 3; c++) {
        const real = k > 0 ? data[(Y * W + X) * 3 + c] : 0;
        const v = k * real + (1 - k) * plate[pi + c];
        out[i * 3 + c] = Math.max(0, Math.min(255, Math.round(v)));
      }
      if (mask) mask[i] = Math.round(k * 255);
    }
  }
  return { rgb: out, width: FW, height: FH, mask };
}

/** Loads a collage and builds its background plate, padded to cover every frame that uses it. */
async function loadCollageWithPlate(collageId, cfg, extraFrames = []) {
  const img = await loadRgb(cfg.source);
  const frames = [...cfg.shirts.map((s) => s.frame), ...extraFrames];
  const overflow = Math.max(
    8,
    ...frames.flatMap((f) => [-f[0], -f[1], f[2] - img.width, f[3] - img.height]),
  );
  const plateInfo = buildPlate(img, cfg, Math.ceil(overflow) + 8);
  if (DEBUG_DIR) {
    const { plate, PW, PH } = plateInfo;
    const buf = Buffer.alloc(PW * PH * 3);
    for (let i = 0; i < buf.length; i++) buf[i] = Math.max(0, Math.min(255, Math.round(plate[i])));
    await saveDebug(`plate-${collageId}.png`, buf, PW, PH, 3);
  }
  return { img, plateInfo };
}

// ---------------------------------------------------------------------------------------------
// Parts

async function buildCollages() {
  for (const c of collages) {
    const src = path.join(ROOT, c.original);
    const meta = await sharp(src).metadata();
    if (c.image?.width && c.image.width !== meta.width) {
      console.warn(`  warning: ${c.id} catalog width ${c.image.width} differs from original ${meta.width}`);
    }
    const id = safeId(c.id);
    for (const w of OUT.collageWidths) {
      await save(sharp(src).resize({ width: w, kernel: 'lanczos3' }).webp(WEBP), `collections/${id}-${w}.webp`);
    }
    await save(sharp(src).webp(WEBP), `collections/${id}-full.webp`);
  }
}

async function buildMockups() {
  const byCollage = new Map();
  for (const p of people) {
    if (!p.mockup) continue;
    if (!byCollage.has(p.mockup.collageId)) byCollage.set(p.mockup.collageId, []);
    byCollage.get(p.mockup.collageId).push(p);
  }
  for (const [collageId, persons] of byCollage) {
    const cfg = cropBoxes.collages[collageId];
    if (!cfg) {
      console.warn(`  warning: no crop boxes for collage "${collageId}"; skipped ${persons.map((p) => p.id).join(', ')}`);
      continue;
    }
    const { img, plateInfo } = await loadCollageWithPlate(collageId, cfg);
    const [outW, outH] = cfg.mockupSize;
    for (const person of persons) {
      const shirt = cfg.shirts.find((s) => s.slot === person.mockup.slot);
      if (!shirt) {
        console.warn(`  warning: ${collageId} has no slot ${person.mockup.slot} (needed by ${person.id})`);
        continue;
      }
      if (shirt.personId && shirt.personId !== person.id) {
        console.warn(`  warning: ${collageId} slot ${shirt.slot} is listed for ${shirt.personId}, catalog says ${person.id}`);
      }
      const frame = composeFrame(img, plateInfo, cfg, shirt.frame, [shirt]);
      if (DEBUG_DIR) {
        await saveDebug(`mask-${person.id}.png`, frame.mask, frame.width, frame.height, 1);
      }
      const pipeline = sharp(frame.rgb, { raw: { width: frame.width, height: frame.height, channels: 3 } })
        .resize({ width: outW, height: outH, fit: 'fill', kernel: 'lanczos3' })
        .webp(WEBP);
      const relPath = `mockups/${safeId(person.id)}.webp`;
      if (person.mockup.image && person.mockup.image !== `/${relPath}`) {
        console.warn(`  warning: ${person.id} mockup.image is ${person.mockup.image}; wrote /${relPath}`);
      }
      await save(pipeline, relPath);
    }
  }
}

async function buildCollar() {
  for (const c of collages) {
    const cfg = cropBoxes.collages[c.id];
    if (!cfg?.collar) {
      console.warn(`  warning: no collar crop for ${c.id}`);
      continue;
    }
    const [x0, y0, x1, y1] = cfg.collar;
    const w = x1 - x0;
    let pipeline = sharp(path.join(ROOT, cfg.source))
      .extract({ left: x0, top: y0, width: w, height: y1 - y0 })
      .resize({ width: OUT.collarWidth, kernel: 'lanczos3' });
    // Mild sharpening only when the crop had to be enlarged.
    if (w < OUT.collarWidth * 0.97) pipeline = pipeline.sharpen({ sigma: 0.6 });
    const relPath = `collar/${safeId(c.id)}.webp`;
    if (c.collarImage && c.collarImage !== `/${relPath}`) {
      console.warn(`  warning: ${c.id} collarImage is ${c.collarImage}; wrote /${relPath}`);
    }
    await save(pipeline.webp({ ...WEBP, quality: 82 }), relPath);
  }
}

// ---------------------------------------------------------------------------------------------
// Brand icons and the Open Graph card
//
// All lettering is outline data traced from Source Serif 4, the site's display face (SIL Open Font
// License 1.1), so the icons look the same on every machine and never depend on installed fonts:
// - monogram: "JV" at weight 800, optical size 8 (sturdy enough to read at 16 px), placed in a
//   64 unit square;
// - wordmark lines: weight 700, optical size 18 (close to the inside-collar print), tracking 0.04em;
// - headline lines: weight 700, optical size 60 (how the site sets its hero headline).
// Line paths are in pixels of a 240 px render, with the origin at the left end of the baseline.

const BRAND_GLYPHS = {
  monogram:
    "M25.63 13.89L26.08 13.89L26.12 13.99L26.1 17.36L22.56 17.39L22.52 17.44L22.52 34.37L22.43 37.3L22.2 39.47L21.83 41.27L21.39 42.62L20.71 44.04L19.28 46.06L18.06 47.37L17.46 47.89L16.49 48.57L14.84 49.38L13.94 49.67L12.81 49.91L11.77 50.06L10.34 50.11L9.29 50.06L8.32 49.92L7.49 49.69L6.6 49.3L5.78 48.69L5.36 48.16L5.14 47.71L5 47.19L5.07 46.59L5.45 45.61L6.03 44.86L6.6 44.46L7.64 44.09L8.32 44.04L9.59 44.16L10.57 44.55L11.02 44.89L11.65 45.54L13.04 47.6L13.86 47.61L13.95 47.56L13.62 42.24L13.53 39.77L13.52 17.44L13.41 17.39L9.52 17.37L9.51 13.92ZM26.86 13.92L42.83 13.92L42.83 17.36L39.11 17.39L39.02 17.44L45.68 38.79L45.78 39.08L45.86 39.12L46.38 39.12L46.48 38.94L49.42 25.98L52.12 17.44L52.07 17.39L48.45 17.36L48.45 13.92L59 13.92L59 17.36L56.12 17.39L56.01 17.44L47.05 43.31L39.64 43.34L39.53 43.29L29.84 17.51L29.75 17.39L26.86 17.36Z",
  capHeight: 163,
  lines: {
    wm1: {
      width: 1742,
      top: -163,
      bottom: 35,
      d: "m413 -152l2 2-2 34-21 0-5-27-9-4-15 0-6 2-9 9-3 10 3 11 7 7 42 21 11 8 8 9 6 14 1 12-2 15-5 10-9 9-7 5-14 6-16 3-22 0-15-2-15-4-11-5 0-38 22 1 6 29 16 4 15-1 9-3 8-7 2-11-2-11-7-7-46-24-9-8-7-9-4-10-1-14 1-13 6-12 14-13 14-6 12-2 27 0 17 4zm1160 1l0 37-18 0-7-29-2-2-16-3-10 1-9 3-10 8-10 12-6 14-4 20 0 17 4 26 10 20 8 8 8 5 10 3 8 0 10-1-1-48-1-2-20-2 0-13 73-1 1 14-12 1 0 2-1 52-13 6-17 5-16 2-20 0-25-5-21-11-11-10-8-12-6-15-3-16 0-24 2-13 5-15 8-14 8-10 12-9 15-7 15-4 21-2 16 1 18 4zm-219 -8l5 2 48 141 1 1 15 2 0 13-76 0 0-13 18-3-10-29-48 0-9 28 17 3 1 14-53 0 0-14 19-3 48-140 1-2zm-1254 1l3 1-1 13-18 3 0 107-2 20-6 19-13 16-14 10-9 3-11 1-9 0-11-3-6-5-3-8 4-9 6-5 7-1 10 2 17 12-1-159-22-3 0-13zm22 1l80 0-1 13-19 3 0 87 4 18 7 11 8 5 14 2 14-2 10-6 7-11 4-17 0-87-21-3 0-13 58 0-1 13-18 1-1 2 0 75-1 20-6 20-7 11-9 8-11 6-12 4-28 1-23-6-10-6-8-8-7-13-4-17-1-95-18-3zm462 -1l0 45-19 0-5-30-26-1 0 2 0 126 20 2 1 14-84 0 0-14 21-2 0-126-2-2-25 0-5 31-20 0 1-45zm72 1l79 0-1 13-19 3 32 98 34-98-19-3 0-13 54 0-1 13-17 2-1 2-49 140-26 0-50-139-3-4-13-1zm256 -1l0 14-18 3 0 92 0 33 18 2 1 14-80 0 0-14 19-2 0-94 0-31-19-3 0-13zm187 5l-1 9-19 2 0 2-1 140-23 0-83-121 1 104 26 3 1 14-64 0 0-14 20-3 0-124-1-2-17-1 0-14 56 0 68 99 0-81-27-4 0-13 62-1 2 1zm165 -5l0 45-19 0-5-30-26-1 0 2 0 126 20 2 1 14-84 0 0-14 21-2 0-126-2-2-25 0-5 31-20 0 1-45zm346 1l125 0 1 41-19 0-6-27-40 0 0 54 24 0 4-18 14-1 1 52-1 1-14 0-4-19-24 1 0 58 44 0 6-27 19 0 2 2-3 40-129 0 0-14 19-2 0-92 0-33-19-3zm-279 36l-19 59 0 2 38-1z",
    },
    wm2: {
      width: 2084,
      top: -163,
      bottom: 4,
      d: "m283 -160l13 5 15 10 11 13 8 14 4 11 3 18 0 21-3 18-6 15-8 12-12 12-11 7-13 5-15 3-17 0-13-2-14-5-13-8-11-10-10-14-6-15-3-18 0-21 3-18 6-15 8-12 13-13 11-7 15-6 11-2 13-1zm550 0l13 5 15 10 11 13 8 14 4 11 3 18 0 21-3 18-6 15-8 12-12 12-11 7-13 5-15 3-17 0-13-2-14-5-13-8-11-10-10-14-6-15-3-18 0-21 3-18 6-15 8-12 13-13 11-7 15-6 11-2 13-1zm385 9l1 37-1 0-18 0-7-27-2-4-15-3-10 1-10 3-9 6-11 14-6 14-3 15-2 16 1 16 3 15 9 19 8 8 9 6 7 3 12 1 8 0 1-1 0-49-21-3 0-14 74 0 0 14-12 1-1 2-1 52-12 6-17 5-15 2-20 0-26-5-21-11-11-11-9-12-6-15-3-17 0-21 3-17 6-16 7-11 8-9 12-9 15-7 16-4 21-2 15 1 18 4zm143 -9l13 5 15 10 11 13 8 14 4 11 3 18 0 21-3 18-6 15-8 12-12 12-11 7-13 5-15 3-17 0-13-2-14-5-13-8-11-10-10-14-6-15-3-18 0-21 3-18 6-15 8-12 13-13 11-7 15-6 11-2 13-1zm-1198 9l0 7-21 4 0 140-21 0-2-1-82-120 0 104 26 3 0 14-63 0 1-14 19-3 0-124 0-2-18-1 0-13 57 0 67 97 0-80-26-4-1-13 63-1 1 1zm194 -6l144 0 0 44-19 0-6-31-25 0-1 2 0 126 21 2 0 14-84 0 1-14 19-2 1-1 0-125-1-2-25 0-5 31-20 0zm353 2l1 39-20 0-5-28-41 0-1 2 0 53 26 0 3-18 14-1 1 2 0 53-15 0-4-21-24 0-1 2 0 56 22 2 0 14-82 0 0-14 18-2 0-33 0-92-18-3 0-14 125 0zm199 -2l94-1 22 5 15 11 6 8 3 10 0 11-3 10-5 7-9 7-11 5-15 4 19 4 11 10 7 16 6 34 19 2 0 14-16 3-18 0-13-3-8-5-6-11-6-33-4-13-7-8-12-2-9 1 0 55 19 2 0 14-78 0 0-14 18-2 0-107 0-18-18-3zm526 0l144 0 0 44-19 0-6-31-25 0-1 2 0 126 21 2 0 14-84 0 1-14 19-2 1-1 0-125-1-2-25 0-5 31-20 0zm309 0l1 44-20 0-5-31-25 0-2 2 1 126 20 2 0 14-83 0 0-14 20-2 0-126 0-2-25 0-6 31-19 0 0-44zm23 0l125-1 2 41-1 1-19 0-6-28-40 1-1 54 25 0 4-18 14 0 1 51-1 1-14-1-3-18-25 0-1 59 46 0 6-27 19 0-1 42-130 0 1-14 17-2 1-33-1-92-18-3zm317 4l0 9-19 2-1 2 0 140-23 0-83-121 0 104 27 3 0 14-64 0 1-14 20-3 0-124-1-2-17-1 0-14 56 0 68 99-1-81-26-4 0-13 62-1 1 1zm-1824 142l9-1 7-4 9-12 7-23 2-28-3-32-7-20-9-12-8-4-7-1-7 1-8 4-7 7-4 7-7 23-2 27 2 27 7 24 6 9 7 5zm550 0l9-1 7-4 9-12 7-23 2-28-3-32-7-20-9-12-8-4-7-1-7 1-8 4-7 7-4 7-7 23-2 27 2 27 7 24 6 9 7 5zm528 0l9-1 7-4 9-12 7-23 2-28-3-32-7-20-9-12-8-4-7-1-7 1-8 4-7 7-4 7-7 23-2 27 2 27 7 24 6 9 7 5zm-368 -76l16 0 8-2 8-5 4-6 3-9 0-13-4-10-8-8-10-3-18 1z",
    },
    tag1: {
      width: 1217,
      top: -176,
      bottom: 3,
      d: "m260 0l-51 0 0-6 11-2 1-67-3-14-4-4-7-2-12 3-9 8 1 76 11 2 0 6-58 0 1-6 12-2 1-146-1-2-13-3 0-5 43-12 4 3-1 79 14-13 15-6 9-1 12 2 5 3 6 7 4 8 2 11 1 75 12 3 0 5zm846 -175l2-1 3 4-1 164 12 2 0 6-44 3-1-17-10 11-13 6-15 0-10-3-9-6-5-6-5-9-3-10-2-27 2-14 4-13 11-17 10-8 9-3 10-1 11 2 7 4 8 9 1-56-14-4 0-5zm-671 20l0 12-3 6-5 4-7 1-7 0-6-3-4-6-1-7 1-6 4-6 5-4 7-1 6 1 6 4zm-432 -2l125 0 2 45-1 1-5-1-17-39-24 1 0 141 1 1 16 2 1 6-72 0 1-6 16-2 1-1 0-141-24-1-17 39-5 1-1-1zm321 44l19 0 16 7 12 14 4 16-1 17-61 1 1 13 3 10 5 9 8 7 10 4 10 0 10-3 11-8 4 3-6 10-6 6-12 7-10 3-11 0-13-1-11-4-8-5-7-7-6-9-4-11-2-10 0-16 2-12 8-19 6-8 10-8zm110 0l2 3 0 102 11 2 1 6-58 0 0-6 12-2 1-68-1-16-13-4-1-4 43-14zm114 3l4 6 2 7-2 8-3 4-7 4-10 0-7-3-8-10-8 12-5 12 1 62 13 2 1 6-61 0 1-6 12-2 1-62-1-22-13-4 0-5 43-13 3 4 0 25 10-17 9-9 13-3 7 1zm319 5l13 13 6 12 3 12 1 13-1 12-3 12-5 10-7 9-7 6-17 8-25 1-13-3-8-4-14-13-5-9-4-12-1-26 3-14 5-10 12-15 12-7 10-3 12-1 14 1 11 3zm126 -5l4 5 3 8-2 7-4 6-7 3-10 0-7-4-7-10-8 12-5 12 0 63 14 2 1 6-61 0 0-6 12-2 1-62-1-22-13-4 0-5 43-13 4 4 0 25 8-15 9-10 6-3 7-1 8 1zm215 3l3 3-2 27-5 0-11-27-2-2-12-2-9 2-7 7-2 8 2 8 4 4 34 17 7 5 5 7 3 9 1 14-3 9-4 7-12 10-16 4-20 0-9-2-16-7 1-31 5 1 12 29 5 3 12 1 11-2 7-6 3-6-2-10-4-6-34-17-7-5-5-7-3-10 0-11 2-9 4-7 11-10 17-5 20 1zm-604 -2l59-1-1 5-12 4 19 64 22-64-1-2-13-2 0-5 51 0-1 5-12 4 20 64 21-64-1-2-13-2-1-4 35-1 1 5-12 2-1 3-34 100-15 0-25-75-24 75-16 0-1 0-35-101-10-4zm-291 43l22 0 6-2 4-3 1-6 0-13-2-9-5-6-10-2-5 3-4 5-5 13zm521 63l10-3 6-9 4-17 1-22-1-23-3-15-7-12-9-3-9 3-6 8-4 15-2 26 1 20 4 19 3 6 4 4zm228 -10l7-2 9-8 0-65-7-6-10-3-10 3-6 8-4 12-2 21 2 20 4 11 7 7z",
    },
    tag2: {
      width: 1057,
      top: -176,
      bottom: 59,
      d: "m285 -175l3-1 3 4 0 164 11 2 0 6-57 0-1-5 13-3 0-146 0-2-13-3-1-4 1-2zm69 0l2-1 4 4-1 164 12 3 0 5-57 0-1 0 0-6 12-2 1-146-13-5-1-4 1-2zm650 175l-42 0-25-55-7 7 1 38 1 2 10 2 1 6-58 0 0-6 12-2 1-146-1-2-13-4 0-5 43-11 4 3 0 114 39-41 0-2-17-3 0-5 48 0-1 6-19 3-20 21 34 72 11 3 0 5zm-784 -155l1 12-3 6-5 4-7 1-7 0-6-3-4-6-1-7 1-6 4-6 5-4 7-1 6 1 6 4zm-94 9l11-1 1 2 0 35 24 1 0 6-1 0-23 0-1 2 1 81 3 5 6 3 10-1 7-6 4 4-4 6-7 7-13 5-21-1-8-4-6-6-4-15 0-78-1-2-14 0 1-6 16-3zm-55 39l3 3-2 27-5 0-11-27-2-2-12-2-9 2-7 7-2 8 2 8 4 4 34 17 7 5 5 7 3 9 1 14-3 9-4 7-12 10-16 4-20 0-9-2-16-7 1-31 5 1 12 29 5 3 12 1 11-2 7-6 2-6-1-10-4-6-34-17-7-5-5-7-3-10 0-11 2-9 4-7 11-10 17-5 20 1zm149 -6l2 3 0 102 11 2 0 6-57 0 0-6 12-2 1-68-1-16-13-4-1-4 43-14zm282 6l3 3-1 27-5 0-13-29-12-2-10 2-6 6-3 9 2 7 4 5 36 18 11 11 2 7 2 10-2 11-4 9-10 10-9 4-10 2-20 0-9-2-16-7 1-31 4 1 13 30 5 2 12 1 11-2 6-5 3-10-2-8-4-5-35-18-10-10-3-8-1-9 2-12 4-8 4-6 9-6 16-4 19 1zm117 -1l7 5 7 9 6 20 1 16-1 16-2 10-5 13-12 15-7 4-10 3-13 0-7-2-16-13 1 63 14 2 0 6-60 0 0-6 12-2 1-120-1-23-13-4 0-5 43-13 3 3 1 15 10-11 12-6 15-1zm84 -5l20 0 14 6 6 6 6 8 5 15 0 16-1 3-61 1 1 11 4 13 7 11 7 5 9 3 10 0 10-3 10-8 4 3-5 9-6 7-10 6-13 4-10 0-14-1-17-8-6-5-8-11-6-20 0-23 3-13 4-9 8-11 7-7 9-5zm171 108l-8 6-11 2-15-2-6-5-5-8-10 10-13 5-15 0-9-3-5-4-5-7-3-12 2-10 5-10 16-13 36-12 1-1-1-21-2-8-4-6-5-2-12 1-2 18-3 8-6 5-6 1-6 0-4-2-5-8 3-9 6-9 14-9 11-3 13-1 19 2 13 8 6 11 3 14 1 64 1 3 3 1 5-1 4-4 3 2 0 3zm-182 -61l22 0 9-4 3-9-1-13-3-8-3-4-5-3-5 0-5 2-4 5-5 12zm-107 53l8-3 7-8 5-16 1-17-1-16-5-14-7-8-9-2-8 2-8 8 0 65 6 6zm225 -1l11 0 8-5 0-42-8 2-9 5-7 7-3 6-2 10 1 7 3 6zm244 9l-5 5-5 2-9 0-6-2-5-5-2-5-1-6 3-9 5-6 7-3 6 0 7 3 5 5 2 5 1 7z",
    },
  },
};

function monogramSvg({ radius = 12, scale = 1, title = true } = {}) {
  const transform = scale === 1 ? '' : ` transform="translate(32 32) scale(${scale}) translate(-32 -32)"`;
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">',
    title ? '<title>Just Vintage, Not Forgotten</title>' : '',
    `<rect width="64" height="64"${radius ? ` rx="${radius}"` : ''} fill="${BRAND.oatmeal}"/>`,
    `<path fill="${BRAND.red}"${transform} d="${BRAND_GLYPHS.monogram}"/>`,
    '</svg>',
  ].join('');
}

/** Rasterizes a 64 unit SVG at exactly `size` pixels. */
function renderSquare(svg, size) {
  return sharp(Buffer.from(svg), { density: (72 * size) / 64 }).resize(size, size).png({ compressionLevel: 9 });
}

async function buildIcons() {
  const favicon = monogramSvg();
  await fs.writeFile(path.join(PUBLIC, 'favicon.svg'), `${favicon}\n`);
  written.push({ relPath: 'favicon.svg', bytes: Buffer.byteLength(favicon) + 1, width: 64, height: 64 });
  await save(renderSquare(monogramSvg({ title: false }), 32), 'favicon-32.png');
  // iOS rounds the corners itself, so the touch icon is a full-bleed square with more breathing room.
  await save(renderSquare(monogramSvg({ radius: 0, scale: 0.84, title: false }), 180), 'apple-touch-icon.png');
  await buildOgImage();
}

/** 1200x630 social card: wordmark and headline on oatmeal, beside a crop of the Heritage Six collage. */
async function buildOgImage() {
  const W = 1200;
  const H = 630;
  const og = cropBoxes.og;
  const cfg = cropBoxes.collages[og.collageId];
  const { img, plateInfo } = await loadCollageWithPlate(og.collageId, cfg, [og.frame]);
  const own = cfg.shirts.filter((s) => og.slots.includes(s.slot));
  const panel = composeFrame(img, plateInfo, cfg, og.frame, own);
  const panelW = Math.round((panel.width * H) / panel.height);
  const panelPng = await sharp(panel.rgb, { raw: { width: panel.width, height: panel.height, channels: 3 } })
    .resize(panelW, H, { fit: 'fill', kernel: 'lanczos3' })
    .png()
    .toBuffer();

  const { lines, capHeight } = BRAND_GLYPHS;
  const wm = 34 / capHeight; // wordmark cap height 34 px
  const hd = 70 / capHeight; // headline cap height 70 px
  const x0 = 88;
  const wmLead = 50; // baseline to baseline
  const hdLead = 112;
  const ruleGap = 30;
  const ruleW = 56;
  const ruleH = 3;
  // Block from the wordmark cap line to the headline descender, centered vertically.
  const blockH =
    34 + wmLead + ruleGap + ruleH + ruleGap - lines.tag1.top * hd + hdLead + lines.tag2.bottom * hd;
  const top = Math.round((H - blockH) / 2);
  const b1 = top + 34;
  const b2 = b1 + wmLead;
  const ruleY = b2 + ruleGap;
  const b3 = ruleY + ruleH + ruleGap - lines.tag1.top * hd;
  const b4 = b3 + hdLead;
  const line = (l, y, s) => `<path transform="translate(${x0} ${y.toFixed(1)}) scale(${s.toFixed(5)})" d="${l.d}"/>`;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<g fill="${BRAND.red}" fill-rule="evenodd">${line(lines.wm1, b1, wm)}${line(lines.wm2, b2, wm)}`,
    `<rect x="${x0}" y="${ruleY}" width="${ruleW}" height="${ruleH}"/></g>`,
    `<g fill="${BRAND.ink}" fill-rule="evenodd">${line(lines.tag1, b3, hd)}${line(lines.tag2, b4, hd)}</g>`,
    '</svg>',
  ].join('');

  const card = sharp({ create: { width: W, height: H, channels: 3, background: BRAND.oatmeal } })
    .composite([
      { input: panelPng, left: W - panelW, top: 0 },
      { input: Buffer.from(svg), left: 0, top: 0 },
    ])
    .jpeg({ quality: 86, mozjpeg: true, chromaSubsampling: '4:4:4' });
  await save(card, 'og-image.jpg');
}

// ---------------------------------------------------------------------------------------------

const started = Date.now();
if (only.includes('collages')) {
  console.log('Collages');
  await buildCollages();
}
if (only.includes('mockups')) {
  console.log('Mockups');
  await buildMockups();
}
if (only.includes('collar')) {
  console.log('Collar details');
  await buildCollar();
}
if (only.includes('icons')) {
  console.log('Icons');
  await buildIcons();
}

const groups = new Map();
for (const f of written) {
  const key = f.relPath.includes('/') ? f.relPath.split('/')[0] : 'icons';
  const g = groups.get(key) ?? { count: 0, bytes: 0 };
  g.count++;
  g.bytes += f.bytes;
  groups.set(key, g);
}
let total = 0;
for (const [key, g] of groups) {
  total += g.bytes;
  console.log(`  ${key.padEnd(12)} ${String(g.count).padStart(3)} files  ${(g.bytes / 1024).toFixed(1).padStart(8)} KB`);
}
console.log(`  ${'total'.padEnd(12)} ${String(written.length).padStart(3)} files  ${(total / 1024).toFixed(1).padStart(8)} KB  (${((Date.now() - started) / 1000).toFixed(1)} s)`);
