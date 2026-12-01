#!/usr/bin/env node
/**
 * Runs the shirt preview lab (preview-lab.html) in Chromium and WebKit and reports
 * every card whose geometry audit fails: type leaving the print area, sideways
 * overflow, or type touching the portrait. Includes the full catalog sweep, so
 * run it after adding quotes.
 *
 * Needs a dev server: npx vite --port 5174 --bypass-lock
 * Usage: node scripts/preview-lab-audit.mjs [baseUrl] [--shots <dir>]
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium, webkit } from 'playwright';

const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const shotsDir = shotsAt >= 0 ? args[shotsAt + 1] : undefined;
const base = (args.find((a, i) => !a.startsWith('--') && i !== shotsAt + 1) ?? 'http://localhost:5174').replace(/\/$/, '');
const sections = ['colors', 'lengths', 'states', 'views', 'widths', 'thumbs', 'panel', 'real', 'catalog'];

if (shotsDir) await mkdir(shotsDir, { recursive: true });

let failures = 0;
for (const [name, type] of [
  ['chromium', chromium],
  ['webkit', webkit],
]) {
  const browser = await type.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  for (const section of sections) {
    await page.goto(`${base}/preview-lab.html?section=${section}`, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    const cards = await page.$$eval('[data-lab-shirt]', (els) =>
      els.map((e) => ({ ref: e.dataset.labShirt, audit: e.dataset.audit, problems: e.dataset.problems })),
    );
    const failed = cards.filter((c) => c.audit === 'fail');
    failures += failed.length;
    console.log(`${name.padEnd(8)} ${section.padEnd(8)} ${cards.length} cards, ${failed.length} failed`);
    for (const f of failed) console.log(`  ${f.ref}: ${f.problems}`);
    if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${name}-${section}.png`), fullPage: true });
  }
  if (errors.length) {
    failures += errors.length;
    console.log(`${name} console errors:\n  ${errors.join('\n  ')}`);
  }
  await browser.close();
}

console.log(failures === 0 ? 'All preview audits passed.' : `${failures} problem(s) found.`);
process.exit(failures === 0 ? 0 : 1);
