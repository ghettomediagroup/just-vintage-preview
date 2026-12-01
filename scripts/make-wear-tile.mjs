#!/usr/bin/env node
/**
 * Generates the screen-print wear texture for the shirt preview:
 *   src/preview/wear-tile.png
 *
 * A seamless 256 x 256 tile, white RGB with the alpha channel as ink coverage.
 * The preview uses it as a CSS mask over the printed type and sleeve marks, so a
 * fine scatter of fabric shows through the ink like a worn screen print. Most of
 * the tile is solid; small specks and a few faint worn patches drop out.
 *
 * It replaces an SVG feTurbulence mask that WebKit rasterized coarsely, with a
 * visible seam. The output is deterministic (seeded), so rerunning it gives the
 * same file.
 *
 * Usage: node scripts/make-wear-tile.mjs
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'src/preview/wear-tile.png');
const N = 256;

/** Small seeded PRNG (mulberry32), so the tile never changes between runs. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const wrap = (i) => ((i % N) + N) % N;

/** Periodic separable Gaussian blur, so the tile stays seamless. */
function blur(src, sigma) {
  const radius = Math.ceil(sigma * 3);
  const kernel = [];
  let total = 0;
  for (let i = -radius; i <= radius; i += 1) {
    const w = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel.push(w);
    total += w;
  }
  const k = kernel.map((w) => w / total);
  const tmp = new Float64Array(N * N);
  const dst = new Float64Array(N * N);
  for (let y = 0; y < N; y += 1) {
    for (let x = 0; x < N; x += 1) {
      let s = 0;
      for (let i = -radius; i <= radius; i += 1) s += src[y * N + wrap(x + i)] * k[i + radius];
      tmp[y * N + x] = s;
    }
  }
  for (let y = 0; y < N; y += 1) {
    for (let x = 0; x < N; x += 1) {
      let s = 0;
      for (let i = -radius; i <= radius; i += 1) s += tmp[wrap(y + i) * N + x] * k[i + radius];
      dst[y * N + x] = s;
    }
  }
  return dst;
}

/** Zero mean, unit variance. */
function normalize(a) {
  let mean = 0;
  for (const v of a) mean += v;
  mean /= a.length;
  let variance = 0;
  for (const v of a) variance += (v - mean) ** 2;
  const sd = Math.sqrt(variance / a.length) || 1;
  return a.map((v) => (v - mean) / sd);
}

function noise(seed, sigma) {
  const random = rng(seed);
  const white = new Float64Array(N * N).map(() => random());
  return normalize(blur(white, sigma));
}

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Fine specks, a slightly larger grain, and soft patches where the print is a little more worn.
const fine = noise(11, 0.7);
const grain = noise(23, 1.6);
const patches = noise(37, 14);

const rgba = Buffer.alloc(N * N * 4);
let coverage = 0;
for (let i = 0; i < N * N; i += 1) {
  const v = fine[i] * 0.9 + grain[i] * 0.35 + patches[i] * 0.3;
  // Most of the tile stays solid ink; only the high end of the noise drops out, and
  // the worn patches print a touch thinner overall instead of opening holes.
  const speck = 0.85 * smoothstep(1.75, 2.9, v);
  const thin = 0.07 * smoothstep(0, 2.2, patches[i]);
  const alpha = (1 - speck) * (1 - thin);
  coverage += alpha;
  rgba[i * 4] = 255;
  rgba[i * 4 + 1] = 255;
  rgba[i * 4 + 2] = 255;
  rgba[i * 4 + 3] = Math.round(alpha * 255);
}

await sharp(rgba, { raw: { width: N, height: N, channels: 4 } })
  .png({ compressionLevel: 9, palette: false })
  .toFile(out);
console.log(`Wrote ${path.relative(root, out)} (mean ink coverage ${((coverage / (N * N)) * 100).toFixed(1)}%)`);
