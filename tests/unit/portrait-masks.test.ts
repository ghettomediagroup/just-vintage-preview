// @vitest-environment node
/**
 * The generated portrait masks and their manifest (scripts/process-portraits.mjs) follow the
 * contract in SPEC.md section 11: every mask is documented and accepted, 800x960 WebP, white
 * RGB with alpha as ink coverage, faded out at the edges and bottom, top of the head near 6%.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { getPerson } from '../../src/data/catalog';

interface ManifestEntry {
  personId: string;
  light: string;
  dark: string;
  alt: string;
  credit: string;
  sourceUrl: string;
  license: string;
}

const root = fileURLToPath(new URL('../..', import.meta.url));
const manifestPath = path.join(root, 'research/portraits/manifest.json');
const manifest: ManifestEntry[] = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : [];
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DASHES = /[\u2013\u2014]/;
const WIDTH = 800;
const HEIGHT = 960;

async function readMask(publicPath: string) {
  const file = path.join(root, 'public', publicPath);
  const metadata = await sharp(file).metadata();
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  const alpha = new Uint8Array(info.width * info.height);
  let rgbMin = 255;
  for (let i = 0; i < alpha.length; i++) {
    const p = i * info.channels;
    rgbMin = Math.min(rgbMin, data[p], data[p + 1], data[p + 2]);
    alpha[i] = data[p + 3];
  }
  return { metadata, info, alpha, rgbMin };
}

describe('portrait manifest', () => {
  it('lists complete, documented, accepted portraits', () => {
    expect(Array.isArray(manifest)).toBe(true);
    const ids = manifest.map((entry) => entry.personId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of manifest) {
      expect(Object.keys(entry).sort()).toEqual(['alt', 'credit', 'dark', 'license', 'light', 'personId', 'sourceUrl']);
      expect(entry.personId).toMatch(ID);
      expect(entry.light).toBe(`/portraits/${entry.personId}-light.webp`);
      expect(entry.dark).toBe(`/portraits/${entry.personId}-dark.webp`);
      expect(entry.sourceUrl).toMatch(/^https:\/\//);
      expect(entry.license.trim()).not.toBe('');
      expect(entry.credit.trim()).not.toBe('');
      for (const text of [entry.alt, entry.credit, entry.license]) expect(text).not.toMatch(DASHES);
      const person = getPerson(entry.personId);
      if (person) expect(entry.alt).toBe(`Halftone portrait of ${person.displayName}`);
      else expect(entry.alt).toMatch(/^Halftone portrait of \S/);

      const provenanceFile = path.join(root, 'research/portraits', `${entry.personId}.json`);
      expect(fs.existsSync(provenanceFile)).toBe(true);
      const provenance = JSON.parse(fs.readFileSync(provenanceFile, 'utf8'));
      expect(provenance.status).toBe('accepted');
      expect(entry.sourceUrl).toBe(provenance.sourcePage ?? provenance.sourceUrl);
    }
  });

  it('accounts for every mask in public/portraits', () => {
    const dir = path.join(root, 'public/portraits');
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /-(light|dark)\.webp$/.test(f)) : [];
    const listed = new Set(manifest.flatMap((entry) => [path.basename(entry.light), path.basename(entry.dark)]));
    expect(files.filter((file) => !listed.has(file))).toEqual([]);
  });
});

describe.each(manifest.map((entry) => [entry.personId, entry] as const))('portrait masks for %s', (_id, entry) => {
  it.each(['light', 'dark'] as const)('the %s mask follows the print contract', async (mode) => {
    const { metadata, info, alpha, rgbMin } = await readMask(entry[mode]);
    expect(metadata.format).toBe('webp');
    expect([info.width, info.height, info.channels]).toEqual([WIDTH, HEIGHT, 4]);
    expect(rgbMin).toBe(255);

    // No hard edges: the outer columns and the bottom rows carry no ink at all.
    for (let y = 0; y < HEIGHT; y++) {
      for (const x of [0, 1, WIDTH - 2, WIDTH - 1]) expect(alpha[y * WIDTH + x]).toBe(0);
    }
    for (let y = Math.ceil(HEIGHT * 0.985); y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) expect(alpha[y * WIDTH + x]).toBe(0);
    }
    let topRow = 0;
    for (let x = 0; x < WIDTH; x++) topRow += alpha[x];
    expect(topRow / (WIDTH * 255)).toBeLessThan(0.01);

    // There is a portrait in the middle, and it is halftone screened (mostly empty or solid
    // pixels, not continuous tone).
    let sum = 0;
    let count = 0;
    let extreme = 0;
    let inked = 0;
    for (let y = 150; y < 600; y++) {
      for (let x = 200; x < 600; x++) {
        const a = alpha[y * WIDTH + x];
        sum += a;
        count++;
        if (a > 0) {
          inked++;
          if (a === 255) extreme++;
        }
      }
    }
    expect(sum / (count * 255)).toBeGreaterThan(0.08);
    expect(extreme / inked).toBeGreaterThan(0.35);
  });

  it('places the top of the head about 6% from the top', async () => {
    const light = (await readMask(entry.light)).alpha;
    const dark = (await readMask(entry.dark)).alpha;
    let headTop = -1;
    for (let y = 0; y < HEIGHT && headTop < 0; y++) {
      let covered = 0;
      for (let x = 0; x < WIDTH; x++) if (Math.max(light[y * WIDTH + x], dark[y * WIDTH + x]) >= 64) covered++;
      if (covered >= WIDTH * 0.01) headTop = y;
    }
    expect(headTop / HEIGHT).toBeGreaterThan(0.025);
    expect(headTop / HEIGHT).toBeLessThan(0.11);
  });
});
