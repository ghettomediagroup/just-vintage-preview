// @vitest-environment node
/**
 * Portrait provenance records (research/portraits/<personId>.json, schema in research/README.md).
 * Every record is well formed; accepted portraits point at a real photo on disk under a public
 * domain or CC0 license with a source page and a credit; rejected ones say why; living people are
 * never accepted; and no record uses the long dash (SPEC.md rule 7). A photo under 600x800 is
 * accepted only when its record explains why in lowResolutionReason (the only public domain
 * photo of someone on an approved design, proofed at print size), and never under 300x450.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

interface Provenance {
  personId?: unknown;
  status?: unknown;
  file?: unknown;
  sourcePage?: unknown;
  license?: unknown;
  credit?: unknown;
  rejectReason?: unknown;
  [key: string]: unknown;
}

const root = fileURLToPath(new URL('../..', import.meta.url));
/** JVNF_PROVENANCE_DIR checks a draft folder of records instead (file paths stay project relative). */
const dir = process.env.JVNF_PROVENANCE_DIR ?? path.join(root, 'research/portraits');
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EM_DASH = /\u2014/;
const LONG_DASHES = /[\u2013\u2014]/;
/** Fields that can reach the site (image credits, captions), so no en dash either. */
const VISIBLE_FIELDS = ['credit', 'license', 'author', 'date'];
/**
 * Living people named in the brief and the sourcing rules: their photos are never accepted.
 * lonnie-spruill-jr: reported in 2024 as the last living founder of any Divine Nine organization.
 */
const LIVING = ['angela-davis', 'tommie-smith', 'colin-kaepernick', 'mae-jemison', 'ruby-bridges', 'lonnie-spruill-jr'];
const FREE_LICENSE = /public domain|\bcc0\b|no known (copyright )?restrictions/i;
const NON_FREE_LICENSE = /\bcc[- ]?by\b|fair use|all rights reserved/i;
const IMAGE_FORMATS = new Set(['jpeg', 'png', 'tiff', 'webp']);
/** Usual minimum size of an accepted original, and the floor for a documented exception. */
const MIN_SIZE = { width: 600, height: 800 };
const LOW_RESOLUTION_FLOOR = { width: 300, height: 450 };

const records = fs.existsSync(dir)
  ? fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.json') && name !== 'manifest.json' && !name.startsWith('.'))
      .sort()
      .map((name) => ({ name, record: JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as Provenance }))
  : [];
const accepted = records.filter(({ record }) => record.status === 'accepted');
const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

describe('portrait provenance records', () => {
  it('are well formed and free of long dashes', () => {
    const problems: string[] = [];
    for (const { name, record } of records) {
      if (!record || typeof record !== 'object' || Array.isArray(record)) {
        problems.push(`${name}: not a JSON object`);
        continue;
      }
      if (typeof record.personId !== 'string' || !ID.test(record.personId)) problems.push(`${name}: personId is not kebab-case`);
      else if (`${record.personId}.json` !== name) problems.push(`${name}: personId does not match the file name`);
      if (record.status !== 'accepted' && record.status !== 'rejected') problems.push(`${name}: status must be accepted or rejected`);
      for (const [key, value] of Object.entries(record)) {
        if (value !== null && typeof value !== 'string') problems.push(`${name}: ${key} must be a string or null`);
        if (typeof value === 'string' && EM_DASH.test(value)) problems.push(`${name}: ${key} contains an em dash`);
        if (typeof value === 'string' && VISIBLE_FIELDS.includes(key) && LONG_DASHES.test(value)) {
          problems.push(`${name}: ${key} contains a long dash`);
        }
      }
      if (record.status === 'rejected' && !nonEmpty(record.rejectReason)) problems.push(`${name}: rejected without a rejectReason`);
    }
    expect(problems).toEqual([]);
  });

  it('never accept a living person', () => {
    const acceptedIds = accepted.map(({ record }) => record.personId);
    expect(acceptedIds.filter((id) => LIVING.includes(String(id)))).toEqual([]);
  });

  it('cite a free license, an https source page and a credit for every accepted portrait', () => {
    const problems: string[] = [];
    for (const { name, record } of accepted) {
      if (!nonEmpty(record.license) || !FREE_LICENSE.test(record.license) || NON_FREE_LICENSE.test(record.license)) {
        problems.push(`${name}: license must be public domain, CC0 or no known restrictions (got ${JSON.stringify(record.license)})`);
      }
      if (!nonEmpty(record.sourcePage) || !/^https:\/\/\S+$/.test(record.sourcePage)) problems.push(`${name}: sourcePage must be an https URL`);
      if (!nonEmpty(record.credit)) problems.push(`${name}: credit is missing`);
      if (record.rejectReason !== undefined && record.rejectReason !== null) problems.push(`${name}: accepted record has a rejectReason`);
    }
    expect(problems).toEqual([]);
  });

  it('point every accepted portrait at its own real photo in assets-src/portraits/original', async () => {
    const problems: string[] = [];
    const seen = new Map<string, string>();
    for (const { name, record } of accepted) {
      const file = record.file;
      const expectedPrefix = `assets-src/portraits/original/${String(record.personId)}.`;
      if (!nonEmpty(file) || !file.startsWith(expectedPrefix)) {
        problems.push(`${name}: file must be ${expectedPrefix}<ext> (got ${JSON.stringify(file)})`);
        continue;
      }
      if (seen.has(file)) problems.push(`${name}: file is shared with ${seen.get(file)}`);
      seen.set(file, name);
      const full = path.join(root, file);
      if (!fs.existsSync(full)) {
        problems.push(`${name}: ${file} does not exist`);
        continue;
      }
      try {
        const { format, width = 0, height = 0 } = await sharp(full).metadata();
        if (!format || !IMAGE_FORMATS.has(format)) problems.push(`${name}: ${file} is not a JPEG, PNG, TIFF or WebP image`);
        const small = width < MIN_SIZE.width || height < MIN_SIZE.height;
        if (small && !nonEmpty(record.lowResolutionReason)) {
          problems.push(`${name}: ${file} is too small (${width}x${height}); a smaller photo needs a lowResolutionReason`);
        }
        if (width < LOW_RESOLUTION_FLOOR.width || height < LOW_RESOLUTION_FLOOR.height) {
          problems.push(`${name}: ${file} is below the ${LOW_RESOLUTION_FLOOR.width}x${LOW_RESOLUTION_FLOOR.height} floor (${width}x${height})`);
        }
        if (!small && record.lowResolutionReason !== undefined) problems.push(`${name}: lowResolutionReason is set on a full size photo`);
      } catch (error) {
        problems.push(`${name}: ${file} is not a readable image (${(error as Error).message})`);
      }
    }
    expect(problems).toEqual([]);
  });
});
