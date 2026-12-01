#!/usr/bin/env node
/**
 * Portrait QA: contact sheets of the processed portrait masks printed on sample garments, and
 * an independent check of where each face landed in the finished masks
 * (docs/portrait-pipeline.md, "Checking the results").
 *
 * Every tile shows one person: the light mask in Vintage Cream on Washed Black, the dark mask in
 * Brick Red on Sand, and (with --mockups) the approved mockup crop for comparison, labeled
 * with the personId.
 *
 * With --measure, Apple Vision looks for the face in each finished mask (blurred so the halftone
 * dots read as continuous tone), and the script reports the face width as a share of the frame,
 * the horizontal offset of the face center, the top of the head and how far the ink reaches.
 * Values outside the expected range are flagged, so framing problems show up as numbers too.
 *
 * Usage:
 *   node scripts/portrait-contact-sheet.mjs --out <dir> [options]
 *
 * Options:
 *   --out <dir>        write the sheets (and measurements.json) to <dir> (required)
 *   --masks <dir>      folder with <personId>-light.webp and -dark.webp (default public/portraits)
 *   --only <id>        only these people (repeat it, or separate IDs with commas)
 *   --per-sheet <n>    people per sheet (default 9)
 *   --columns <n>      tiles per row (default 3, or 2 with --mockups)
 *   --panel <px>       width of each printed panel (default 240; 400 for close inspection)
 *   --mockups          add the approved mockup crop (public/mockups/<personId>.webp) to each tile
 *   --measure          measure each finished mask with Apple Vision and print a table
 *   --grid <id>        instead of sheets, draw the original photo and its cutout with a grid in
 *                      fractions of the photo, for reading off the corners of erase and keep
 *                      polygons in scripts/portrait-framing.json (repeat it or use commas)
 *   --region <box>     with --grid, zoom into x0,y0,x1,y1 (fractions of the photo)
 *   --help             show this help
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

import { FACE_WIDTH_FRACTION, HEAD_TOP_FRACTION, MAX_FILL_ZOOM, OUTPUT_HEIGHT, OUTPUT_WIDTH, gaussianBlur } from './lib/portrait-halftone.mjs';

const scriptPath = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(scriptPath), '..');
const LIFT_SOURCE = path.join(root, 'scripts/lift-subject.swift');
const LIFT_BINARY = path.join(root, 'node_modules/.cache/jvnf-portraits/lift-subject');

/** [label, garment hex, ink hex, mask] for the two printed panels of every tile. */
const PAIRS = [
  ['Vintage Cream on Washed Black', '#2A2A2C', '#EFE3CA', 'light'],
  ['Brick Red on Sand', '#D2BA9F', '#8A2A22', 'dark'],
];
let PANEL_W = 240;
let PANEL_H = Math.round((PANEL_W * OUTPUT_HEIGHT) / OUTPUT_WIDTH);
const GAP = 8;
const TILE_GAP = 28;
const LABEL_H = 40;
const MARGIN = 24;
const PAGE = '#E7DAC5';
const TEXT = '#252220';
const FLAG = '#9F3028';

/**
 * Expected ranges for --measure (fractions of the 800x960 frame). The face may print up to
 * MAX_FILL_ZOOM times the standard size when the photo needs zooming to fill the frame, and
 * the measurement reads a few percent above the framing box. Every bust should run into the
 * bottom fade (85% or lower).
 */
const EXPECT = {
  faceWidth: [FACE_WIDTH_FRACTION * 0.85, FACE_WIDTH_FRACTION * MAX_FILL_ZOOM * 1.15],
  faceCenterOffset: 0.06,
  headTop: [HEAD_TOP_FRACTION - 0.03, HEAD_TOP_FRACTION + 0.035],
  inkBottom: [0.85, 0.985],
};

function printHelp() {
  const lines = fs.readFileSync(scriptPath, 'utf8').split('\n');
  const start = lines.findIndex((line) => line.startsWith(' * Usage:'));
  const end = lines.findIndex((line, i) => i > start && line.startsWith(' */'));
  console.log(lines.slice(start, end).map((line) => line.replace(/^ \* ?/, '')).join('\n'));
}

function parseArgs(argv) {
  const options = {
    out: null,
    masks: path.join(root, 'public/portraits'),
    only: new Set(),
    perSheet: 9,
    columns: null,
    panel: 240,
    mockups: false,
    measure: false,
    grid: new Set(),
    region: [0, 0, 1, 1],
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined || next.startsWith('--')) throw new Error(`${arg} needs a value`);
      return next;
    };
    if (arg === '--out') options.out = path.resolve(value());
    else if (arg === '--masks') options.masks = path.resolve(value());
    else if (arg === '--only') value().split(',').filter(Boolean).forEach((id) => options.only.add(id.trim()));
    else if (arg === '--per-sheet') options.perSheet = Math.max(1, Number.parseInt(value(), 10) || 9);
    else if (arg === '--columns') options.columns = Math.max(1, Number.parseInt(value(), 10) || 3);
    else if (arg === '--panel') options.panel = Math.min(OUTPUT_WIDTH, Math.max(120, Number.parseInt(value(), 10) || 240));
    else if (arg === '--mockups') options.mockups = true;
    else if (arg === '--measure') options.measure = true;
    else if (arg === '--grid') value().split(',').filter(Boolean).forEach((id) => options.grid.add(id.trim()));
    else if (arg === '--region') {
      const box = value().split(',').map(Number);
      if (box.length !== 4 || box.some((n) => !Number.isFinite(n)) || box[0] >= box[2] || box[1] >= box[3] || box[0] < 0 || box[1] < 0 || box[2] > 1 || box[3] > 1) {
        throw new Error('--region must be x0,y0,x1,y1 as fractions of the photo, for example 0.2,0.3,0.8,0.9');
      }
      options.region = box;
    }
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (!options.help && !options.out) throw new Error('--out <dir> is required (see --help)');
  options.columns ??= options.mockups ? 2 : 3;
  return options;
}

const escapeXml = (text) => String(text).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);

function hexToRgb(hex) {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** Reads a mask's alpha channel at full size. */
async function readAlpha(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== OUTPUT_WIDTH || info.height !== OUTPUT_HEIGHT) {
    throw new Error(`${path.basename(file)} is ${info.width}x${info.height}, expected ${OUTPUT_WIDTH}x${OUTPUT_HEIGHT}`);
  }
  const alpha = new Uint8Array(info.width * info.height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * info.channels + 3];
  return alpha;
}

/** Prints a mask in one ink on a garment color, as the shirt preview does with a CSS mask. */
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

// ---------------------------------------------------------------------------
// Measurement
// ---------------------------------------------------------------------------

function liftTool() {
  if (fs.existsSync(LIFT_BINARY)) return { command: LIFT_BINARY, args: [] };
  if (process.platform !== 'darwin') return null;
  return { command: 'swift', args: [LIFT_SOURCE] };
}

/** First row (fraction of the height) where at least 1% of the width carries real ink. */
function headTopOf(light, dark) {
  for (let y = 0; y < OUTPUT_HEIGHT; y++) {
    let covered = 0;
    for (let x = 0; x < OUTPUT_WIDTH; x++) if (Math.max(light[y * OUTPUT_WIDTH + x], dark[y * OUTPUT_WIDTH + x]) >= 64) covered++;
    if (covered >= OUTPUT_WIDTH * 0.01) return y / OUTPUT_HEIGHT;
  }
  return Number.NaN;
}

/** Last row (fraction of the height) with at least 1% of the width inked in either mask. */
function inkBottomOf(light, dark) {
  for (let y = OUTPUT_HEIGHT - 1; y >= 0; y--) {
    let covered = 0;
    for (let x = 0; x < OUTPUT_WIDTH; x++) if (Math.max(light[y * OUTPUT_WIDTH + x], dark[y * OUTPUT_WIDTH + x]) >= 64) covered++;
    if (covered >= OUTPUT_WIDTH * 0.01) return (y + 1) / OUTPUT_HEIGHT;
  }
  return Number.NaN;
}

/**
 * Finds the face in a finished mask: the mask is printed white on black, blurred until the
 * dots merge into continuous tone, and handed to the lift tool, which reports face boxes.
 */
async function detectFace(alpha, tool, scratch, name) {
  const gray = new Float32Array(alpha.length);
  for (let i = 0; i < alpha.length; i++) gray[i] = alpha[i] / 255;
  const blurred = gaussianBlur(gray, OUTPUT_WIDTH, OUTPUT_HEIGHT, 2.6);
  const bytes = Buffer.alloc(alpha.length);
  for (let i = 0; i < alpha.length; i++) bytes[i] = Math.round(Math.min(1, blurred[i]) * 255);
  const image = path.join(scratch, `${name}.png`);
  const cutout = path.join(scratch, `${name}-cutout.png`);
  const meta = path.join(scratch, `${name}.json`);
  await sharp(bytes, { raw: { width: OUTPUT_WIDTH, height: OUTPUT_HEIGHT, channels: 1 } }).png().toFile(image);
  spawnSync(tool.command, [...tool.args, image, cutout, '--json', meta], { encoding: 'utf8' });
  if (!fs.existsSync(meta)) return null;
  const faces = JSON.parse(fs.readFileSync(meta, 'utf8')).faces ?? [];
  faces.sort((a, b) => b.width * b.height - a.width * a.height);
  return faces[0] ?? null;
}

/** Per-person corrections, so a print that ends early on purpose (fadeBottom) is not flagged. */
function readFraming() {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, 'scripts/portrait-framing.json'), 'utf8'));
  } catch {
    return {};
  }
}
const FRAMING = readFraming();

async function measure(personId, masks, tool, scratch) {
  const result = {
    personId,
    headTop: headTopOf(masks.light, masks.dark),
    inkBottom: inkBottomOf(masks.light, masks.dark),
    face: null,
    faceFrom: null,
  };
  if (tool) {
    // The light mask reads as a positive photo when printed white on black; the dark mask is
    // the fallback (inverted so it reads the same way).
    let face = await detectFace(masks.light, tool, scratch, `${personId}-light`);
    result.faceFrom = face ? 'light' : null;
    if (!face) {
      const inverted = new Uint8Array(masks.dark.length);
      for (let i = 0; i < inverted.length; i++) inverted[i] = masks.dark[i] ? 255 - masks.dark[i] : 0;
      face = await detectFace(inverted, tool, scratch, `${personId}-dark`);
      result.faceFrom = face ? 'dark' : null;
    }
    if (face) {
      result.face = {
        x: face.x / OUTPUT_WIDTH,
        y: face.y / OUTPUT_HEIGHT,
        width: face.width / OUTPUT_WIDTH,
        height: face.height / OUTPUT_HEIGHT,
        centerOffset: (face.x + face.width / 2 - OUTPUT_WIDTH / 2) / OUTPUT_WIDTH,
        yaw: face.yaw ?? null,
      };
    }
  }
  const flags = [];
  const outside = (value, [lo, hi]) => !(value >= lo && value <= hi);
  if (outside(result.headTop, EXPECT.headTop)) flags.push('head top');
  const fadeBottom = FRAMING[personId]?.fadeBottom;
  const inkRange = Array.isArray(fadeBottom) ? [fadeBottom[0], fadeBottom[1] + 0.02] : EXPECT.inkBottom;
  if (outside(result.inkBottom, inkRange)) flags.push('ink bottom');
  if (tool && !result.face) flags.push('no face found');
  if (result.face && outside(result.face.width, EXPECT.faceWidth)) flags.push('face size');
  if (result.face && Math.abs(result.face.centerOffset) > EXPECT.faceCenterOffset) flags.push('off center');
  result.flags = flags;
  return result;
}

const pct = (value, digits = 1) => (Number.isFinite(value) ? `${(value * 100).toFixed(digits)}%` : 'n/a');

function measurementLine(m) {
  if (!m) return '';
  const parts = [`top ${pct(m.headTop)}`];
  if (m.face) parts.push(`face ${pct(m.face.width, 0)} w`, `center ${m.face.centerOffset >= 0 ? '+' : ''}${pct(m.face.centerOffset, 0)}`);
  else parts.push('no face found');
  return parts.join(' · ');
}

// ---------------------------------------------------------------------------
// Sheets
// ---------------------------------------------------------------------------

async function panelFromMask(alpha, garment, ink) {
  return sharp(printOnGarment(alpha, garment, ink), { raw: { width: OUTPUT_WIDTH, height: OUTPUT_HEIGHT, channels: 3 } })
    .resize(PANEL_W, PANEL_H, { kernel: 'lanczos3' })
    .png()
    .toBuffer();
}

async function mockupPanel(personId) {
  const file = path.join(root, 'public/mockups', `${personId}.webp`);
  if (!fs.existsSync(file)) return null;
  const { data, info } = await sharp(file).resize({ height: PANEL_H, kernel: 'lanczos3' }).png().toBuffer({ resolveWithObject: true });
  return { input: data, width: info.width };
}

async function buildSheet(people, index, total, options, mockupWidth) {
  const tileW = PANEL_W * PAIRS.length + (options.mockups ? mockupWidth + GAP : 0) + GAP * (PAIRS.length - 1);
  const tileH = PANEL_H + LABEL_H;
  const columns = Math.min(options.columns, people.length);
  const rows = Math.ceil(people.length / columns);
  const header = 44;
  const width = MARGIN * 2 + columns * tileW + (columns - 1) * TILE_GAP;
  const height = MARGIN * 2 + header + rows * tileH + (rows - 1) * TILE_GAP;
  const layers = [];
  const svg = [];
  const legend = PAIRS.map(([label]) => label).join('   |   ');
  svg.push(
    `<text x="${MARGIN}" y="${MARGIN + 20}" font-family="Helvetica, Arial, sans-serif" font-size="20" font-weight="700" fill="${TEXT}">Portrait contact sheet ${index + 1} of ${total}</text>`,
    `<text x="${width - MARGIN}" y="${MARGIN + 20}" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="15" fill="${TEXT}">${escapeXml((options.mockups ? 'Approved mockup   |   ' : '') + legend)}</text>`,
  );
  for (let i = 0; i < people.length; i++) {
    const person = people[i];
    const col = i % columns;
    const row = Math.floor(i / columns);
    const x0 = MARGIN + col * (tileW + TILE_GAP);
    const y0 = MARGIN + header + row * (tileH + TILE_GAP);
    let x = x0;
    if (options.mockups) {
      if (person.mockup) layers.push({ input: person.mockup.input, left: x + Math.round((mockupWidth - person.mockup.width) / 2), top: y0 });
      else svg.push(`<text x="${x + mockupWidth / 2}" y="${y0 + PANEL_H / 2}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="14" fill="${TEXT}">no mockup crop</text>`);
      x += mockupWidth + GAP;
    }
    for (const panel of person.panels) {
      layers.push({ input: panel, left: x, top: y0 });
      x += PANEL_W + GAP;
    }
    const flagged = person.measurement?.flags?.length;
    svg.push(
      `<text x="${x0}" y="${y0 + PANEL_H + 17}" font-family="Helvetica, Arial, sans-serif" font-size="16" font-weight="700" fill="${TEXT}">${escapeXml(person.personId)}</text>`,
    );
    const line = measurementLine(person.measurement);
    if (line) {
      const flagText = flagged ? `   CHECK: ${person.measurement.flags.join(', ')}` : '';
      svg.push(
        `<text x="${x0}" y="${y0 + PANEL_H + 35}" font-family="Helvetica, Arial, sans-serif" font-size="13" fill="${flagged ? FLAG : TEXT}">${escapeXml(line + flagText)}</text>`,
      );
    }
  }
  const overlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${svg.join('')}</svg>`);
  const file = path.join(options.out, `contact-sheet-${String(index + 1).padStart(2, '0')}.png`);
  await sharp({ create: { width, height, channels: 3, background: PAGE } })
    .composite([...layers, { input: overlay, left: 0, top: 0 }])
    .png()
    .toFile(file);
  return file;
}

// ---------------------------------------------------------------------------
// Grid view for writing corrections
// ---------------------------------------------------------------------------

/**
 * Draws the original photo (left) and its cached cutout on mid gray (right), with a grid labeled
 * in fractions of the photo: the coordinates erase and keep polygons use.
 */
async function writeGrid(personId, options) {
  const record = JSON.parse(fs.readFileSync(path.join(root, 'research/portraits', `${personId}.json`), 'utf8'));
  const original = path.join(root, record.file);
  const { data, info } = await sharp(original, { limitInputPixels: false, failOn: 'none' })
    .rotate()
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const [x0, y0, x1, y1] = options.region;
  const crop = {
    left: Math.round(x0 * info.width),
    top: Math.round(y0 * info.height),
    width: Math.max(1, Math.round((x1 - x0) * info.width)),
    height: Math.max(1, Math.round((y1 - y0) * info.height)),
  };
  const height = 900;
  const width = Math.round((crop.width * height) / crop.height);
  const photo = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).extract(crop).resize(width, height).png().toBuffer();
  const cutoutFile = path.join(root, 'assets-src/portraits/cutout', `${personId}.png`);
  let cutout = null;
  if (fs.existsSync(cutoutFile)) {
    const full = await sharp(cutoutFile).resize(info.width, info.height, { fit: 'fill' }).png().toBuffer();
    cutout = await sharp(full).extract(crop).resize(width, height).flatten({ background: '#808080' }).png().toBuffer();
  }
  const step = x1 - x0 <= 0.4 ? 0.025 : 0.05;
  const label = (value) => value.toFixed(step < 0.05 ? 3 : 2).replace(/^0/, '');
  let lines = '';
  for (let k = Math.ceil(x0 / step - 1e-9); k * step <= x1 + 1e-9; k++) {
    const fx = k * step;
    const px = ((fx - x0) / (x1 - x0)) * width;
    const major = k % Math.round(0.1 / step) === 0;
    lines += `<line x1="${px}" y1="0" x2="${px}" y2="${height}" stroke="${major ? '#ff2d55' : '#00e5ff'}" stroke-width="${major ? 1.4 : 0.7}" opacity="0.85"/>`;
    lines += `<text x="${px + 2}" y="12" font-family="Helvetica, Arial, sans-serif" font-size="11" fill="#ffff00" stroke="#000" stroke-width="0.4">${label(fx)}</text>`;
  }
  for (let k = Math.ceil(y0 / step - 1e-9); k * step <= y1 + 1e-9; k++) {
    const fy = k * step;
    const py = ((fy - y0) / (y1 - y0)) * height;
    const major = k % Math.round(0.1 / step) === 0;
    lines += `<line x1="0" y1="${py}" x2="${width}" y2="${py}" stroke="${major ? '#ff2d55' : '#00e5ff'}" stroke-width="${major ? 1.4 : 0.7}" opacity="0.85"/>`;
    lines += `<text x="2" y="${py - 2}" font-family="Helvetica, Arial, sans-serif" font-size="11" fill="#ffff00" stroke="#000" stroke-width="0.4">${label(fy)}</text>`;
  }
  const grid = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${lines}</svg>`);
  const layers = [
    { input: photo, left: 0, top: 0 },
    { input: grid, left: 0, top: 0 },
  ];
  if (cutout) layers.push({ input: cutout, left: width + 8, top: 0 }, { input: grid, left: width + 8, top: 0 });
  const file = path.join(options.out, `${personId}-grid.png`);
  await sharp({ create: { width: cutout ? width * 2 + 8 : width, height, channels: 3, background: PAGE } })
    .composite(layers)
    .png()
    .toFile(file);
  return file;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return 0;
  }
  fs.mkdirSync(options.out, { recursive: true });
  if (options.grid.size) {
    for (const personId of options.grid) console.log(`grid: ${await writeGrid(personId, options)}`);
    return 0;
  }
  PANEL_W = options.panel;
  PANEL_H = Math.round((PANEL_W * OUTPUT_HEIGHT) / OUTPUT_WIDTH);
  const ids = [
    ...new Set(
      fs
        .readdirSync(options.masks)
        .map((file) => file.match(/^(.+)-light\.webp$/)?.[1])
        .filter((id) => id && fs.existsSync(path.join(options.masks, `${id}-dark.webp`))),
    ),
  ]
    .filter((id) => !options.only.size || options.only.has(id))
    .sort();
  if (!ids.length) throw new Error(`no mask pairs found in ${path.relative(root, options.masks) || options.masks}`);

  const tool = options.measure ? liftTool() : null;
  if (options.measure && !tool) console.warn('warning: Apple Vision is unavailable, so faces are not measured');
  const scratch = options.measure ? fs.mkdtempSync(path.join(os.tmpdir(), 'jvnf-portrait-qa-')) : null;

  const people = [];
  let mockupWidth = 0;
  for (const personId of ids) {
    const masks = {
      light: await readAlpha(path.join(options.masks, `${personId}-light.webp`)),
      dark: await readAlpha(path.join(options.masks, `${personId}-dark.webp`)),
    };
    const panels = [];
    for (const [, garment, ink, mask] of PAIRS) panels.push(await panelFromMask(masks[mask], garment, ink));
    const mockup = options.mockups ? await mockupPanel(personId) : null;
    if (mockup) mockupWidth = Math.max(mockupWidth, mockup.width);
    const measurement = options.measure ? await measure(personId, masks, tool, scratch) : null;
    people.push({ personId, panels, mockup, measurement });
  }
  if (options.mockups && !mockupWidth) mockupWidth = Math.round(PANEL_H * 1.13);
  if (scratch) fs.rmSync(scratch, { recursive: true, force: true });

  const total = Math.ceil(people.length / options.perSheet);
  for (let i = 0; i < total; i++) {
    const file = await buildSheet(people.slice(i * options.perSheet, (i + 1) * options.perSheet), i, total, options, mockupWidth);
    console.log(`sheet: ${file}`);
  }

  if (options.measure) {
    const rows = people.map(({ measurement: m }) => m);
    fs.writeFileSync(path.join(options.out, 'measurements.json'), JSON.stringify(rows, null, 2) + '\n');
    console.log('\nperson                           head top  ink bottom  face width  face center  check');
    for (const m of rows) {
      console.log(
        [
          m.personId.padEnd(32),
          pct(m.headTop).padStart(8),
          pct(m.inkBottom).padStart(11),
          (m.face ? pct(m.face.width) : 'n/a').padStart(11),
          (m.face ? `${m.face.centerOffset >= 0 ? '+' : ''}${pct(m.face.centerOffset)}` : 'n/a').padStart(12),
          '  ' + (m.flags.join(', ') || 'ok'),
        ].join(' '),
      );
    }
    const widths = rows.filter((m) => m.face).map((m) => m.face.width);
    if (widths.length) {
      const mean = widths.reduce((a, b) => a + b, 0) / widths.length;
      const sd = Math.sqrt(widths.reduce((a, b) => a + (b - mean) ** 2, 0) / widths.length);
      console.log(`\nface width: mean ${pct(mean)}, spread (sd) ${pct(sd)}, range ${pct(Math.min(...widths))} to ${pct(Math.max(...widths))}`);
    }
    const flagged = rows.filter((m) => m.flags.length).length;
    console.log(`${rows.length} measured, ${flagged} flagged`);
  }
  return 0;
}

// Exit on its own rather than through process.exit() (see the note in process-portraits.mjs).
main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(error.message);
    process.exitCode = 1;
  },
);
