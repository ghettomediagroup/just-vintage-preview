# Just Vintage, Not Forgotten

A responsive storefront prototype for a vintage streetwear line built around Black history,
powerful words, and the people who spoke them. The main feature is a T-shirt customizer:

1. Choose a Black historical figure or a Divine Nine founder.
2. Choose one of that person's documented quotes (or a clearly labeled organization slogan).
3. Choose a garment color and size, preview the Front, Sleeves and Inside Collar, and save the design.

Divine Nine designs print the founding year on the wearer's right sleeve and the Greek letters on
the wearer's left sleeve. Every shirt prints JUST VINTAGE / NOT FORGOTTEN and the size inside the
back collar. Payments and fulfillment are not connected yet; designs are saved in the browser.

## See it live

**https://ghettomediagroup.github.io/just-vintage-preview/**

This is a preview build hosted on GitHub Pages. Saved designs stay in each visitor's own browser.

To publish an update, rebuild the Pages copy and push it to the `gh-pages` branch:

```bash
npm run build:pages   # writes dist-pages/ with the /just-vintage-preview/ base path and a 404.html fallback
```

## Run it

Requires Node.js 22.22 or newer (built and tested with Node 24).

```bash
npm install
npm run dev          # http://localhost:5173
```

Production build and local preview of that build:

```bash
npm run build
npm run preview      # http://localhost:4317
```

The build output in `dist/` is a static site. It can be hosted on any static host
(Cloudflare Pages, Netlify, and similar). `public/_redirects` sends every route to `index.html`
so deep links such as `/design?...` and `/people/<id>` work.

## Test it

```bash
npm test             # unit and component tests (Vitest)
npx playwright install chromium webkit   # first time only
npm run test:e2e     # end-to-end tests on desktop Chrome, Android-size Chrome and iPhone-size Safari (WebKit)
npm run test:all     # typecheck, unit tests, build, end-to-end
```

## How the catalog works

All content is static data, kept separate from the UI, in `src/data/catalog/`:

| File | What it holds |
|---|---|
| `people.json` | Every person: ID, name, collection, organization (Divine Nine), bio, sources, optional portrait, approved mockup crop, default garment, featured quote |
| `quotes.json` | Every selectable line: exact text, type (`personal`, `excerpt` or `organization-slogan`), person or organization, source URL |
| `organizations.json` | The nine Divine Nine organizations: founding year, exact Greek letters, colors, sources |
| `garments.json`, `inks.json`, `sizes.json` | Garment colors, print inks and sizes |
| `collages.json`, `collections.json` | The approved collage images and the two collections |

IDs are stable. Saved designs and share links reference them, so never rename an ID.

`people.json`, `quotes.json` and `organizations.json` are generated. Edit the research files and
regenerate:

```bash
npm run catalog      # node scripts/build-catalog.mjs (merges research/ into src/data/catalog/)
```

- Research rules, sources policy and file formats: `research/README.md`.
- Owner report on every mockup quote (what was confirmed, corrected or could not be documented):
  `docs/quote-audit.md`.
- One-off corrections without editing research files: `research/overrides.json`
  (format at the bottom of `scripts/build-catalog.mjs`).

### Adding a portrait

The full-resolution portrait originals and cutouts (`assets-src/`, about 230 MB) are not in this
repository. Each one's source and license are recorded in `research/portraits/<personId>.json`, so
it can be downloaded again before reprocessing.

Portraits are optional. Without one, the preview is a clean type-only design and shows the
approved mockup as a style reference. To add one, see `docs/portrait-pipeline.md`. In short:
put a public domain original in `assets-src/portraits/original/`, add its provenance file in
`research/portraits/`, run `npm run portraits -- --only <personId>`, then `npm run catalog`.

### Regenerating images

`npm run images` rebuilds the gallery images, per-person mockup crops, collar crops and icons
from the untouched originals in `design-kit/`.

## Project map

```
design-kit/            the owner's handoff, untouched (brief, design notes, collages)
src/types/catalog.ts   data model
src/data/              catalog JSON and typed helpers
src/lib/               contrast and ink selection, design resolution, storage, URLs, summaries, search
src/preview/           layered shirt renderer (garment, quote, portrait, sleeves, collar)
src/features/customizer/  the customizer (/design) and saved designs (/saved)
src/pages/, src/components/  site pages and layout
scripts/               catalog, image and portrait build scripts
research/              fact-checked research behind the catalog
tests/unit/, tests/e2e/   automated tests
SPEC.md                build contract used during development
```

## What is next

- Read `docs/owner-notes.md`: artwork corrections found by the quote fact-check, licensing rules
  for Divine Nine merchandise, and rights questions to settle before selling.
- Connect a commerce platform for pricing, checkout and fulfillment once the owner chooses one.
- Replace concept mockups with product photography and production print files.
- When the site has a domain, set `VITE_SITE_URL` (no trailing slash, for example
  `https://example.com`) in `.env` or in the host's build settings. The build then writes absolute
  `og:url` and `og:image` addresses into `index.html`, so link previews show the image.
