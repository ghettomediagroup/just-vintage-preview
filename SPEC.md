# Just Vintage, Not Forgotten: build spec

This is the shared contract for everyone building this site. Read it fully before changing code.
The owner's brief is `design-kit/START_HERE_FOR_CLAUDE.md` and `design-kit/Website_Design_Notes.txt`.
When this spec and the brief disagree, the brief wins; say so in your report.

## 1. Product in one paragraph

A responsive storefront prototype for a vintage streetwear line built around Black history.
The main feature is a T-shirt customizer: the shopper picks a Black historical figure or a
Divine Nine founder, picks one of that person's documented quotes, picks a garment color and
size, previews Front, Sleeves and Inside Collar views, and saves the design locally. No payments.

## 2. Non-negotiable rules

1. **Never invent content.** Quotes, bios, dates, founder names and sources come only from the
   catalog JSON (`src/data/catalog/`). UI copy may describe the brand and the site, but must not
   state historical facts that are not in the catalog or the brief.
2. **Slogans are never attributed to a person.** A quote with `type: "organization-slogan"` is
   always shown with its `label` (for example "Sigma Gamma Rho slogan") wherever it appears:
   quote picker, shirt print, product page, design summary. On the shirt, the founder's name
   under a slogan is presented as the featured founder (for example "Honoring founder Mary Lou
   Allison Gardner Little"), not as the author.
3. **Divine Nine sleeves.** Wearer's RIGHT sleeve = founding year. Wearer's LEFT sleeve = exact
   Greek letters. Facing the shirt (every front view we draw), the wearer's right sleeve is on
   the SCREEN LEFT, so the year appears on screen left and the Greek letters on screen right.
   Black History designs have plain sleeves (no marks at all).
4. **Inside back collar** always prints two stacked lines, `JUST VINTAGE` then `NOT FORGOTTEN`,
   with the selected size below.
5. **Changing the person clears incompatible quote selections.** A stale quote must never reach
   the preview, the URL, a saved design or a summary. Use `sanitizeSelection` / `resolveDesign`.
6. **Contrast.** Print ink is chosen by `pickInk` (src/lib/ink.ts) and must reach 4.5:1 against
   the garment. Do not hard-code ink colors in components; read `design.ink`.
7. **No em dashes (—) anywhere we write**: UI copy, bios, alt text, docs, summaries. Use periods,
   commas, colons or a middle dot (·). Quotes keep their original punctuation.
8. **No personal or company identity** beyond the brand "Just Vintage, Not Forgotten". No owner
   or developer names, no emails, no phone numbers, no parent-company names.
9. **Accessibility.** Everything works by keyboard. Visible focus. Native form controls for
   choices (radio inputs, buttons, links). Meaningful labels and alt text. Respect
   `prefers-reduced-motion`. Spell out "Divine Nine" and "National Pan-Hellenic Council" in copy
   rather than using abbreviations.
10. **Keep data separate from UI.** Components never import `src/data/catalog/*.json` directly;
    they use `src/data/catalog.ts` helpers.

## 3. Stack and commands

- Vite 8, React 19, TypeScript 7 (`tsc -b`), React Router 8 (`react-router` package; API matches
  v7: `createBrowserRouter`, `RouterProvider`, `Link`, `NavLink`, `Outlet`, `useSearchParams`,
  `useParams`, `useNavigate`, `ScrollRestoration`). Import `RouterProvider` from `react-router/dom`
  if `react-router` does not export it in this version; check `node_modules/react-router/dist`.
- Fonts (self-hosted via @fontsource, already imported in `src/styles/global.css`):
  `--font-serif` Source Serif 4 Variable (optical sizes, italic, Greek subset) for display text,
  quotes and the collar print. `--font-sans` Libre Franklin Variable for navigation and details.
- Unit tests: Vitest + Testing Library (`npm test`), files in `tests/unit/`.
- End-to-end: Playwright (`npm run test:e2e`), files in `tests/e2e/`.
- `npm run dev` (port 5173), `npm run build`, `npm run preview` (port 4317), `npm run typecheck`.
- Plain CSS files imported by components. Design tokens in `src/styles/tokens.css`.

## 4. File layout and ownership

```
src/types/catalog.ts        shared types (owner: lead; do not change without saying so)
src/data/catalog.ts         typed catalog helpers (owner: lead)
src/data/catalog/*.json     catalog content (owner: lead/integration; app agents read only)
src/lib/contrast.ts         WCAG contrast (owner: lead)
src/lib/ink.ts              ink selection (owner: lead)
src/lib/resolveDesign.ts    selection -> ResolvedDesign (owner: lead)
src/lib/storage.ts          saved designs + draft + React hooks (owner: lead; CUSTOMIZER may extend)
src/lib/designUrl.ts        URL parse/serialize, buildDesignPath, buildShareUrl (owner: lead; CUSTOMIZER may extend)
src/preview/**              shirt renderer and preview panel (owner: PREVIEW agent)
src/features/customizer/**  DesignPage (/design), SavedPage (/saved), steps (owner: CUSTOMIZER agent)
src/lib/summary.ts, src/lib/search.ts, src/lib/useDesignState.ts (owner: CUSTOMIZER agent)
src/App.tsx, src/pages/**, src/components/** (layout, header, footer, shared UI)   (owner: SITE agent)
src/styles/global.css       base styles + shared UI primitives (.btn, .card, .container, .eyebrow,
                            .visually-hidden, .skip-link). SITE may append; nobody removes.
public/collections, public/mockups, public/collar, public/og-image.jpg, favicons (owner: ASSETS agent)
public/portraits/**         processed portrait masks (owner: PORTRAIT pipeline)
scripts/**                  asset and catalog scripts
research/**                 research outputs (owner: research agents)
tests/unit/**, tests/e2e/** tests (each agent adds tests for what it builds)
```

If you need a change in a file you do not own, make the smallest change possible and list it in
your final report.

## 5. Data model

See `src/types/catalog.ts` (authoritative). Key points:

- `Person`: `id`, `displayName`, `collection` (`black-history` | `divine-nine`), optional
  `organizationId`, optional `portrait` (two alpha masks, see section 9), `bio`, sources,
  optional `mockup` (approved collage slot + cropped image path), `defaultGarmentId`, optional
  `featuredQuoteId`, optional `noQuoteNote`.
- `Quote`: `id`, exact `text`, `type` (`personal` | `excerpt` | `organization-slogan`),
  `personId` (personal and excerpt only), `organizationId` and `label` (slogans only),
  `sourceUrl`, `sourceTitle`, optional `context`, `onApprovedDesign`.
- `Organization`: `id`, `name`, `legalName`, `foundingYear`, `greekLetters`, `palette`,
  `signatureGarmentId`, `inkPreference`, sources.
- `DesignSelection`: `personId`, `quoteId`, `garmentId`, `size`. This is exactly what gets saved
  and shared. `DraftSelection` is the partial, in-progress version.
- `ResolvedDesign`: produced by `resolveDesign(draft)`; contains person, compatible quote or
  undefined, organization, garment, ink (with contrast), `inkMode`, size, and `sleeves`
  (`{ wearerRight: year, wearerLeft: greekLetters }`, Divine Nine only).
- Quote options for a person: `getQuoteOptions(person)` returns `{ personal, slogans }`.
  Personal quotes and excerpts are listed first. Slogans (Divine Nine founders only) are listed
  in a separate, clearly labeled group: "Organization slogan (not a personal quote)".
  As the brief describes ("selectable quotes from the selected person only", with a labeled
  slogan offered when a person has no supported quote), a founder is offered the organization
  slogan only when no personal quote is documented for them, or when their approved design
  itself prints the slogan (their `featuredQuoteId`, for example A. Langston Taylor).
  `isQuoteCompatible` follows the same rule.
- A founder who is offered only the organization line sees their `noQuoteNote` (or a default
  explanation) above the slogan group.
- If a person has no personal quotes and no slogans, the quote step shows the person's
  `noQuoteNote` or a default short explanation, and the shopper cannot continue with that person.
- The catalog grows during the build (research is running in parallel). Never assume a fixed
  number of people or quotes. Today some people have no quotes and empty bios; handle that.

## 6. Visual direction

From the design notes: warm oatmeal page (`--color-oatmeal` #E7DAC5), near-black text (#252220),
brick red highlights (#9F3028). Bold vintage serif for display, simple sans for navigation and
details. Let garment colors and portraits carry the collection pages. Washed cotton colors,
grainy halftone portraits, bold serif type. Study the approved collages in
`design-kit/01_Black_History_Collection/` and `design-kit/02_Divine_Nine_Founders/` before
designing anything. `design-kit/03_Design_Exploration/` is an archive only.

The brand wordmark is the collar mark: `JUST VINTAGE` over `NOT FORGOTTEN` in bold serif caps.

Mobile first. Every page works from 320px wide with no horizontal scrolling. Collection cards are
a single column on phones.

## 7. Routes

| Path | Page |
|---|---|
| `/` | Home: brand, headline "Their words still speak.", Heritage Six collage, two collection cards (Black History, Divine Nine Founders), primary button **Design your shirt** linking to `/design` |
| `/collections/black-history` | Black History Collection: the eight approved collages as a gallery plus the people on them |
| `/collections/divine-nine` | Divine Nine Founders: lead with the Omega Psi Phi collage, then the other two; organizations with founding year, Greek letters and founders |
| `/people/:personId` | Product page, one person: name, quote(s) with type labels and source links, historical context (bio), approved mockup image, D9 sleeve and inside-collar detail views, button to customize |
| `/design` | The customizer |
| `/saved` | Saved designs |
| `/about` | About the brand, how quotes are sourced, image credits |
| `*` | Not found |

Navigation: Home, Black History Collection, Divine Nine Founders, About, plus a **Design your
shirt** call to action and a link to Saved designs (with count). Add a skip link.
`public/_redirects` already provides single-page-app fallback for static hosting.

## 8. Customizer behavior (`/design`)

Steps:

1. **Choose a person.** Searchable catalog (search by name; case and accent insensitive; also
   match organization names). Collection filter: All, Black History, Divine Nine Founders. When
   Divine Nine is active, an organization filter (all nine). Results are a single-select radio
   group. Each design features exactly one person. Show a live count ("Showing 12 of 138").
2. **Choose a quote.** Only the selected person's quotes. Each option shows the exact quote, the
   attribution, the type label (Personal quote, Excerpt, or the slogan label), and a source link
   (the link sits outside the radio label so it does not toggle selection). Changing the person
   clears an incompatible quote. If the person has exactly one selectable option, select it
   automatically. If none, show the empty-state explanation.
3. **Customize.** Garment color swatches (only garments available for the person's collection,
   the person's default garment marked "Approved color") and sizes. Show the chosen ink name
   and its contrast ratio in small print. Garment defaults to the person's `defaultGarmentId`;
   if the shopper picked a color themselves and then changes person, keep their color when it is
   available for the new collection, otherwise fall back to the new default. Size has no default;
   the shopper must choose one before saving.

Preview is always visible: phone layout stacks the preview above the step controls; desktop
(min-width 1024px) shows controls and preview side by side with the preview sticky.
Below 1024px the stacked preview is compact (the shirt with its view tabs beside it) and stays
pinned to the top while a design is in progress, when the screen is at least 32em tall; a
"Full preview" button opens the whole panel (description and style reference included), and
any new choice returns to the compact preview. Before a person is chosen, a small blank shirt
sits beside the page heading so the search comes first.

State lives in the URL so refresh and sharing work:
`/design?person=<id>&quote=<id>&color=<garmentId>&size=<size>&view=<front|sleeves|collar>&saved=<savedId>`.
Invalid parameters are dropped (via `sanitizeSelection`). With no parameters, restore the
in-progress draft from localStorage.

Save: requires person, compatible quote, garment and size. Saves to localStorage, puts
`saved=<id>` in the URL, announces "Design saved" in a polite live region. Saving again while a
saved design is open updates it. Refreshing the page restores the design.

Storage keys: `jvnf.v1.savedDesigns` (array of `SavedDesign`) and `jvnf.v1.draft`
(`DraftSelection`). Every read is validated; corrupt or unknown data is ignored safely. If
localStorage is unavailable, show a short message and keep the session working.

Summary: a copyable plain-text summary and a share link. Format (Divine Nine example):

```
Just Vintage, Not Forgotten: custom T-shirt design
Collection: Divine Nine Founders
Organization: Omega Psi Phi (ΩΨΦ, founded 1911)
Person: Edgar Amos Love
Quote: "I want Omega to be a shining light among all the fraternities among us."
Quote type: Personal quote
Source: <sourceUrl>
Garment color: Royal Purple
Size: XL
Ink: Old Gold
Wearer's right sleeve: 1911
Wearer's left sleeve: ΩΨΦ
Inside collar: JUST VINTAGE / NOT FORGOTTEN / XL
Design link: <absolute share URL>
```

Black History designs print `Sleeves: Plain (no sleeve print)` instead of the two sleeve lines
and omit the Organization line. For slogans: `Quote type: Sigma Gamma Rho slogan (organization
slogan, not a personal quote)` and `Featured founder:` instead of `Person:`. Provide **Copy
summary**, **Copy link**, and **Share** (Web Share API when available, otherwise copy link).
Clipboard failures fall back to a selectable text area.

Saved page: each saved design shows a front thumbnail (`ShirtPreview` variant `thumb`), person,
quote, color, size and date, with Open (goes to `/design?saved=<id>&...`), Copy summary and
Delete (with confirmation or undo). Designs whose person or quote no longer exists show a clear
message instead of crashing.

## 9. Preview (owner: PREVIEW agent)

`src/preview/ShirtPreview.tsx` and `src/preview/PreviewPanel.tsx` keep the prop contracts in the
current stub files. Layers, drawn in this order: garment (SVG flat-lay tee in `design.garment.hex`
with subtle washed-cotton texture and seams), front print (quote, attribution, optional slogan
label, optional portrait), sleeve marks (Divine Nine only), collar print (collar view).

Front print rules:
- Lower the print from the collar and center the whole design on the chest.
- Quote in bold serif, attribution in italic serif below it. Keep short quotes to one or two
  lines (size by length, `text-wrap: balance`). Long quotes shrink to fit and wrap; they must
  never clip, overflow the print area, or overlap the portrait, from 320px wide up.
- Portrait (when `person.portrait` exists) sits below the attribution and fades into the
  garment. Render it as a `div` with `background-color: design.ink.hex` and CSS
  `mask-image` (+ `-webkit-mask-image`) of `portrait.light` when `inkMode === 'light-on-dark'`,
  otherwise `portrait.dark`. Give it `role="img"` and `aria-label={portrait.alt}`.
- No portrait: clean type-only layout, vertically centered in the chest area, and the panel
  offers the approved mockup (`person.mockup.image`) or the relevant collage as a labeled
  "Style reference".
- Slogan: quote text, then the label in small caps (for example "SIGMA GAMMA RHO SLOGAN"), then
  "Honoring founder <name>" in the attribution style.
- No quote selected yet: show the attribution area with `placeholderText` in a muted style.

Views (`PreviewPanel` renders accessible tabs: Front, Sleeves, Inside Collar):
- **Front**: whole shirt from the front. Divine Nine sleeve marks also appear on the sleeves,
  angled with the sleeve, year on screen left, Greek letters on screen right.
- **Sleeves**: two sleeve close-ups side by side. Screen left: "Wearer's right sleeve" with the
  year. Screen right: "Wearer's left sleeve" with the Greek letters. Caption: "Shown facing the
  shirt." Black History: plain sleeves and the note "Black History designs have plain sleeves."
- **Inside Collar**: view into the back neck: rib collar band, then `JUST VINTAGE` /
  `NOT FORGOTTEN` / size in the design ink (size placeholder "Size" in a muted style until one is
  chosen).

The panel also shows the ink name and contrast ratio, and an accessible text description of the
whole design (role="img" aria-label on the shirt, plus visible captions).

Only the active view is rendered in the DOM.

## 10. Test IDs (e2e contract)

| data-testid | Element |
|---|---|
| `home-hero` | Home hero section |
| `collection-card-black-history`, `collection-card-divine-nine` | Home collection cards |
| `customizer` | Customizer root |
| `step-person`, `step-quote`, `step-customize` | Step sections |
| `person-search` | Search input |
| `collection-filter` | Collection filter group |
| `org-filter` | Organization filter control |
| `person-option-<personId>` | Wrapper of one person radio option |
| `person-count` | Live result count |
| `quote-option-<quoteId>` | Wrapper of one quote radio option |
| `quote-empty` | Empty-state message in the quote step |
| `garment-option-<garmentId>` | Wrapper of one garment radio option |
| `size-option-<sizeId>` | Wrapper of one size radio option |
| `preview` | Preview panel root |
| `preview-view-front`, `preview-view-sleeves`, `preview-view-collar` | View tabs |
| `preview-panel-front`, `preview-panel-sleeves`, `preview-panel-collar` | Active view panel |
| `shirt-front` | The front shirt drawing (role="img") |
| `print-area` | Front print area box |
| `print-quote` | Printed quote text |
| `print-attribution` | Printed attribution line |
| `print-label` | Printed slogan label (slogans only) |
| `print-portrait` | Printed portrait (only when a portrait exists) |
| `sleeve-wearer-right`, `sleeve-wearer-left` | Sleeve mark text (Divine Nine only; absent for Black History) |
| `collar-line-1`, `collar-line-2`, `collar-size` | Collar print lines |
| `ink-readout` | Ink name and contrast ratio |
| `style-reference` | Style reference block (no portrait) |
| `save-design` | Save button |
| `save-status` | Polite live region for save and copy messages |
| `copy-summary`, `copy-link`, `share-design` | Summary actions |
| `design-summary` | Plain-text summary block |
| `saved-list`, `saved-item-<id>`, `saved-open-<id>`, `saved-delete-<id>` | Saved designs page |

## 11. Assets contract

- Collages: `public/collections/<collageId>-480.webp`, `-800.webp`, `-full.webp`.
- Per-person approved mockup crops: `public/mockups/<personId>.webp` (about 600px wide).
- Collar detail crops: `public/collar/<collageId>.webp`.
- Portrait masks: `public/portraits/<personId>-light.webp` and `-dark.webp`, 800x960, white RGB
  with alpha as ink coverage, halftone screened, faded at the bottom and edges, head and
  shoulders centered with the top of the head about 6% from the top.
- `public/favicon.svg`, `public/favicon-32.png`, `public/apple-touch-icon.png`,
  `public/og-image.jpg` (1200x630).
- Originals stay untouched in `design-kit/`.
