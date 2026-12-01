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
  env: { ...process.env, VITE_BASE: `/${repo}/`, VITE_SITE_URL: `https://${owner}.github.io/${repo}` },
});

fs.copyFileSync(path.join(outDir, 'index.html'), path.join(outDir, '404.html'));
fs.writeFileSync(path.join(outDir, '.nojekyll'), '');
fs.rmSync(path.join(outDir, '_redirects'), { force: true });
fs.rmSync(path.join(outDir, 'portraits', '_lab'), { recursive: true, force: true });
console.log(`GitHub Pages build ready in dist-pages/ for https://${owner}.github.io/${repo}/`);
