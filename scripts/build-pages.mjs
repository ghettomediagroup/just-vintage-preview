#!/usr/bin/env node
/**
 * Builds the GitHub Pages copy of the site into dist-pages/.
 *
 * GitHub Pages serves a project site from a subfolder (https://<owner>.github.io/<repo>/) and has
 * no rewrite rules, so this build:
 *   - sets the base path (VITE_BASE) so every asset and route lives under /<repo>/,
 *   - sets VITE_SITE_URL so link previews get an absolute og:image,
 *   - copies index.html to 404.html so deep links such as /<repo>/design?... still open the app,
 *   - adds .nojekyll and drops files that only matter on other hosts.
 *
 * Usage: node scripts/build-pages.mjs [--repo just-vintage-preview] [--owner ghettomediagroup]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const repo = arg('repo', 'just-vintage-preview');
const owner = arg('owner', 'ghettomediagroup');
const outDir = path.join(root, 'dist-pages');

execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir'], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    VITE_BASE: `/${repo}/`,
    VITE_SITE_URL: `https://${owner}.github.io/${repo}`,
    // The cart, checkout and order pages on this static copy talk to the store Worker.
    VITE_API_BASE: process.env.VITE_API_BASE || 'https://just-vintage.ghettomediagroup.workers.dev',
  },
});

const indexHtml = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
fs.writeFileSync(path.join(outDir, '404.html'), indexHtml);

// GitHub Pages serves /about from about.html with a 200 status (no redirect, query string kept).
// Writing one copy of the app shell per known route means shared links such as
// /design?person=... and /people/<id> return 200, so link previews work.
const people = JSON.parse(fs.readFileSync(path.join(root, 'src/data/catalog/people.json'), 'utf8'));
const routes = ['design', 'saved', 'about', 'collections/black-history', 'collections/divine-nine', 'cart', 'ordered', 'orders', 'size-guide', 'shipping-returns', 'privacy', 'terms', 'admin', ...people.map((p) => `people/${p.id}`)];
for (const route of routes) {
  const file = path.join(outDir, `${route}.html`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, indexHtml);
}
console.log(`Wrote ${routes.length} route pages`);
fs.writeFileSync(path.join(outDir, '.nojekyll'), '');
fs.rmSync(path.join(outDir, '_redirects'), { force: true });
fs.rmSync(path.join(outDir, 'portraits', '_lab'), { recursive: true, force: true });
console.log(`GitHub Pages build ready in dist-pages/ for https://${owner}.github.io/${repo}/`);
