#!/usr/bin/env node
/**
 * Walks the customizer flow and writes screenshots for visual review.
 *
 *   node scripts/customizer-screenshots.mjs [--base http://localhost:5175] [--out ./shots]
 *        [--only phone,small,desktop,phone-webkit] [--full]
 *
 * Flow: start, search, pick a person, quote step, color and size, save, summary,
 * reload (restore), sleeves view, saved page, a slogan founder, and a person with
 * no documented quote yet. Needs a running dev or preview server.
 */
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, webkit } from '@playwright/test';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const BASE = arg('base', 'http://localhost:5175');
const OUT = resolve(arg('out', './screenshots/customizer'));
const ONLY = arg('only', '');
const FULL = args.includes('--full');

const CONFIGS = [
  { name: 'phone', browser: chromium, width: 390, height: 844, mobile: true },
  { name: 'small', browser: chromium, width: 320, height: 640, mobile: true },
  { name: 'desktop', browser: chromium, width: 1440, height: 900, mobile: false },
  { name: 'phone-webkit', browser: webkit, width: 390, height: 844, mobile: true },
].filter((c) => !ONLY || ONLY.split(',').includes(c.name));

async function shot(page, dir, name) {
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(dir, `${name}.png`), fullPage: FULL });
}

async function clickNext(page) {
  await page.getByRole('button', { name: /^Next/ }).click();
}

async function run(config) {
  const dir = join(OUT, config.name);
  mkdirSync(dir, { recursive: true });
  const browser = await config.browser.launch();
  const context = await browser.newContext({
    viewport: { width: config.width, height: config.height },
    deviceScaleFactor: config.mobile ? 2 : 1,
    isMobile: config.mobile && config.browser === chromium,
    hasTouch: config.mobile,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto(`${BASE}/design`);
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(`${BASE}/design`);
  await page.getByTestId('customizer').waitFor();
  await shot(page, dir, '01-start');

  await page.getByTestId('person-search').fill('edgar');
  await shot(page, dir, '02-search');

  await page.getByTestId('person-option-edgar-amos-love').locator('label').click();
  await shot(page, dir, '03-person-picked');

  await clickNext(page);
  await page.getByTestId('step-quote').waitFor();
  await shot(page, dir, '04-quote');

  await clickNext(page);
  await page.getByTestId('step-customize').waitFor();
  await shot(page, dir, '05-customize');

  await page.getByTestId('size-option-XL').locator('label').click();
  await page.getByTestId('step-customize').scrollIntoViewIfNeeded();
  await shot(page, dir, '06-size');

  await page.getByTestId('save-design').click();
  await page.getByTestId('save-status').getByText('Design saved').waitFor();
  await shot(page, dir, '07-saved');

  await page.getByTestId('design-summary').locator('summary').click();
  await page.getByTestId('design-summary').scrollIntoViewIfNeeded();
  await shot(page, dir, '08-summary');

  await page.reload();
  await page.getByTestId('step-customize').waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, dir, '09-reloaded');

  await page.getByTestId('preview-view-sleeves').click();
  await page.getByTestId('preview').scrollIntoViewIfNeeded();
  await shot(page, dir, '10-sleeves');

  await page.goto(`${BASE}/saved`);
  await page.getByTestId('saved-list').waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, dir, '11-saved-page');

  // A single option is selected automatically, so this link opens on step 3; step back to see it.
  await page.goto(`${BASE}/design?person=mary-lou-allison-gardner-little`);
  await page.getByTestId('step-customize').waitFor();
  await page.getByRole('button', { name: /Back/ }).click();
  await page.getByTestId('step-quote').waitFor();
  await shot(page, dir, '12-slogan');

  await page.goto(`${BASE}/design?person=james-baldwin`);
  await page.getByTestId('step-quote').waitFor();
  await shot(page, dir, '13-no-quote');

  await page.goto(`${BASE}/design`);
  await page.getByRole('button', { name: /Start a new design/ }).click();
  await page.getByTestId('collection-filter').getByText('Divine Nine Founders').click();
  await page.getByTestId('org-filter').selectOption('omega-psi-phi');
  await shot(page, dir, '14-org-filter');

  await page.goto(`${BASE}/design?saved=not-on-this-device`);
  await page.getByTestId('customizer').waitFor();
  await shot(page, dir, '15-unknown-saved-link');

  await page.goto(`${BASE}/saved`);
  await page.getByTestId('saved-list').waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('[data-testid^="saved-delete-"]').first().click();
  await page.getByRole('button', { name: 'Undo delete' }).waitFor();
  await shot(page, dir, '16-saved-deleted-undo');

  await browser.close();
  return errors;
}

for (const config of CONFIGS) {
  const errors = await run(config);
  console.log(`${config.name}: done${errors.length ? `, ${errors.length} console errors:\n  ${errors.join('\n  ')}` : ''}`);
}
console.log(`Screenshots in ${OUT}`);
