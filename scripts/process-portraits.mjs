#!/usr/bin/env node
/**
 * Portrait pipeline: turns accepted portrait photos into the two halftone print masks the
 * shirt preview paints through (SPEC.md sections 9 and 11, docs/portrait-pipeline.md).
 *
 * For each research/portraits/<personId>.json with "status": "accepted":
 *   1. Read the original photo (the provenance "file", in assets-src/portraits/original/).
 *   2. Lift the subject with Apple Vision (scripts/lift-subject.swift). The cutout is cached
 *      in assets-src/portraits/cutout/<personId>.png and reused. When lifting fails, the
 *      photo is used whole with an elliptical vignette.
 *   3. Frame head and shoulders: top of the head 6% from the top, centered, and the bust
 *      zoomed (up to 1.45x) until it runs into the bottom fade, so every portrait prints at
 *      the same overall size. Per-person corrections live in scripts/portrait-framing.json.
 *   4. Grayscale, clean the cutout edge, normalize contrast (levels plus CLAHE), sharpen.
 *   5. Screen two halftone masks into public/portraits/ (800x960, white RGB, alpha = ink):
 *        <personId>-light.webp   LIGHT ink on DARK garments: highlights carry ink
 *        <personId>-dark.webp    DARK ink on LIGHT garments: shadows carry ink
 *   6. Write research/portraits/manifest.json, which scripts/build-catalog.mjs merges into
 *      the catalog as person.portrait.
 *
 * Usage:
 *   node scripts/process-portraits.mjs [options]
 *
 * Options:
 *   --only <personId>   process only this person (repeat it, or separate IDs with commas)
 *   --force             rebuild masks even when they are up to date
 *   --relift            run subject lifting again even when a cutout is cached
 *   --proof <dir>       also write proof sheets (masks printed on sample garments) to <dir>
 *   --out <dir>         write masks to <dir> instead of public/portraits/ and leave the
 *                       manifest alone (for trying settings without touching the site)
 *   --framing <file>    read per-person corrections from <file> instead of
 *                       scripts/portrait-framing.json (for trying corrections; needs --out)
 *   --screen <kind>     halftone screen: "dots" (default) or "grain"
 *   --prune             delete masks in public/portraits/ that have no accepted provenance
 *   --help              show this help
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

import {
  FILL_BOTTOM_FRACTION,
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
  cutFade,
  fillRegions,
  rasterizePolygons,
  regionMask,
  seedFromString,
  splitLumaAndMatte,
  stretchLevels,
  unsharp,
} from './lib/portrait-halftone.mjs';
import { checkFraming, polygonsIn, toneFor } from './lib/portrait-framing.mjs';

const scriptPath = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(scriptPath), '..');
const rel = (...parts) => path.join(root, ...parts);

const PATHS = {
  provenance: rel('research/portraits'),
  manifest: rel('research/portraits/manifest.json'),
  originals: rel('assets-src/portraits/original'),
  cutouts: rel('assets-src/portraits/cutout'),
  output: rel('public/portraits'),
  framing: rel('scripts/portrait-framing.json'),
  liftSource: rel('scripts/lift-subject.swift'),
  library: rel('scripts/lib/portrait-halftone.mjs'),
  framingLibrary: rel('scripts/lib/portrait-framing.mjs'),
  cache: rel('node_modules/.cache/jvnf-portraits'),
};

/** Look settings. Changing any of them rebuilds every mask on the next run. */
const SETTINGS = {
  screen: 'dots',
  dots: { cellPx: 6.36, superSample: 4 },
  grain: { grainPx: 1.3, scale: 2 },
  clahe: { width: 112, height: 112, maxSlope: 2, mix: 0.35 },
  sharpen: { sigma: 1.3, amount: 0.65 },
  tone: TONE_DEFAULTS,
  /** Fade lengths toward an edge of the photo that falls inside the frame (fractions). */
  edgeFade: { top: 0.012, side: 0.12, bottom: 0.14 },
  /** Softness, in output pixels, of the edges of `erase` and `keep` regions. */
  regionFeather: 4,
  minFaceConfidence: 0.5,
  webp: { lossless: true, effort: 6 },
};

/** Proof sheet pairings: [garment name, garment hex, ink name, ink hex, mask]. */
const PROOF_PAIRS = [
  ['Washed Black', '#2A2A2C', 'Vintage Cream', '#EFE3CA', 'light'],
  ['Sand', '#D2BA9F', 'Brick Red', '#8A2A22', 'dark'],
  ['Royal Purple', '#3A1846', 'Old Gold', '#D6A84C', 'light'],
  ['Bone White', '#E6E2DD', 'Near Black', '#252220', 'dark'],
];

const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.tif', '.tiff', '.webp'];
/** Cached cutouts are stored at most this many pixels on the long side (plenty for 800x960). */
const CUTOUT_MAX_SIZE = 2400;
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// ---------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------

function printHelp() {
  const lines = fs.readFileSync(scriptPath, 'utf8').split('\n');
  const start = lines.findIndex((line) => line.startsWith(' * Usage:'));
  const end = lines.findIndex((line, i) => i > start && line.startsWith(' */'));
  console.log(
    lines
      .slice(start, end)
      .map((line) => line.replace(/^ \* ?/, ''))
      .join('\n'),
  );
}

function parseArgs(argv) {
  const options = { only: new Set(), force: false, relift: false, proof: null, out: null, framing: null, prune: false, screen: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined || next.startsWith('--')) throw new Error(`${arg} needs a value`);
      return next;
    };
    if (arg === '--only') value().split(',').filter(Boolean).forEach((id) => options.only.add(id.trim()));
    else if (arg.startsWith('--only=')) arg.slice(7).split(',').filter(Boolean).forEach((id) => options.only.add(id.trim()));
    else if (arg === '--force') options.force = true;
    else if (arg === '--relift') options.relift = true;
    else if (arg === '--prune') options.prune = true;
    else if (arg === '--proof') options.proof = path.resolve(value());
    else if (arg === '--out') options.out = path.resolve(value());
    else if (arg === '--framing') options.framing = path.resolve(value());
    else if (arg === '--screen') options.screen = value();
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (options.framing && !options.out) throw new Error('--framing only works together with --out, so trial corrections never reach the site');
  if (options.screen && !['dots', 'grain'].includes(options.screen)) {
    throw new Error(`--screen must be "dots" or "grain", not "${options.screen}"`);
  }
  return options;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw new Error(`${path.relative(root, file)}: ${error.message}`);
  }
};

const sha1 = (...parts) => {
  const hash = createHash('sha1');
  for (const part of parts) hash.update(typeof part === 'string' ? part : JSON.stringify(part ?? null));
  return hash.digest('hex');
};

const fileStamp = (file) => {
  try {
    const stat = fs.statSync(file);
    return `${stat.size}:${Math.round(stat.mtimeMs)}`;
  } catch {
    return 'missing';
  }
};

const kb = (file) => `${Math.round(fs.statSync(file).size / 1024)} KB`;

/** Visible text never carries em or en dashes (SPEC.md rule 7). */
const noDashes = (text) =>
  String(text ?? '')
    .replace(/\s*[\u2014\u2013]\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();

/** Resolves a project-relative path and refuses anything outside the project. */
function insideProject(relativePath) {
  const resolved = path.resolve(root, relativePath);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
  return resolved;
}

function writeFileAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  fs.writeFileSync(temporary, data);
  fs.renameSync(temporary, file);
}

// ---------------------------------------------------------------------------
// Per-person corrections (scripts/portrait-framing.json, checked by lib/portrait-framing.mjs)
// ---------------------------------------------------------------------------

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

function loadFraming(file = PATHS.framing) {
  const label = file.startsWith(root + path.sep) ? path.relative(root, file) : file;
  return checkFraming(readJson(file, {}), label);
}

// ---------------------------------------------------------------------------
// Catalog names (for alt text)
// ---------------------------------------------------------------------------

function loadDisplayNames() {
  const names = new Map();
  const add = (id, name) => {
    if (typeof id === 'string' && typeof name === 'string' && name.trim() && !names.has(id)) names.set(id, name.trim());
  };
  for (const person of readJson(rel('src/data/catalog/people.json'), [])) add(person.id, person.displayName);
  for (const person of readJson(rel('research/seed/people.seed.json'), [])) add(person.id, person.displayName);
  for (const dir of ['research/quotes', 'research/d9']) {
    const full = rel(dir);
    if (!fs.existsSync(full)) continue;
    const files = fs.readdirSync(full).filter((f) => f.endsWith('.json')).sort((a, b) => {
      // Prefer fact-checked files.
      const score = (f) => (f.endsWith('.verified.json') ? 0 : 1);
      return score(a) - score(b) || a.localeCompare(b);
    });
    for (const file of files) {
      try {
        const data = readJson(path.join(full, file), {});
        for (const person of [...(data.people ?? []), ...(data.founders ?? [])]) add(person.personId, person.displayName);
      } catch {
        // A research file mid-edit is not our problem; the names it holds are optional here.
      }
    }
  }
  return names;
}

// ---------------------------------------------------------------------------
// Provenance
// ---------------------------------------------------------------------------

function loadProvenance() {
  if (!fs.existsSync(PATHS.provenance)) return { accepted: [], problems: [] };
  const accepted = [];
  const problems = [];
  const files = fs
    .readdirSync(PATHS.provenance)
    .filter((f) => f.endsWith('.json') && f !== 'manifest.json' && !f.startsWith('.'))
    .sort();
  for (const file of files) {
    let record;
    try {
      record = readJson(path.join(PATHS.provenance, file), null);
    } catch (error) {
      problems.push(`${file}: unreadable JSON (${error.message})`);
      continue;
    }
    if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
    const personId = record.personId ?? path.basename(file, '.json');
    if (record.status !== 'accepted') continue;
    if (!ID_PATTERN.test(personId)) {
      problems.push(`${file}: personId "${personId}" is not kebab-case`);
      continue;
    }
    if (personId !== path.basename(file, '.json')) {
      problems.push(`${file}: personId "${personId}" does not match the file name`);
      continue;
    }
    accepted.push({ personId, record, provenanceFile: path.join(PATHS.provenance, file) });
  }
  return { accepted, problems };
}

function findOriginal({ personId, record }) {
  if (record.file) {
    const resolved = insideProject(record.file);
    if (resolved && fs.existsSync(resolved)) return resolved;
  }
  for (const ext of IMAGE_EXTENSIONS) {
    const candidate = path.join(PATHS.originals, personId + ext);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Subject lifting (Apple Vision through scripts/lift-subject.swift)
// ---------------------------------------------------------------------------

let liftTool;

/** Compiles lift-subject.swift once (cached in node_modules/.cache), or falls back to `swift`. */
function getLiftTool() {
  if (liftTool !== undefined) return liftTool;
  liftTool = null;
  if (process.platform !== 'darwin') return liftTool;
  const binary = path.join(PATHS.cache, 'lift-subject');
  const stamp = path.join(PATHS.cache, 'lift-subject.source-sha1');
  const sourceHash = sha1(fs.readFileSync(PATHS.liftSource, 'utf8'));
  const cached = fs.existsSync(binary) && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8').trim() === sourceHash;
  if (cached) return (liftTool = { command: binary, args: [] });
  fs.mkdirSync(PATHS.cache, { recursive: true });
  const build = spawnSync('swiftc', ['-O', '-o', binary, PATHS.liftSource], { encoding: 'utf8' });
  if (build.status === 0) {
    fs.writeFileSync(stamp, sourceHash + '\n');
    return (liftTool = { command: binary, args: [] });
  }
  const probe = spawnSync('swift', ['--version'], { encoding: 'utf8' });
  if (probe.status === 0) {
    console.warn('warning: could not compile lift-subject.swift, running it with `swift` instead (slower)');
    if (build.stderr) console.warn(build.stderr.trim().split('\n').slice(0, 5).join('\n'));
    return (liftTool = { command: 'swift', args: [PATHS.liftSource] });
  }
  return liftTool;
}

/**
 * Shrinks a freshly lifted cutout so the cache stays small. Face boxes in the metadata keep
 * the original's pixel coordinates; processPortrait scales them by the size ratio.
 */
async function compactCutout(cutout) {
  const { width, height } = await sharp(cutout).metadata();
  if (Math.max(width, height) <= CUTOUT_MAX_SIZE) return;
  const data = await sharp(cutout)
    .resize(CUTOUT_MAX_SIZE, CUTOUT_MAX_SIZE, { fit: 'inside', kernel: 'lanczos3' })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();
  writeFileAtomic(cutout, data);
}

/**
 * Returns the cutout for a person, lifting it when needed.
 * @returns {Promise<{ cutout: string|null, meta: object|null, status: string, note?: string }>}
 */
async function ensureCutout(personId, original, { relift }) {
  const cutout = path.join(PATHS.cutouts, `${personId}.png`);
  const metaFile = path.join(PATHS.cutouts, `${personId}.json`);
  const originalTime = fs.statSync(original).mtimeMs;
  const meta = readJson(metaFile, null);

  if (!relift && fs.existsSync(cutout) && fs.statSync(cutout).mtimeMs >= originalTime) {
    return { cutout, meta, status: 'cutout cached' };
  }
  if (!relift && meta && meta.subjectFound === false && fs.statSync(metaFile).mtimeMs >= originalTime) {
    return { cutout: null, meta, status: 'vignette', note: 'no subject found earlier (use --relift to retry)' };
  }

  const tool = getLiftTool();
  if (!tool) {
    return { cutout: null, meta: null, status: 'vignette', note: 'Apple Vision is unavailable (needs macOS 14 or later with Swift)' };
  }
  fs.mkdirSync(PATHS.cutouts, { recursive: true });
  const result = spawnSync(tool.command, [...tool.args, original, cutout, '--json', metaFile], { encoding: 'utf8' });
  const freshMeta = readJson(metaFile, null);
  if (result.status === 0 && fs.existsSync(cutout)) {
    await compactCutout(cutout);
    return { cutout, meta: freshMeta, status: 'subject lifted' };
  }
  // Exit status 2 means Vision found no subject, which is worth remembering. Anything else
  // (a crash, a missing toolchain) should be retried next time, so drop the metadata.
  if (result.status !== 2) fs.rmSync(metaFile, { force: true });
  const reason = (result.stderr || result.error?.message || `exit ${result.status}`).trim().replace(/^lift-subject: /, '');
  return { cutout: null, meta: freshMeta, status: 'vignette', note: reason };
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

/**
 * Sharp pipeline for a source, upright and in sRGB with an alpha channel. Photos are read with
 * failOn 'error' so harmless metadata warnings (archive TIFFs often carry malformed EXIF text
 * tags) do not stop the run, while truncated or corrupt files still fail.
 */
function openSource(file, { isCutout }) {
  const image = sharp(file, { limitInputPixels: 400_000_000, failOn: 'error' });
  if (isCutout) return image.toColourspace('srgb').ensureAlpha();
  return image.rotate().flatten({ background: '#ffffff' }).toColourspace('srgb').ensureAlpha(1);
}

/** Reads the matte at a manageable size for framing analysis (alpha is null without a cutout). */
async function readAnalysisMatte(file, width, height, isCutout) {
  const factor = Math.min(1, 1000 / Math.max(width, height));
  const aw = Math.max(1, Math.round(width * factor));
  const ah = Math.max(1, Math.round(height * factor));
  if (!isCutout) return { alpha: null, width: aw, height: ah, factor };
  const { data, info } = await sharp(file, { limitInputPixels: 400_000_000, failOn: 'error' })
    .ensureAlpha()
    .extractChannel(3)
    .toColourspace('b-w')
    .resize(aw, ah, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { alpha: new Uint8Array(data.buffer, data.byteOffset, info.width * info.height), width: info.width, height: info.height, factor };
}

/**
 * Crops and scales the source into the 800x960 frame.
 * @returns {{ rgba: Uint8Array, valid: {x0:number,y0:number,x1:number,y1:number}, upscale: number }}
 */
async function renderFrame(file, sourceWidth, sourceHeight, framing, isCutout) {
  const k = framing.scale;
  const left = framing.left;
  const top = framing.top;
  const ix0 = Math.max(0, Math.floor(left));
  const iy0 = Math.max(0, Math.floor(top));
  const ix1 = Math.min(sourceWidth, Math.ceil(left + OUTPUT_WIDTH / k));
  const iy1 = Math.min(sourceHeight, Math.ceil(top + OUTPUT_HEIGHT / k));
  if (ix1 - ix0 < 2 || iy1 - iy0 < 2) throw new Error('framing puts the photo outside the frame (check scripts/portrait-framing.json)');
  const outX0 = (ix0 - left) * k;
  const outY0 = (iy0 - top) * k;
  const dx = Math.round(outX0);
  const dy = Math.round(outY0);
  const dw = Math.max(1, Math.round(outX0 + (ix1 - ix0) * k) - dx);
  const dh = Math.max(1, Math.round(outY0 + (iy1 - iy0) * k) - dy);
  const { data, info } = await openSource(file, { isCutout })
    .extract({ left: ix0, top: iy0, width: ix1 - ix0, height: iy1 - iy0 })
    .resize(dw, dh, { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const rgba = new Uint8Array(OUTPUT_WIDTH * OUTPUT_HEIGHT * 4);
  for (let y = 0; y < info.height; y++) {
    const oy = dy + y;
    if (oy < 0 || oy >= OUTPUT_HEIGHT) continue;
    for (let x = 0; x < info.width; x++) {
      const ox = dx + x;
      if (ox < 0 || ox >= OUTPUT_WIDTH) continue;
      const s = (y * info.width + x) * info.channels;
      const d = (oy * OUTPUT_WIDTH + ox) * 4;
      rgba[d] = data[s];
      rgba[d + 1] = data[s + 1];
      rgba[d + 2] = data[s + 2];
      rgba[d + 3] = info.channels === 4 ? data[s + 3] : 255;
    }
  }
  return { rgba, valid: { x0: dx, y0: dy, x1: dx + info.width, y1: dy + info.height }, upscale: k };
}

/** Contrast-limited adaptive histogram equalization (sharp/libvips), blended with the input. */
async function localContrast(luma, width, height, { width: windowW, height: windowH, maxSlope, mix }) {
  const gray = Buffer.alloc(width * height);
  for (let i = 0; i < luma.length; i++) gray[i] = Math.round(luma[i] * 255);
  const { data, info } = await sharp(gray, { raw: { width, height, channels: 1 } })
    .clahe({ width: windowW, height: windowH, maxSlope })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const out = new Float32Array(luma.length);
  for (let i = 0; i < luma.length; i++) out[i] = luma[i] + (data[i * info.channels] / 255 - luma[i]) * mix;
  return out;
}

async function writeMask(alpha, file) {
  const rgba = Buffer.alloc(OUTPUT_WIDTH * OUTPUT_HEIGHT * 4, 255);
  for (let i = 0; i < alpha.length; i++) rgba[i * 4 + 3] = alpha[i];
  const data = await sharp(rgba, { raw: { width: OUTPUT_WIDTH, height: OUTPUT_HEIGHT, channels: 4 } })
    .webp({ ...SETTINGS.webp, exact: true })
    .toBuffer();
  writeFileAtomic(file, data);
}

function hexToRgb(hex) {
  const value = parseInt(hex.replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** Prints a mask in ink on a garment color. */
function printOnGarment(alpha, garmentHex, inkHex) {
  const garment = hexToRgb(garmentHex);
  const ink = hexToRgb(inkHex);
  const out = Buffer.alloc(alpha.length * 3);
  for (let i = 0; i < alpha.length; i++) {
    const a = alpha[i] / 255;
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(garment[c] + (ink[c] - garment[c]) * a);
  }
  return out;
}

async function writeProofSheet(dir, personId, masks) {
  fs.mkdirSync(dir, { recursive: true });
  const raw = { raw: { width: OUTPUT_WIDTH, height: OUTPUT_HEIGHT, channels: 3 } };
  const large = [];
  for (const [, garment, , ink, mask] of PROOF_PAIRS.slice(0, 2)) {
    large.push(await sharp(printOnGarment(masks[mask], garment, ink), raw).png().toBuffer());
  }
  const smallWidth = 300;
  const smallHeight = Math.round((smallWidth * OUTPUT_HEIGHT) / OUTPUT_WIDTH);
  const small = [];
  for (const [, garment, , ink, mask] of PROOF_PAIRS) {
    small.push(await sharp(printOnGarment(masks[mask], garment, ink), raw).resize(smallWidth, smallHeight).png().toBuffer());
  }
  const gap = 20;
  const width = OUTPUT_WIDTH * 2 + gap * 3;
  const height = OUTPUT_HEIGHT + smallHeight + gap * 3;
  const smallGap = (width - smallWidth * small.length) / (small.length + 1);
  const file = path.join(dir, `${personId}-proof.png`);
  await sharp({ create: { width, height, channels: 3, background: '#E7DAC5' } })
    .composite([
      { input: large[0], left: gap, top: gap },
      { input: large[1], left: gap * 2 + OUTPUT_WIDTH, top: gap },
      ...small.map((input, i) => ({
        input,
        left: Math.round(smallGap + i * (smallWidth + smallGap)),
        top: gap * 2 + OUTPUT_HEIGHT,
      })),
    ])
    .png()
    .toFile(file);
  return file;
}

// ---------------------------------------------------------------------------
// One portrait
// ---------------------------------------------------------------------------

async function processPortrait(entry, context) {
  const { personId } = entry;
  const override = context.framing[personId] ?? {};
  // Lift even when a vignette is requested: the face boxes still drive the framing.
  const lifted = await ensureCutout(personId, entry.original, context.options);
  const lift = override.vignette
    ? { ...lifted, cutout: null, status: 'vignette', note: 'vignette requested in scripts/portrait-framing.json' }
    : lifted;
  const isCutout = Boolean(lift.cutout);
  const source = isCutout ? lift.cutout : entry.original;
  const metadata = await sharp(source, { limitInputPixels: 400_000_000, failOn: 'error' }).metadata();
  let sourceWidth = metadata.width;
  let sourceHeight = metadata.height;
  if (!isCutout && (metadata.orientation ?? 1) >= 5) [sourceWidth, sourceHeight] = [sourceHeight, sourceWidth];

  // Face boxes are in the pixels of the image Vision saw; the cached cutout may be smaller.
  const metaScale = lift.meta?.width ? sourceWidth / lift.meta.width : 1;
  const faces = (lift.meta?.faces ?? [])
    .map((face) => ({ ...face, x: face.x * metaScale, y: face.y * metaScale, width: face.width * metaScale, height: face.height * metaScale }))
    .filter((face) => (face.confidence ?? 1) >= SETTINGS.minFaceConfidence && face.width >= 0.03 * sourceWidth)
    .sort((a, b) => b.width * b.height - a.width * a.height);

  const matte = await readAnalysisMatte(source, sourceWidth, sourceHeight, isCutout);
  const f = matte.factor;
  // `keep` and `erase` regions (fractions of the photo) take stray objects and neighbors out
  // of the subject before it is framed, so they cannot pull the framing either.
  const hasRegions = Boolean(override.keep?.length || override.erase?.length);
  if (matte.alpha && hasRegions) {
    const toMatte = (fx, fy) => [fx * matte.width, fy * matte.height];
    const mask = regionMask(matte.width, matte.height, { keep: polygonsIn(override.keep, toMatte), erase: polygonsIn(override.erase, toMatte) });
    for (let i = 0; i < matte.alpha.length; i++) matte.alpha[i] = Math.round(matte.alpha[i] * mask[i]);
  }
  const framingInMatte = computeFraming({
    alpha: matte.alpha,
    width: matte.width,
    height: matte.height,
    faces: faces.map((face) => ({ x: face.x * f, y: face.y * f, width: face.width * f, height: face.height * f })),
    override,
  });
  const framing = {
    ...framingInMatte,
    scale: framingInMatte.scale * f,
    left: framingInMatte.left / f,
    top: framingInMatte.top / f,
  };

  const frame = await renderFrame(source, sourceWidth, sourceHeight, framing, isCutout);
  /** Maps a point given as fractions of the photo to output pixels. */
  const toFrame = (fx, fy) => [(fx * sourceWidth - framing.left) * framing.scale, (fy * sourceHeight - framing.top) * framing.scale];
  let regions = null;
  if (hasRegions) {
    regions = regionMask(OUTPUT_WIDTH, OUTPUT_HEIGHT, {
      keep: polygonsIn(override.keep, toFrame),
      erase: polygonsIn(override.erase, toFrame),
      feather: SETTINGS.regionFeather,
    });
    // On a cutout the regions edit the matte before the edge cleanup, so the cut takes the
    // subject's own tone instead of a sliver of the removed object.
    if (isCutout) for (let i = 0; i < regions.length; i++) frame.rgba[i * 4 + 3] = Math.round(frame.rgba[i * 4 + 3] * regions[i]);
  }
  const split = splitLumaAndMatte(frame.rgba, OUTPUT_WIDTH, OUTPUT_HEIGHT, { useAlpha: isCutout });
  const printMatte = split.matte;
  let rawLuma = split.luma;
  if (regions && !isCutout) for (let i = 0; i < regions.length; i++) printMatte[i] *= regions[i];
  // `fill` regions paint over thin objects in front of the subject with the tone around them.
  if (override.fill?.length) {
    const fillRegion = rasterizePolygons(polygonsIn(override.fill, toFrame), OUTPUT_WIDTH, OUTPUT_HEIGHT, {
      feather: SETTINGS.regionFeather / 2,
    });
    rawLuma = fillRegions(rawLuma, printMatte, fillRegion, OUTPUT_WIDTH, OUTPUT_HEIGHT);
  }

  // Without a cutout the whole photo prints, so an oval (cameo) vignette that reaches zero
  // before every edge of the frame stands in for the silhouette.
  const vignette = isCutout
    ? null
    : { cx: OUTPUT_WIDTH * 0.5, cy: OUTPUT_HEIGHT * 0.52, rx: OUTPUT_WIDTH * 0.52, ry: OUTPUT_HEIGHT * 0.52, inner: 0.62, outer: 1 };
  const fade = buildFadeMask(OUTPUT_WIDTH, OUTPUT_HEIGHT, {
    valid: frame.valid,
    vignette,
    validFade: isCutout ? SETTINGS.edgeFade : { ...SETTINGS.edgeFade, top: 0.06 },
    ...(override.fadeBottom ? { bottomStart: override.fadeBottom[0], bottomEnd: override.fadeBottom[1] } : {}),
    // An `endAt` line ends the print above hands, props or lettering: the fade finishes there.
    ...(framing.cutY !== null ? cutFade(framing.cutY) : {}),
  });

  const weights = new Float32Array(fade.length);
  for (let i = 0; i < weights.length; i++) weights[i] = printMatte[i] * fade[i];
  const { luma: leveled } = stretchLevels(rawLuma, weights);
  const clahe = isNumber(override.contrast) ? { ...SETTINGS.clahe, mix: override.contrast } : SETTINGS.clahe;
  const contrasted = await localContrast(leveled, OUTPUT_WIDTH, OUTPUT_HEIGHT, clahe);
  const luma = unsharp(contrasted, OUTPUT_WIDTH, OUTPUT_HEIGHT, SETTINGS.sharpen);
  const coverage = coverageMaps(luma, printMatte, fade, toneFor(override, SETTINGS.tone));

  const screen =
    context.screenKind === 'grain'
      ? createGrainScreen({ width: OUTPUT_WIDTH, height: OUTPUT_HEIGHT, seed: seedFromString(personId), ...SETTINGS.grain })
      : context.dotScreen;
  const masks = {
    light: applyScreen(coverage.light, OUTPUT_WIDTH, OUTPUT_HEIGHT, screen),
    dark: applyScreen(coverage.dark, OUTPUT_WIDTH, OUTPUT_HEIGHT, screen),
  };
  const outputDir = context.options.out ?? PATHS.output;
  const files = {
    light: path.join(outputDir, `${personId}-light.webp`),
    dark: path.join(outputDir, `${personId}-dark.webp`),
  };
  await writeMask(masks.light, files.light);
  await writeMask(masks.dark, files.dark);
  if (context.options.out) {
    // Trial runs also record how the photo maps into the frame, so a spot in a mask can be
    // traced back to the photo: photo x = (mask x / scale + left) / width, likewise for y.
    const transform = {
      scale: framing.scale,
      left: framing.left,
      top: framing.top,
      width: sourceWidth,
      height: sourceHeight,
      fillZoom: framing.fillZoom,
      bustBottom: framing.bustBottom,
      cutY: framing.cutY,
    };
    writeFileAtomic(path.join(outputDir, `${personId}.framing.json`), JSON.stringify(transform, null, 2) + '\n');
  }

  const notes = [];
  if (lift.note) notes.push(lift.note);
  const reach = Math.min(FILL_BOTTOM_FRACTION, override.fadeBottom ? override.fadeBottom[1] : 1);
  if (framing.fillZoom > 1.01) notes.push(`zoomed ${framing.fillZoom.toFixed(2)}x so the bust reaches the bottom fade`);
  if (framing.method !== 'full-frame' && framing.bustBottom < (reach - 0.02) * OUTPUT_HEIGHT) {
    notes.push(`the bust ends at ${Math.round((framing.bustBottom / OUTPUT_HEIGHT) * 100)}% of the frame, short of the bottom fade (the zoom is capped at ${MAX_FILL_ZOOM}x)`);
  }
  if (framing.cutY !== null) notes.push(`the print ends at the endAt line, ${Math.round((framing.cutY / OUTPUT_HEIGHT) * 100)}% down the frame`);
  if (frame.upscale > 2.2) notes.push(`low resolution source, enlarged ${frame.upscale.toFixed(1)}x`);
  const edges = [];
  const pct = (px, size) => `${Math.round((px / size) * 100)}%`;
  if (frame.valid.x0 > 2) edges.push(`left at ${pct(frame.valid.x0, OUTPUT_WIDTH)}`);
  if (frame.valid.x1 < OUTPUT_WIDTH - 2) edges.push(`right at ${pct(frame.valid.x1, OUTPUT_WIDTH)}`);
  if (frame.valid.y1 < OUTPUT_HEIGHT * 0.95) edges.push(`bottom at ${pct(frame.valid.y1, OUTPUT_HEIGHT)}`);
  if (edges.length) notes.push(`the photo ends inside the frame (${edges.join(', ')}); the print fades out before it`);
  const proof = context.options.proof ? await writeProofSheet(context.options.proof, personId, masks) : null;
  return { lift: lift.status, framing: framing.method, files, notes, proof };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return 0;
  }
  const screenKind = options.screen ?? SETTINGS.screen;
  const framing = loadFraming(options.framing ?? PATHS.framing);
  const names = loadDisplayNames();
  const { accepted, problems } = loadProvenance();
  for (const problem of problems) console.warn(`warning: ${problem}`);
  for (const id of options.only) {
    if (!accepted.some((entry) => entry.personId === id)) console.warn(`warning: --only ${id}: no accepted provenance file research/portraits/${id}.json`);
  }

  const pipelineHash = sha1(
    fs.readFileSync(scriptPath, 'utf8'),
    fs.readFileSync(PATHS.library, 'utf8'),
    fs.readFileSync(PATHS.framingLibrary, 'utf8'),
    SETTINGS,
    screenKind,
  );
  const statePath = path.join(PATHS.cache, 'state.json');
  const state = readJson(statePath, {});
  const context = { options, framing, screenKind, dotScreen: createDotScreen(SETTINGS.dots) };
  /** Everything a person's masks depend on; a mask is rebuilt when this changes. */
  const recipeFor = (personId, original) =>
    sha1(
      pipelineHash,
      fileStamp(original),
      fileStamp(path.join(PATHS.cutouts, `${personId}.png`)),
      fileStamp(path.join(PATHS.cutouts, `${personId}.json`)),
      framing[personId] ?? null,
    );

  let failures = 0;
  let built = 0;
  let skipped = 0;
  for (const entry of accepted) {
    const { personId, record } = entry;
    if (options.only.size && !options.only.has(personId)) continue;
    const original = findOriginal(entry);
    if (!original) {
      console.error(`${personId}: original photo not found (provenance "file": ${record.file ?? 'none'})`);
      failures++;
      continue;
    }
    entry.original = original;
    const light = path.join(PATHS.output, `${personId}-light.webp`);
    const dark = path.join(PATHS.output, `${personId}-dark.webp`);
    const upToDate = state[personId]?.recipe === recipeFor(personId, original) && fs.existsSync(light) && fs.existsSync(dark);
    if (upToDate && !options.force && !options.relift && !options.proof && !options.out) {
      skipped++;
      continue;
    }
    try {
      const started = Date.now();
      const result = await processPortrait(entry, context);
      if (!options.out) state[personId] = { recipe: recipeFor(personId, original) };
      built++;
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      console.log(
        `${personId}: ${result.lift}, ${result.framing} framing, light ${kb(result.files.light)}, dark ${kb(result.files.dark)} (${seconds}s)`,
      );
      for (const note of result.notes) console.log(`  note: ${note}`);
      if (result.proof) console.log(`  proof: ${result.proof}`);
    } catch (error) {
      failures++;
      console.error(`${personId}: failed: ${error.message}`);
    }
  }
  if (options.out) {
    console.log(`portraits: ${built} built into ${options.out}, ${failures} failed (manifest unchanged)`);
    return failures ? 1 : 0;
  }
  writeFileAtomic(statePath, JSON.stringify(state, null, 2) + '\n');

  // The manifest always reflects every accepted portrait whose masks exist, so --only runs
  // keep the other entries.
  const manifest = [];
  const acceptedIds = new Set(accepted.map((entry) => entry.personId));
  for (const { personId, record } of accepted) {
    const light = path.join(PATHS.output, `${personId}-light.webp`);
    const dark = path.join(PATHS.output, `${personId}-dark.webp`);
    if (!fs.existsSync(light) || !fs.existsSync(dark)) continue;
    const sourceUrl = record.sourcePage ?? record.sourceUrl;
    if (!record.license || !/^https?:\/\//.test(sourceUrl ?? '')) {
      console.error(`${personId}: provenance needs "license" and an http(s) "sourcePage"; left out of the manifest`);
      failures++;
      continue;
    }
    let displayName = names.get(personId) ?? record.displayName;
    if (!displayName) {
      displayName = personId.replace(/-/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());
      console.warn(`warning: ${personId} is not in the catalog yet; alt text uses "${displayName}"`);
    }
    manifest.push({
      personId,
      light: `/portraits/${personId}-light.webp`,
      dark: `/portraits/${personId}-dark.webp`,
      alt: `Halftone portrait of ${noDashes(displayName)}`,
      credit: noDashes(record.credit || record.originalSource || record.author || 'Public domain'),
      sourceUrl,
      license: noDashes(record.license),
    });
  }
  manifest.sort((a, b) => a.personId.localeCompare(b.personId));
  writeFileAtomic(PATHS.manifest, JSON.stringify(manifest, null, 2) + '\n');

  if (fs.existsSync(PATHS.output)) {
    const stale = fs
      .readdirSync(PATHS.output)
      .filter((f) => /-(light|dark)\.webp$/.test(f) && !acceptedIds.has(f.replace(/-(light|dark)\.webp$/, '')));
    for (const file of stale) {
      if (options.prune) {
        fs.rmSync(path.join(PATHS.output, file));
        console.log(`pruned public/portraits/${file} (no accepted provenance)`);
      } else {
        console.warn(`warning: public/portraits/${file} has no accepted provenance (run with --prune to delete it)`);
      }
    }
  }

  console.log(
    `portraits: ${built} built, ${skipped} up to date, ${failures} failed; manifest lists ${manifest.length} (${path.relative(root, PATHS.manifest)})`,
  );
  return failures ? 1 : 0;
}

// Set the exit code and let Node exit on its own. Calling process.exit() right after heavy
// image work can deadlock in Node 24: it shuts the worker threads down before the heap, and a
// worker parked for a pending garbage collection then never returns.
main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(error.message);
    process.exitCode = 1;
  },
);
