#!/usr/bin/env node
/**
 * Full-page screenshots of the site pages at phone, small phone and desktop
 * sizes, plus a horizontal overflow and console error check for each page.
 *
 * Usage:
 *   node scripts/site-screenshots.mjs --out <dir> [--base http://localhost:5173]
 *        [--pages /,/about] [--browsers chromium,webkit] [--sizes 390x844,320x640,1440x900]
 *        [--viewport-only] [--mock-assets <dir>]
 *
 * --mock-assets serves stand-in images from <dir> (same layout as public/) for any
 * collage, mockup or collar image that the dev server does not have yet.
 *
 * Start the dev server first (npx vite --port 5173). Exits with code 1 when a
 * page scrolls sideways or logs a console error.
 */
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, webkit, devices } from '@playwright/test';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : fallback;
}
const flag = (name) => process.argv.includes(`--${name}`);

const base = arg('base', 'http://localhost:5173');
const out = arg('out', path.resolve('test-results/site-screenshots'));
const pages = arg(
  'pages',
  '/,/collections/black-history,/collections/divine-nine,/people/edgar-amos-love,/people/mary-lou-allison-gardner-little,/people/mamie-till-mobley,/people/james-baldwin,/about,/no-such-page,/people/no-such-person',
).split(',');
const browsers = arg('browsers', 'chromium,webkit').split(',');
const sizes = arg('sizes', '390x844,320x640,1440x900')
  .split(',')
  .map((s) => s.split('x').map(Number));
const fullPage = !flag('viewport-only');
const mockAssets = arg('mock-assets', '');

mkdirSync(out, { recursive: true });

const slug = (p) => (p === '/' ? 'home' : p.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '-'));
const problems = [];

for (const browserName of browsers) {
  const launcher = browserName === 'webkit' ? webkit : chromium;
  const browser = await launcher.launch();
  for (const [width, height] of sizes) {
    // WebKit runs as an iPhone at phone sizes so Safari layout quirks show up.
    const phone = width < 600;
    const contextOptions =
      browserName === 'webkit' && phone
        ? { ...devices['iPhone 13'], viewport: { width, height } }
        : { viewport: { width, height }, deviceScaleFactor: 1 };
    const context = await browser.newContext({ ...contextOptions, reducedMotion: 'reduce' });
    const page = await context.newPage();
    if (mockAssets) {
      await page.route(/\/(collections|mockups|collar|portraits)\/[^?]+\.webp/, async (route) => {
        const response = await route.fetch();
        const local = path.join(mockAssets, new URL(route.request().url()).pathname);
        // The dev server answers unknown paths with index.html, so check the type too.
        const isImage = response.ok() && (response.headers()['content-type'] ?? '').startsWith('image/');
        if (!isImage && existsSync(local)) {
          await route.fulfill({ path: local, contentType: 'image/webp' });
        } else {
          await route.fulfill({ response });
        }
      });
    }
    const errors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(String(err)));

    for (const p of pages) {
      errors.length = 0;
      await page.goto(base + p, { waitUntil: 'networkidle' });
      // Let lazy images below the fold load for the full-page capture.
      if (fullPage) {
        await page.evaluate(async () => {
          for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight * 0.8) {
            window.scrollTo(0, y);
            await new Promise((r) => setTimeout(r, 60));
          }
          window.scrollTo(0, 0);
        });
        await page.waitForLoadState('networkidle');
      }
      const overflow = await page.evaluate(() => {
        const doc = document.documentElement;
        const wide = [...document.querySelectorAll('body *')]
          .filter((el) => el.getBoundingClientRect().right > doc.clientWidth + 1)
          .slice(0, 5)
          .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`);
        return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth, wide };
      });
      if (await page.locator('vite-error-overlay').count()) errors.push('Vite error overlay is showing');
      const file = path.join(out, `${browserName}-${width}x${height}-${slug(p)}.png`);
      await page.screenshot({ path: file, fullPage });
      const realErrors = errors.filter((e) => !/Failed to load resource/.test(e));
      const status = [];
      if (overflow.scrollWidth > overflow.clientWidth) {
        status.push(`OVERFLOW ${overflow.scrollWidth}>${overflow.clientWidth} ${overflow.wide.join(' ')}`);
      }
      if (realErrors.length) status.push(`ERRORS ${realErrors.join(' | ')}`);
      if (status.length) problems.push(`${browserName} ${width}x${height} ${p}: ${status.join('; ')}`);
      console.log(`${status.length ? 'FAIL' : 'ok  '} ${path.basename(file)}${status.length ? '  ' + status.join('; ') : ''}`);
    }
    await context.close();
  }
  await browser.close();
}

if (problems.length) {
  console.log(`\n${problems.length} problem(s):\n${problems.join('\n')}`);
  process.exitCode = 1;
}
