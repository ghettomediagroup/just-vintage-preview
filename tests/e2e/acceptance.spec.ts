/**
 * The owner's acceptance checks (design-kit/START_HERE_FOR_CLAUDE.md, "Acceptance checks"), one
 * test for each, named with the check's own words, followed by the brief's other requirements
 * that site.spec.ts and customizer.spec.ts do not already cover.
 *
 * Expected values come from the brief itself (its starter records and its Divine Nine sleeve
 * table are read from the file) or from the catalog JSON, never from the page under test.
 * Uses relative URLs, so it runs against whatever baseURL the Playwright config provides.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import sharp from 'sharp';

// ---------------------------------------------------------------------------
// The brief
// ---------------------------------------------------------------------------

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const BRIEF = read('../../design-kit/START_HERE_FOR_CLAUDE.md');
const DESIGN_NOTES = read('../../design-kit/Website_Design_Notes.txt');

/** A color the design notes name, for example "warm oatmeal (#E7DAC5)", as lowercase hex. */
function noteColor(name: string): string {
  const match = DESIGN_NOTES.match(new RegExp(`${name} \\((#[0-9A-Fa-f]{6})\\)`));
  if (!match) throw new Error(`The design notes name no color "${name}"`);
  return match[1]!.toLowerCase();
}

/** The brief's acceptance checks, word for word. Each test confirms its wording is still in the brief. */
const CHECK = {
  quotes: 'Choosing a different person updates the available quotes with no stale selection.',
  sleeves:
    "Choosing an Omega founder displays 1911 on the wearer's right and ΩΨΦ on the left in the sleeve preview. Choosing a Black History design clears the D9 sleeve details.",
  longQuote: 'A long quote wraps without clipping at mobile widths or covering the portrait.',
  collar: 'Changing the size updates the inside-collar preview. Refreshing restores a saved design.',
  keyboard: 'The site is usable by keyboard and the portraits and controls have meaningful accessible labels.',
} as const;

/** The text of one "### " section of the brief. */
function briefSection(heading: string): string {
  const start = BRIEF.indexOf(heading);
  if (start < 0) throw new Error(`The brief has no section "${heading}"`);
  const end = BRIEF.indexOf('\n### ', start + heading.length);
  return BRIEF.slice(start, end < 0 ? undefined : end);
}

/** "Divine Nine sleeve values": organization, founding year, exact Greek letters. */
const BRIEF_SLEEVES = [...briefSection('### Divine Nine sleeve values').matchAll(/^\| ([A-Za-z ]+?) \| (\d{4}) \| (\S+) \|$/gm)].map(
  ([, name, year, letters]) => ({ name: name!, year: year!, letters: letters! }),
);

/** "Starter records": person, collection, selectable line. */
const BRIEF_STARTERS = [
  ...briefSection('### Starter records').matchAll(/^\| ([^|]+?) \| ([^|]+?) \| ([^|]+?) \| https:\/\/\S+ \|$/gm),
].map(([, name, collection, line]) => ({ name: name!, collection: collection!, line: line! }));

// ---------------------------------------------------------------------------
// The catalog
// ---------------------------------------------------------------------------

interface PersonRow {
  id: string;
  displayName: string;
  collection: 'black-history' | 'divine-nine';
  organizationId?: string;
  featuredQuoteId?: string;
  defaultGarmentId: string;
  bio: string;
  portrait?: { alt: string; light: string; dark: string };
  mockup?: { collageId: string; image: string };
  mockupNote?: string;
}
interface QuoteRow {
  id: string;
  text: string;
  type: 'personal' | 'excerpt' | 'organization-slogan';
  personId?: string;
  organizationId?: string;
  label?: string;
  sourceUrl: string;
  sourceTitle: string;
}
interface OrganizationRow {
  id: string;
  name: string;
  foundingYear: number;
  greekLetters: string;
}
interface GarmentRow {
  id: string;
  name: string;
  hex: string;
  collections: string[];
}
interface InkRow {
  id: string;
  name: string;
  hex: string;
}
interface CollageRow {
  id: string;
  collection: string;
  title: string;
  personIds: string[];
  organizationIds?: string[];
  alt: string;
}
interface NamedRow {
  id: string;
  name: string;
}

const catalog = <T,>(file: string): T => JSON.parse(read(`../../src/data/catalog/${file}`)) as T;
const people = catalog<PersonRow[]>('people.json');
const quotes = catalog<QuoteRow[]>('quotes.json');
const organizations = catalog<OrganizationRow[]>('organizations.json');
const garments = catalog<GarmentRow[]>('garments.json');
const inks = catalog<InkRow[]>('inks.json');
const collages = catalog<CollageRow[]>('collages.json');
const collections = catalog<NamedRow[]>('collections.json');
const sizes = catalog<Array<{ id: string; label: string }>>('sizes.json');

function find<T extends { id: string }>(rows: T[], id: string | undefined, what: string): T {
  const row = rows.find((r) => r.id === id);
  if (!row) throw new Error(`No ${what} "${id}" in the catalog`);
  return row;
}
const person = (id: string) => find(people, id, 'person');
const quote = (id: string) => find(quotes, id, 'quote');
const organizationOf = (p: PersonRow) => find(organizations, p.organizationId, 'organization');
const collectionName = (p: PersonRow) => find(collections, p.collection, 'collection').name;
const garmentsFor = (p: PersonRow) => garments.filter((g) => g.collections.includes(p.collection));

/**
 * What the quote step offers a person (SPEC section 5): their personal quotes and excerpts, plus
 * their organization's slogan when no personal quote is documented or when their approved design
 * prints it. The approved design's line comes first.
 */
function quoteOptionsFor(p: PersonRow): QuoteRow[] {
  const personal = quotes.filter((q) => q.type !== 'organization-slogan' && q.personId === p.id);
  const ordered = [...personal.filter((q) => q.id === p.featuredQuoteId), ...personal.filter((q) => q.id !== p.featuredQuoteId)];
  const slogans = quotes.filter(
    (q) =>
      q.type === 'organization-slogan' &&
      q.organizationId === p.organizationId &&
      (personal.length === 0 || q.id === p.featuredQuoteId),
  );
  return [...ordered, ...slogans];
}

const typeLabel = (q: QuoteRow) =>
  q.type === 'personal' ? 'Personal quote' : q.type === 'excerpt' ? 'Excerpt' : (q.label ?? 'Organization slogan');

const EDGAR = 'edgar-amos-love';
const EDGAR_QUOTE = 'edgar-amos-love-shining-light';
const MAMIE = 'mamie-till-mobley';
const MAMIE_QUOTE = 'mamie-till-mobley-let-the-people-see';
const MARY_LOU = 'mary-lou-allison-gardner-little';
const SGR_SLOGAN = 'sigma-gamma-rho-slogan';
const TAYLOR = 'a-langston-taylor';
const PBS_MOTTO = 'phi-beta-sigma-motto';
const JUST = 'ernest-everett-just';
const DOUGLASS = 'frederick-douglass';

/** The longest documented quotes of people who have a standalone portrait. */
const LONGEST_WITH_PORTRAIT = quotes
  .filter((q) => q.personId && people.some((p) => p.id === q.personId && p.portrait))
  .sort((a, b) => b.text.length - a.text.length)
  .slice(0, 6);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type Box = { x: number; y: number; width: number; height: number };

const isWebKit = (page: Page) => page.context().browser()?.browserType().name() === 'webkit';
const next = (page: Page) => page.getByRole('button', { name: /^Next/ });
const param = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);
const centerX = (b: Box) => b.x + b.width / 2;
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function box(locator: Locator): Promise<Box> {
  const b = await locator.boundingBox();
  expect(b, 'the element is laid out').not.toBeNull();
  return b!;
}

/** Waits for fonts, color transitions and smooth scrolling, so measurements and scans see the final page. */
async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.waitForTimeout(400);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = window.scrollY;
        let still = 0;
        const tick = () => {
          still = Math.abs(window.scrollY - last) < 1 ? still + 1 : 0;
          last = window.scrollY;
          if (still >= 6) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
}

/**
 * Presses Tab (or Shift+Tab) until the target has focus. Safari only tabs to text fields by
 * default; Option+Tab reaches every control, as a keyboard user would set it up.
 */
async function tabTo(page: Page, target: Locator, { back = false, max = 60 } = {}) {
  await expect(target).toBeAttached();
  const key = `${back ? 'Shift+' : ''}${isWebKit(page) ? 'Alt+' : ''}Tab`;
  for (let i = 0; i < max; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

/** Step 1: narrows the list with the search field, then chooses the person. */
async function pickPerson(page: Page, query: string, personId: string) {
  await expect(page.getByTestId('step-person')).toBeVisible();
  await page.getByTestId('person-search').fill(query);
  const radio = page.getByTestId(`person-option-${personId}`).getByRole('radio');
  await radio.check();
  await expect(radio).toBeChecked();
}

async function openStep(page: Page, step: 1 | 2 | 3) {
  const label = { 1: 'Person', 2: 'Quote', 3: 'Customize' }[step];
  await page.getByRole('button', { name: new RegExp(`Step ${step}: ${label}`) }).click();
}

async function chooseQuote(page: Page, quoteId: string) {
  const radio = page.getByTestId(`quote-option-${quoteId}`).getByRole('radio');
  await radio.check();
  await expect(radio).toBeChecked();
}

/** Size tiles and color swatches draw their label over the native radio, so they are clicked like a shopper would. */
async function chooseSize(page: Page, size: string) {
  await page.getByTestId(`size-option-${size}`).click();
  await expect(page.getByTestId(`size-option-${size}`).getByRole('radio')).toBeChecked();
}

async function chooseColor(page: Page, garmentId: string) {
  await page.getByTestId(`garment-option-${garmentId}`).click();
  await expect(page.getByTestId(`garment-option-${garmentId}`).getByRole('radio')).toBeChecked();
}

/** The collection filter is a segmented control: its visible label covers the native radio. */
async function chooseCollection(page: Page, name: 'All' | 'Black History' | 'Divine Nine Founders') {
  const filter = page.getByTestId('collection-filter');
  await filter.getByText(name, { exact: true }).click();
  await expect(filter.getByRole('radio', { name, exact: true })).toBeChecked();
}

const offeredQuoteIds = (page: Page) =>
  page
    .locator('[data-testid^="quote-option-"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')!.slice('quote-option-'.length)));

const checkedQuoteIds = (page: Page) =>
  page
    .locator('[data-testid^="quote-option-"]:has(input:checked)')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')!.slice('quote-option-'.length)));

/** Step 2 lists exactly this person's options, with only `checked` chosen. */
async function expectQuoteStep(page: Page, personId: string, checked: string | null) {
  await expect(page.getByTestId('step-quote')).toBeVisible();
  const expected = quoteOptionsFor(person(personId)).map((q) => q.id);
  await expect.poll(() => offeredQuoteIds(page), { message: `${personId}'s options` }).toEqual(expected);
  await expect.poll(() => checkedQuoteIds(page), { message: 'checked option' }).toEqual(checked ? [checked] : []);
}

/** The plain-text summary as shown on the page (the details element is opened first). */
async function readSummary(page: Page): Promise<string> {
  const details = page.getByTestId('design-summary');
  if (!(await details.evaluate((el) => (el as HTMLDetailsElement).open))) await details.locator('summary').click();
  return (await details.locator('pre').textContent()) ?? '';
}

/** Records what the page copies or shares, in every browser, without the system clipboard or share sheet. */
async function recordClipboardAndShare(page: Page) {
  await page.addInitScript(() => {
    const record = window as unknown as { __copied: string[]; __shared: unknown[] };
    record.__copied = [];
    record.__shared = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          record.__copied.push(text);
        },
      },
    });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: unknown) => {
        record.__shared.push(data);
      },
    });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
  });
}

const lastCopied = (page: Page) =>
  page.evaluate(() => (window as unknown as { __copied: string[] }).__copied.at(-1) ?? '');

/** WCAG 2.x relative luminance and contrast ratio, as in src/lib/contrast.ts. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
function rgbToHex(rgb: string): string {
  const channels = (rgb.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
  return `#${channels.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

/** Mean absolute difference per color channel (0 to 255) between two same-size screenshots. */
async function meanDifference(a: Buffer, b: Buffer): Promise<number> {
  const [ra, rb] = await Promise.all(
    [a, b].map((buffer) => sharp(buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true })),
  );
  if (ra!.info.width !== rb!.info.width || ra!.info.height !== rb!.info.height) return Number.POSITIVE_INFINITY;
  let sum = 0;
  for (let i = 0; i < ra!.data.length; i += 1) sum += Math.abs(ra!.data[i]! - rb!.data[i]!);
  return sum / ra!.data.length;
}

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/**
 * Axe violations on the whole page, as readable lines (empty when there are none).
 *
 * Each state is scanned from the top of the page. On phones the customizer pins the preview to
 * the top of the screen, and whatever the shopper has scrolled past sits underneath it, like under
 * any sticky header. Axe's target-size rule measures only the part of a control showing at that
 * moment, so a full-size control that happens to be scrolled under the pinned preview would count
 * as too small. (Keyboard focus never lands there: the page sets scroll-padding-top.)
 */
async function axeViolations(page: Page, label: string): Promise<string[]> {
  await page.evaluate(() => window.scrollTo(0, 0));
  await settle(page);
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  return results.violations.map(
    (v) => `${label} · ${v.id} (${v.impact}): ${v.nodes.slice(0, 4).map((n) => n.target.join(' ')).join(', ')}`,
  );
}

/** Roles that must always carry a name, as they appear in an ARIA snapshot without one. */
const UNNAMED = /^\s*- (button|link|radio|checkbox|textbox|searchbox|combobox|tab|tabpanel|img|switch|slider)(?: \[[^\]]*\])*:?\s*$/gm;

async function unnamedControls(locator: Locator): Promise<string[]> {
  const snapshot = await locator.ariaSnapshot();
  return [...snapshot.matchAll(UNNAMED)].map((m) => m[0].trim());
}

/**
 * Geometry of the front print, measured in the browser: rendered lines of the quote, overflow,
 * whether its letters leave the print area, the shirt or an ancestor that clips or masks them, and
 * whether the quote or attribution box touches the portrait box.
 */
function measurePrint() {
  const quoteEl = document.querySelector<HTMLElement>('[data-testid="print-quote"]')!;
  const shirtEl = document.querySelector('[data-testid="shirt-front"]')!;
  const area = document.querySelector('[data-testid="print-area"]')!.getBoundingClientRect();
  const shirt = shirtEl.getBoundingClientRect();
  const portraitEl = document.querySelector('[data-testid="print-portrait"]');
  const portrait = portraitEl?.getBoundingClientRect();
  const quoteBox = quoteEl.getBoundingClientRect();
  const attribution = document.querySelector('[data-testid="print-attribution"]')!.getBoundingClientRect();
  const block = quoteEl.parentElement!.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(quoteEl);
  const glyphs = Array.from(range.getClientRects()).filter((r) => r.width > 0.5 && r.height > 0.5);
  // Where the letters are: across, the glyph boxes; down, the line boxes. A glyph box also holds
  // the font's full ascent and descent, which reach a little past the line box when the leading is
  // tight, while the letters themselves stay inside their line box.
  const left = Math.min(...glyphs.map((g) => g.left));
  const right = Math.max(...glyphs.map((g) => g.right));
  const text = new DOMRect(left, quoteBox.top, right - left, quoteBox.height);
  const inside = (r: DOMRect, c: DOMRect, tolerance = 0.75) =>
    r.left >= c.left - tolerance && r.right <= c.right + tolerance && r.top >= c.top - tolerance && r.bottom <= c.bottom + tolerance;
  const touches = (r: DOMRect, c: DOMRect) =>
    r.left < c.right - 0.5 && c.left < r.right - 0.5 && r.top < c.bottom - 0.5 && c.top < r.bottom - 0.5;
  const clippedBy: string[] = [];
  for (let el = quoteEl.parentElement; el && el !== shirtEl.parentElement; el = el.parentElement) {
    const style = getComputedStyle(el);
    const masks = [style.getPropertyValue('mask-image'), style.getPropertyValue('-webkit-mask-image')].some(
      (v) => v && v !== 'none',
    );
    const clips = style.overflowX !== 'visible' || style.overflowY !== 'visible' || style.clipPath !== 'none' || masks;
    if (clips && !inside(text, el.getBoundingClientRect())) clippedBy.push(el.getAttribute('class') ?? el.tagName);
  }
  return {
    lines: new Set(glyphs.map((g) => Math.round(g.top))).size,
    overflowX: quoteEl.scrollWidth - quoteEl.clientWidth,
    overflowY: quoteEl.scrollHeight - quoteEl.clientHeight,
    glyphsOutsideArea: !inside(text, area),
    glyphsOutsideShirt: !inside(text, shirt),
    areaOutsideShirt: !inside(area, shirt),
    clippedBy,
    quoteTouchesPortrait: portrait ? touches(quoteBox, portrait) : false,
    attributionTouchesPortrait: portrait ? touches(attribution, portrait) : false,
    typeIntoPortrait: portrait ? block.bottom > portrait.top + 0.75 : false,
    portraitShown: portrait ? portrait.width > 10 && portrait.height > 10 : false,
  };
}

/** Problems with a long quote's print, as readable lines (empty when it wraps cleanly). */
async function longQuoteProblems(page: Page, label: string): Promise<string[]> {
  const m = await page.evaluate(measurePrint);
  const problems: string[] = [];
  if (m.lines < 2) problems.push(`${label}: does not wrap (${m.lines} line)`);
  if (m.overflowX > 1 || m.overflowY > 1) problems.push(`${label}: overflows its box by ${m.overflowX}x${m.overflowY}px`);
  if (m.glyphsOutsideArea) problems.push(`${label}: text leaves the print area`);
  if (m.glyphsOutsideShirt) problems.push(`${label}: text leaves the shirt`);
  if (m.areaOutsideShirt) problems.push(`${label}: print area leaves the shirt`);
  if (m.clippedBy.length > 0) problems.push(`${label}: text clipped by ${m.clippedBy.join(', ')}`);
  if (!m.portraitShown) problems.push(`${label}: portrait not shown`);
  if (m.quoteTouchesPortrait) problems.push(`${label}: quote covers the portrait`);
  if (m.attributionTouchesPortrait) problems.push(`${label}: attribution covers the portrait`);
  if (m.typeIntoPortrait) problems.push(`${label}: type runs into the portrait box`);
  return problems;
}

// ---------------------------------------------------------------------------
// Acceptance checks, one test each
// ---------------------------------------------------------------------------

test.describe('acceptance checks from the brief', () => {
  test(`“${CHECK.quotes}”`, async ({ page }) => {
    expect(BRIEF).toContain(CHECK.quotes);
    const edgarQuote = quote(EDGAR_QUOTE);

    await page.goto('/design');
    await pickPerson(page, 'Edgar Amos', EDGAR);
    await next(page).click();
    await expectQuoteStep(page, EDGAR, null);
    await chooseQuote(page, EDGAR_QUOTE);
    await expect(page.getByTestId('print-quote')).toHaveText(edgarQuote.text);
    await expect.poll(() => param(page, 'quote')).toBe(EDGAR_QUOTE);

    // Mamie Till-Mobley has three documented quotes, so nothing is chosen for the shopper.
    await openStep(page, 1);
    await pickPerson(page, 'Mamie', MAMIE);
    await expect.poll(() => param(page, 'person')).toBe(MAMIE);
    await expect.poll(() => param(page, 'quote')).toBeNull();
    await expect(page.getByTestId('print-quote')).toHaveCount(0);
    await expect(page.getByTestId('print-placeholder')).toHaveText('Choose a quote');
    await expect(page.getByTestId('print-attribution')).toHaveText('Mamie Till-Mobley');
    await expect(page.getByTestId('shirt-front')).not.toHaveAttribute('aria-label', new RegExp(escapeRegExp(edgarQuote.text)));
    await next(page).click();
    await expectQuoteStep(page, MAMIE, null);
    await expect(page.getByTestId(`quote-option-${EDGAR_QUOTE}`)).toHaveCount(0);

    await chooseQuote(page, MAMIE_QUOTE);
    await expect(page.getByTestId('print-quote')).toHaveText(quote(MAMIE_QUOTE).text);
    await expect.poll(() => param(page, 'quote')).toBe(MAMIE_QUOTE);

    // Mary Lou Allison Gardner Little has one option, her organization's slogan, chosen for her.
    await openStep(page, 1);
    await pickPerson(page, 'Mary Lou', MARY_LOU);
    await expect.poll(() => param(page, 'quote')).toBe(SGR_SLOGAN);
    await expect(page.getByTestId('print-quote')).toHaveText(quote(SGR_SLOGAN).text);
    await expect(page.getByTestId('print-area')).not.toContainText(quote(MAMIE_QUOTE).text);
    await next(page).click();
    await expectQuoteStep(page, MARY_LOU, SGR_SLOGAN);

    // Back to Edgar Amos Love: his earlier quote does not come back by itself.
    await openStep(page, 1);
    await pickPerson(page, 'Edgar Amos', EDGAR);
    await expect.poll(() => param(page, 'quote')).toBeNull();
    await expect(page.getByTestId('print-placeholder')).toHaveText('Choose a quote');
    await next(page).click();
    await expectQuoteStep(page, EDGAR, null);

    // A link that pairs a person with someone else's quote drops the quote.
    await page.goto(`/design?person=${MAMIE}&quote=${EDGAR_QUOTE}`);
    await expect(page.getByTestId('print-attribution')).toHaveText('Mamie Till-Mobley');
    await expect.poll(() => param(page, 'quote')).toBeNull();
    await expect(page.getByTestId('print-area')).not.toContainText(edgarQuote.text);
    await expectQuoteStep(page, MAMIE, null);
  });

  test(`“${CHECK.sleeves}”`, async ({ page }) => {
    expect(BRIEF).toContain(CHECK.sleeves);
    const omega = BRIEF_SLEEVES.find((row) => row.name === 'Omega Psi Phi')!;
    expect(omega).toMatchObject({ year: '1911', letters: 'ΩΨΦ' });

    // An Omega founder, found with the Divine Nine organization filter.
    await page.goto('/design');
    await chooseCollection(page, 'Divine Nine Founders');
    await page.getByTestId('org-filter').selectOption('omega-psi-phi');
    await page.getByTestId(`person-option-${JUST}`).getByRole('radio').check();
    await page.getByTestId('preview-view-sleeves').click();

    const sleeves = page.getByTestId('preview-panel-sleeves');
    const right = sleeves.getByTestId('sleeve-wearer-right');
    const left = sleeves.getByTestId('sleeve-wearer-left');
    await expect(right).toHaveText(omega.year);
    await expect(left).toHaveText(omega.letters);
    // Each mark sits in the close-up labeled with the wearer's side it belongs to.
    const rightFigure = sleeves.locator('figure', { has: page.getByTestId('sleeve-wearer-right') });
    const leftFigure = sleeves.locator('figure', { has: page.getByTestId('sleeve-wearer-left') });
    await expect(rightFigure.locator('figcaption')).toContainText("Wearer's right sleeve");
    await expect(rightFigure.locator('figcaption')).toContainText('Founding year');
    await expect(leftFigure.locator('figcaption')).toContainText("Wearer's left sleeve");
    await expect(leftFigure.locator('figcaption')).toContainText('Greek letters');
    await expect(rightFigure.locator('[role="img"]')).toHaveAccessibleName(`Wearer's right sleeve, printed with ${omega.year}`);
    await expect(leftFigure.locator('[role="img"]')).toHaveAccessibleName(`Wearer's left sleeve, printed with ${omega.letters}`);
    await expect(sleeves).toContainText('Shown facing the shirt.');
    // Facing the shirt, the wearer's right sleeve (the year) is on screen left.
    const [rightBox, leftBox] = [await box(right), await box(left)];
    expect(centerX(rightBox)).toBeLessThan(centerX(leftBox));
    const [rightFig, leftFig] = [await box(rightFigure), await box(leftFigure)];
    expect(rightFig.x + rightFig.width).toBeLessThanOrEqual(leftFig.x + 1);

    // The front view prints the same marks on the sleeves of the whole shirt.
    await page.getByTestId('preview-view-front').click();
    const shirt = page.getByTestId('shirt-front');
    const frontRight = shirt.getByTestId('sleeve-wearer-right');
    const frontLeft = shirt.getByTestId('sleeve-wearer-left');
    await expect(frontRight).toHaveText(omega.year);
    await expect(frontLeft).toHaveText(omega.letters);
    const shirtBox = await box(shirt);
    const [yearBox, lettersBox] = [await box(frontRight), await box(frontLeft)];
    // On the sleeves, outside the body (the body spans about 17% to 83% of the drawing's width).
    expect(centerX(yearBox)).toBeLessThan(shirtBox.x + shirtBox.width * 0.2);
    expect(centerX(lettersBox)).toBeGreaterThan(shirtBox.x + shirtBox.width * 0.8);
    await expect(shirt).toHaveAttribute(
      'aria-label',
      new RegExp(`${omega.year} on the wearer's right sleeve and ${omega.letters} on the wearer's left sleeve`),
    );

    // A Black History design (still on step 1): no sleeve marks anywhere, in either view.
    await chooseCollection(page, 'Black History');
    await pickPerson(page, 'Frederick Douglass', DOUGLASS);
    await expect(page.getByTestId('shirt-front')).toHaveAttribute('aria-label', /Frederick Douglass/);
    await expect(page.locator('[data-testid^="sleeve-wearer-"], .jvp-mark')).toHaveCount(0);
    await expect(page.getByTestId('shirt-front')).not.toHaveAttribute('aria-label', /sleeve/);
    await page.getByTestId('preview-view-sleeves').click();
    await expect(page.getByTestId('preview-panel-sleeves')).toContainText('Black History designs have plain sleeves.');
    await expect(page.locator('[data-testid^="sleeve-wearer-"], .jvp-mark')).toHaveCount(0);
    const plain = page.getByTestId('preview-panel-sleeves').locator('[role="img"]');
    await expect(plain).toHaveCount(2);
    await expect(plain.first()).toHaveAccessibleName("Wearer's right sleeve, plain");
    await expect(plain.last()).toHaveAccessibleName("Wearer's left sleeve, plain");
    await expect(page.getByTestId('preview')).not.toContainText(omega.letters);
  });

  test(`“${CHECK.longQuote}”`, async ({ page }) => {
    expect(BRIEF).toContain(CHECK.longQuote);
    test.setTimeout(180_000);
    expect(LONGEST_WITH_PORTRAIT.length).toBeGreaterThanOrEqual(5);
    const problems: string[] = [];
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 760 });
      for (const q of LONGEST_WITH_PORTRAIT) {
        await page.goto(`/design?person=${q.personId}&quote=${q.id}`);
        await expect(page.getByTestId('print-quote')).toHaveText(q.text);
        await expect(page.getByTestId('print-portrait')).toHaveAttribute('data-extent', 'ready');
        await settle(page);
        // The pinned compact preview first, then the full preview.
        problems.push(...(await longQuoteProblems(page, `${q.id} at ${width}px, compact preview`)));
        await page.getByRole('button', { name: 'Full preview' }).click();
        await expect(page.getByRole('button', { name: 'Smaller preview' })).toBeVisible();
        await settle(page);
        problems.push(...(await longQuoteProblems(page, `${q.id} at ${width}px, full preview`)));
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${q.id} at ${width}px`).toBeLessThanOrEqual(0);
      }
    }
    expect(problems).toEqual([]);
  });

  test(`“${CHECK.collar}”`, async ({ page }) => {
    expect(BRIEF).toContain(CHECK.collar);
    const nikki = person('nikki-giovanni');
    const nikkiQuote = quote(nikki.featuredQuoteId!);
    const color = garmentsFor(nikki).find((g) => g.id !== nikki.defaultGarmentId)!;

    await page.goto('/design');
    await pickPerson(page, 'Nikki Giovanni', nikki.id);
    await next(page).click();
    await chooseQuote(page, nikkiQuote.id);
    await next(page).click();
    await expect(page.getByTestId('step-customize')).toBeVisible();

    await page.getByTestId('preview-view-collar').click();
    const collar = page.getByTestId('preview-panel-collar');
    const line1 = collar.getByTestId('collar-line-1');
    const line2 = collar.getByTestId('collar-line-2');
    const sizeLine = collar.getByTestId('collar-size');
    await expect(line1).toHaveText('JUST VINTAGE');
    await expect(line2).toHaveText('NOT FORGOTTEN');
    await expect(sizeLine).toHaveText('Size');
    await expect(sizeLine).toHaveAttribute('data-placeholder', 'true');
    for (const size of ['M', '3XL', 'S']) {
      await chooseSize(page, size);
      await expect(sizeLine).toHaveText(size);
      await expect(sizeLine).not.toHaveAttribute('data-placeholder', 'true');
      await expect(line1).toHaveText('JUST VINTAGE');
      await expect(line2).toHaveText('NOT FORGOTTEN');
      await expect(collar.locator('[role="img"]')).toHaveAccessibleName(
        `Inside back collar printed with JUST VINTAGE, NOT FORGOTTEN and size ${size}.`,
      );
      await expect.poll(() => param(page, 'size')).toBe(size);
    }
    // Stacked: JUST VINTAGE, then NOT FORGOTTEN, then the size, on one center line.
    const [b1, b2, b3] = [await box(line1), await box(line2), await box(sizeLine)];
    expect(b1.y + b1.height).toBeLessThanOrEqual(b2.y + 1);
    expect(b2.y + b2.height).toBeLessThanOrEqual(b3.y + 1);
    const collarWidth = (await box(collar.locator('[role="img"]'))).width;
    expect(Math.abs(centerX(b1) - centerX(b2))).toBeLessThan(collarWidth * 0.02);
    expect(Math.abs(centerX(b2) - centerX(b3))).toBeLessThan(collarWidth * 0.02);

    await chooseColor(page, color.id);
    await page.getByTestId('save-design').click();
    await expect(page.getByTestId('save-status')).toHaveText('Design saved');
    await expect.poll(() => param(page, 'saved')).toMatch(/^[A-Za-z0-9-]+$/);
    const savedId = param(page, 'saved')!;
    const saved = { personId: nikki.id, quoteId: nikkiQuote.id, garmentId: color.id, size: 'S' };

    const expectRestored = async (design: typeof saved) => {
      await expect(page.getByTestId('step-customize')).toBeVisible();
      await expect(page.getByTestId(`garment-option-${design.garmentId}`).getByRole('radio')).toBeChecked();
      await expect(page.getByTestId(`size-option-${design.size}`).getByRole('radio')).toBeChecked();
      await expect
        .poll(() => ['person', 'quote', 'color', 'size', 'saved'].map((key) => param(page, key)))
        .toEqual([design.personId, design.quoteId, design.garmentId, design.size, savedId]);
      await expect(page.getByTestId('save-design')).toHaveText('Update design');
      await page.getByTestId('preview-view-front').click();
      await expect(page.getByTestId('print-quote')).toHaveText(quote(design.quoteId).text);
      await expect(page.getByTestId('print-attribution')).toHaveText(person(design.personId).displayName);
      await expect(page.getByTestId('shirt-front')).toHaveAttribute('data-garment', design.garmentId);
      await page.getByTestId('preview-view-collar').click();
      await expect(page.getByTestId('collar-size')).toHaveText(design.size);
    };

    // Refreshing restores it.
    await page.reload();
    await expectRestored(saved);

    // So does coming back to the bare customizer address later.
    await page.goto('/');
    await page.goto('/design');
    await expectRestored(saved);

    // An update survives a refresh too, and stays one saved design.
    await chooseSize(page, 'XL');
    await expect(page.getByTestId('collar-size')).toHaveText('XL');
    await page.getByTestId('save-design').click();
    await expect(page.getByTestId('save-status')).toHaveText('Design updated');
    const updated = { ...saved, size: 'XL' };
    await page.reload();
    await expectRestored(updated);

    // The saved designs page, refreshed, reopens it with every choice.
    await page.goto('/saved');
    await page.reload();
    await expect(page.locator('[data-testid^="saved-item-"]')).toHaveCount(1);
    const item = page.getByTestId(`saved-item-${savedId}`);
    await expect(item).toContainText(nikki.displayName);
    await expect(item).toContainText(nikkiQuote.text);
    await expect(item).toContainText(color.name);
    await expect(item.locator('dd').nth(1)).toHaveText('XL');
    await page.getByTestId(`saved-open-${savedId}`).click();
    await expectRestored(updated);
  });

  test(`“${CHECK.keyboard}”`, async ({ page }) => {
    expect(BRIEF).toContain(CHECK.keyboard);
    test.setTimeout(120_000);
    const just = person(JUST);
    const [firstQuote, secondQuote] = quoteOptionsFor(just) as [QuoteRow, QuoteRow];
    const offered = garmentsFor(just);
    const nextColor = offered[(offered.findIndex((g) => g.id === just.defaultGarmentId) + 1) % offered.length]!;
    const omega = organizationOf(just);

    // From the home page to a saved design with the keyboard alone.
    await page.goto('/');
    await tabTo(page, page.getByTestId('home-hero').getByRole('link', { name: /Design your shirt/ }));
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('customizer')).toBeVisible();

    const search = page.getByRole('searchbox', { name: 'Search by name or organization' });
    await tabTo(page, search);
    await page.keyboard.type('Ernest Everett');
    const justRadio = page.getByRole('radio', { name: /Ernest Everett Just/ });
    await tabTo(page, justRadio);
    await page.keyboard.press('Space');
    await expect(justRadio).toBeChecked();
    await tabTo(page, next(page));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name: /Choose a quote/ })).toBeFocused();

    const firstRadio = page.getByTestId(`quote-option-${firstQuote.id}`).getByRole('radio');
    const secondRadio = page.getByTestId(`quote-option-${secondQuote.id}`).getByRole('radio');
    await tabTo(page, firstRadio);
    await page.keyboard.press('ArrowDown');
    await expect(secondRadio).toBeChecked();
    await expect(secondRadio).toBeFocused();
    await expect(page.getByTestId('print-quote')).toHaveText(secondQuote.text);
    await page.keyboard.press('ArrowUp');
    await expect(firstRadio).toBeChecked();
    await expect(page.getByTestId('print-quote')).toHaveText(firstQuote.text);
    await tabTo(page, next(page));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name: /Pick a color and size/ })).toBeFocused();

    await tabTo(page, page.getByTestId(`garment-option-${just.defaultGarmentId}`).getByRole('radio'));
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId(`garment-option-${nextColor.id}`).getByRole('radio')).toBeChecked();
    await expect(page.getByTestId('shirt-front')).toHaveAttribute('data-garment', nextColor.id);
    await tabTo(page, page.getByTestId('size-option-S').getByRole('radio'));
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('size-option-M').getByRole('radio')).toBeChecked();

    // The preview views are tabs: back to them with Shift+Tab, then the arrow keys.
    await tabTo(page, page.getByRole('tab', { name: 'Front' }), { back: true });
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Sleeves' })).toBeFocused();
    await expect(page.getByRole('tab', { name: 'Sleeves' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('sleeve-wearer-right')).toHaveText(String(omega.foundingYear));
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Inside Collar' })).toBeFocused();
    await expect(page.getByTestId('collar-size')).toHaveText('M');

    await tabTo(page, page.getByTestId('save-design'));
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('save-status')).toHaveText('Design saved');

    // Portraits and controls carry names that say what they are.
    await page.getByRole('tab', { name: 'Front' }).click();
    const portrait = page.getByTestId('print-portrait');
    await expect(portrait).toHaveAttribute('role', 'img');
    await expect(portrait).toHaveAttribute('aria-label', just.portrait!.alt);
    expect(just.portrait!.alt).toContain(just.displayName);
    const shirt = page.getByTestId('shirt-front');
    await expect(shirt).toHaveAttribute('role', 'img');
    const shirtName = (await shirt.getAttribute('aria-label')) ?? '';
    for (const part of [nextColor.name, firstQuote.text, just.displayName, just.portrait!.alt, omega.greekLetters]) {
      expect(shirtName, 'the shirt drawing describes the design').toContain(part);
    }
    await expect(page.getByRole('tablist', { name: 'Preview views' })).toBeVisible();
    await expect(page.getByRole('tabpanel', { name: 'Front' })).toBeVisible();
    await expect(page.getByRole('radio', { name: new RegExp(`^${escapeRegExp(nextColor.name)}`) })).toBeChecked();
    const medium = sizes.find((s) => s.id === 'M')!;
    await expect(page.getByRole('radio', { name: new RegExp(`^${medium.id}\\s*,\\s*${medium.label}$`) })).toBeChecked();
    for (const name of ['Copy summary', 'Copy link', 'Share', 'Update design']) {
      await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
    }
    expect(await unnamedControls(page.locator('body'))).toEqual([]);
    await openStep(page, 2);
    await expect(firstRadio).toHaveAccessibleName(new RegExp(escapeRegExp(firstQuote.text)));
    await expect(page.getByTestId(`quote-option-${firstQuote.id}`).getByRole('link')).toHaveAccessibleName(
      `${firstQuote.sourceTitle} (opens in a new tab)`,
    );
    expect(await unnamedControls(page.locator('body'))).toEqual([]);
    await openStep(page, 1);
    await expect(page.getByRole('group', { name: 'Collection' })).toBeVisible();
    expect(await unnamedControls(page.locator('body'))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Accessibility across the site
// ---------------------------------------------------------------------------

test.describe('accessibility', () => {
  const ROUTES = [
    '/',
    '/collections/black-history',
    '/collections/divine-nine',
    '/about',
    '/saved',
    '/design',
    '/no-such-page',
    '/people/no-such-person',
    `/people/${EDGAR}`,
    `/people/${JUST}`,
    '/people/eugene-kinckle-jones',
    `/people/${MARY_LOU}`,
    `/people/${TAYLOR}`,
    `/people/${MAMIE}`,
    `/people/${DOUGLASS}`,
    '/people/nelson-mandela',
  ];

  // One short test per page or state, so a slow or stalled browser on a busy machine costs one
  // small test instead of a long sweep.
  for (const path of ROUTES) {
    test(`axe finds no WCAG 2.2 AA violations on ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('#main h1')).toBeVisible();
      expect(await axeViolations(page, path)).toEqual([]);
    });
  }

  test.describe('at phone width', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('axe finds no WCAG 2.2 AA violations in the open navigation menu', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: 'Menu' }).click();
      await expect(page.locator('.site-menu')).toBeVisible();
      expect(await axeViolations(page, 'open menu')).toEqual([]);
    });
  });

  test('axe finds no WCAG 2.2 AA violations on customizer steps 1 and 2', async ({ page }) => {
    const violations: string[] = [];
    const scan = async (label: string) => violations.push(...(await axeViolations(page, label)));
    await page.goto('/design');
    await scan('step 1, empty');
    await chooseCollection(page, 'Divine Nine Founders');
    await page.getByTestId('org-filter').selectOption('phi-beta-sigma');
    await page.getByTestId(`person-option-${TAYLOR}`).getByRole('radio').check();
    await scan('step 1, Divine Nine filter with a founder chosen');
    await next(page).click();
    await scan('step 2, personal quote and slogan groups');
    await openStep(page, 1);
    await page.getByTestId('org-filter').selectOption('sigma-gamma-rho');
    await page.getByTestId(`person-option-${MARY_LOU}`).getByRole('radio').check();
    await next(page).click();
    await scan('step 2, slogan only');
    expect(violations).toEqual([]);
  });

  for (const [kind, personId, quoteId] of [
    ['a type-only design', EDGAR, EDGAR_QUOTE],
    ['a portrait design', DOUGLASS, person(DOUGLASS).featuredQuoteId!],
  ] as const) {
    test(`axe finds no WCAG 2.2 AA violations on customizer step 3 for ${kind}, in every view and once saved`, async ({ page }) => {
      const violations: string[] = [];
      const scan = async (label: string) => violations.push(...(await axeViolations(page, label)));
      await page.goto(`/design?person=${personId}&quote=${quoteId}`);
      await expect(page.getByTestId('step-customize')).toBeVisible();
      await scan('before a size');
      await chooseSize(page, 'L');
      await page.getByTestId('design-summary').locator('summary').click();
      for (const view of ['front', 'sleeves', 'collar'] as const) {
        await page.getByTestId(`preview-view-${view}`).click();
        await expect(page.getByTestId(`preview-panel-${view}`)).toBeVisible();
        await scan(`${view} view`);
      }
      // Phones and tablets: the full preview too.
      const full = page.getByRole('button', { name: 'Full preview' });
      if (await full.isVisible()) {
        await full.click();
        await expect(page.getByRole('button', { name: 'Smaller preview' })).toBeVisible();
        await scan('full preview');
      }
      await page.getByTestId('save-design').click();
      await expect(page.getByTestId('save-status')).toHaveText('Design saved');
      await scan('saved');
      await page.goto('/saved');
      await expect(page.getByTestId('saved-list')).toBeVisible();
      await scan('saved designs page');
      expect(violations).toEqual([]);
    });
  }

  // Every person page, once, on desktop Chrome, in groups that mix long and short pages.
  const PERSON_GROUPS = 6;
  for (let group = 0; group < PERSON_GROUPS; group += 1) {
    const members = people.filter((_, index) => index % PERSON_GROUPS === group);
    test(`axe finds no WCAG 2.2 AA violations on person pages, group ${group + 1} of ${PERSON_GROUPS}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop-chrome', 'Every person page is scanned once, on desktop Chrome; each project scans the sample above.');
      test.setTimeout(180_000);
      const violations: string[] = [];
      for (const p of members) {
        await page.goto(`/people/${p.id}`);
        await expect(page.locator('#main h1')).toHaveText(p.displayName);
        violations.push(...(await axeViolations(page, p.id)));
      }
      expect(violations).toEqual([]);
    });
  }

  test('the selected preview view stays marked in forced colors (Windows High Contrast)', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto(`/people/${EDGAR}`);
    const tabs = page.getByRole('region', { name: 'Sleeves and inside collar' }).getByRole('tab');
    await expect(tabs).toHaveCount(3);
    test.skip(!(await page.evaluate(() => window.matchMedia('(forced-colors: active)').matches)), 'No forced colors emulation here.');
    const colors = await tabs.evaluateAll((els) => {
      const probe = document.createElement('span');
      probe.style.cssText = 'forced-color-adjust: none; background: Highlight; color: HighlightText';
      document.body.append(probe);
      const system = { background: getComputedStyle(probe).backgroundColor, color: getComputedStyle(probe).color };
      probe.remove();
      return {
        system,
        tabs: els.map((el) => ({
          selected: el.getAttribute('aria-selected') === 'true',
          background: getComputedStyle(el).backgroundColor,
          color: getComputedStyle(el).color,
        })),
      };
    });
    const selected = colors.tabs.filter((tab) => tab.selected);
    expect(selected).toHaveLength(1);
    expect(selected[0]).toMatchObject(colors.system);
    for (const tab of colors.tabs.filter((t) => !t.selected)) expect(tab.background).not.toBe(colors.system.background);
  });

  test('images name the people they show', async ({ page }) => {
    // Every halftone portrait's label names its person.
    for (const p of people.filter((x) => x.portrait)) expect(p.portrait!.alt, p.id).toContain(p.displayName);

    // Every collage names everyone printed on it.
    for (const path of ['/collections/black-history', '/collections/divine-nine']) {
      await page.goto(path);
      await expect(page.locator('#main h1')).toBeVisible();
      const alts = await page.locator('#main img').evaluateAll((imgs) => imgs.map((img) => img.getAttribute('alt') ?? ''));
      for (const collage of collages.filter((c) => path.endsWith(c.collection))) {
        const names = collage.personIds.map((id) => person(id).displayName);
        expect(
          alts.some((alt) => names.every((name) => alt.includes(name))),
          `${collage.title} names ${names.join(', ')}`,
        ).toBe(true);
      }
      expect(await unnamedControls(page.locator('#main'))).toEqual([]);
    }

    // A product page names its person on the mockup, and the customizer names the portrait.
    await page.goto(`/people/${DOUGLASS}`);
    await expect(page.locator('.person-hero__figure img')).toHaveAttribute('alt', /Frederick Douglass/);
    expect(await unnamedControls(page.locator('#main'))).toEqual([]);
    await page.goto(`/design?person=${DOUGLASS}&quote=${person(DOUGLASS).featuredQuoteId}`);
    await expect(page.getByTestId('print-portrait')).toHaveAccessibleName(person(DOUGLASS).portrait!.alt);
  });
});

// ---------------------------------------------------------------------------
// The brief's other requirements
// ---------------------------------------------------------------------------

test.describe('homepage and collections', () => {
  test('home shows the brand, “Their words still speak,” two collection cards and the primary Design your shirt button', async ({ page }) => {
    await page.goto('/');
    // The header carries the brand mark on every device (phones skip the hero's copy so the collage comes sooner).
    const brand = page.getByRole('banner').getByRole('link', { name: 'Just Vintage, Not Forgotten, home' });
    await expect(brand).toBeVisible();
    await expect(brand.locator('.wordmark')).toBeVisible();
    await expect(brand.locator('.wordmark')).toHaveText(/Just Vintage\s*Not Forgotten/i);
    const hero = page.getByTestId('home-hero');
    await expect(hero.locator('.home-hero__brand')).toHaveText(/Just Vintage, Not Forgotten/);
    await expect(hero.getByRole('heading', { level: 1 })).toHaveText('Their words still speak.');

    // The primary button, in the first screen.
    const primary = hero.getByRole('link', { name: 'Design your shirt' });
    await expect(primary).toHaveClass(/\bbtn-primary\b/);
    await expect(primary).toBeInViewport();
    await expect(primary).toHaveAttribute('href', '/design');

    // Two collection cards: Black History and Divine Nine Founders.
    await expect(page.locator('.collection-card')).toHaveCount(2);
    const cards = [
      { testId: 'collection-card-black-history', title: 'Black History', path: '/collections/black-history' },
      { testId: 'collection-card-divine-nine', title: 'Divine Nine Founders', path: '/collections/divine-nine' },
    ];
    for (const card of cards) {
      const link = page.getByTestId(card.testId).getByRole('heading').getByRole('link');
      await expect(link).toHaveText(card.title);
      await expect(link).toHaveAttribute('href', card.path);
    }
    await page.getByTestId('collection-card-divine-nine').getByRole('link', { name: 'Divine Nine Founders' }).click();
    await expect(page).toHaveURL(/\/collections\/divine-nine$/);
  });

  test('the visual direction: oatmeal page, near-black text, brick red highlights, bold serif display and sans serif navigation', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('home-hero')).toBeVisible();
    const style = await page.evaluate(() => {
      const css = (selector: string) => getComputedStyle(document.querySelector(selector)!);
      return {
        page: css('body').backgroundColor,
        text: css('body').color,
        button: css('[data-testid="home-hero"] .btn-primary').backgroundColor,
        eyebrow: css('.eyebrow').color,
        displayFont: css('h1').fontFamily,
        displayWeight: Number(css('h1').fontWeight),
        navFont: css('.site-nav__link').fontFamily,
      };
    });
    expect(rgbToHex(style.page), 'page background').toBe(noteColor('warm oatmeal'));
    expect(rgbToHex(style.text), 'text').toBe(noteColor('near-black'));
    expect(rgbToHex(style.button), 'primary button').toBe(noteColor('brick red'));
    expect(rgbToHex(style.eyebrow), 'highlight text').toBe(noteColor('brick red'));
    expect(style.displayFont).toMatch(/Source Serif/);
    expect(style.displayWeight).toBeGreaterThanOrEqual(600);
    expect(style.navFont).toMatch(/Libre Franklin/);
  });

  test('navigation offers Home, Black History Collection, Divine Nine Founders and About', async ({ page }) => {
    await page.goto('/about');
    const expected = [
      ['Home', '/'],
      ['Black History Collection', '/collections/black-history'],
      ['Divine Nine Founders', '/collections/divine-nine'],
      ['About', '/about'],
    ];
    const menu = page.getByRole('button', { name: 'Menu' });
    if (await menu.isVisible()) await menu.click();
    const nav = page.locator('.site-nav--desktop, .site-menu').filter({ visible: true }).first();
    const links = nav.locator('.site-nav__list a, .site-menu__list a');
    await expect(links).toHaveText(expected.map(([name]) => name!));
    for (const [index, [, href]] of expected.entries()) await expect(links.nth(index)).toHaveAttribute('href', href!);
    await links.nth(1).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Black History Collection');
  });

  test('the Black History Collection shows the eight approved collages; Divine Nine leads with the Omega Psi Phi set', async ({ page }) => {
    const blackHistory = collages.filter((c) => c.collection === 'black-history');
    const divineNine = collages.filter((c) => c.collection === 'divine-nine');
    expect(blackHistory).toHaveLength(8);

    await page.goto('/collections/black-history');
    await expect(page.locator('.collage-section h2')).toHaveText(blackHistory.map((c) => c.title));
    const images = page.locator('.collage-section img[srcset]');
    await expect(images).toHaveCount(8);
    for (let i = 0; i < 8; i += 1) {
      await images.nth(i).scrollIntoViewIfNeeded();
      await expect.poll(() => images.nth(i).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    }

    await page.goto('/collections/divine-nine');
    const titles = page.locator('.collage-section h2');
    await expect(titles).toHaveCount(divineNine.length);
    await expect(titles.first()).toHaveText('Omega Psi Phi Founders');
    await expect(titles).toHaveText([
      'Omega Psi Phi Founders',
      ...divineNine.filter((c) => c.id !== 'omega-psi-phi-four-founders').map((c) => c.title),
    ]);
  });

  test('a Black History product page puts the name, quotes with sources and historical context beside the mockup', async ({ page }) => {
    const mamie = person(MAMIE);
    expect(mamie.bio.trim().length).toBeGreaterThan(0);
    await page.goto(`/people/${MAMIE}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(mamie.displayName);
    for (const q of quoteOptionsFor(mamie)) {
      const item = page.locator('.quote-item').filter({ hasText: q.text });
      await expect(item).toHaveCount(1);
      await expect(item.locator('.quote-item__text')).toHaveText(`“${q.text}”`);
      await expect(item.locator('.type-label')).toHaveText(typeLabel(q));
      await expect(item.locator('.quote-item__attribution')).toHaveText(mamie.displayName);
      await expect(item.locator('a.source-link')).toHaveAttribute('href', q.sourceUrl);
    }
    await expect(page.getByRole('heading', { name: `About ${mamie.displayName}` })).toBeVisible();
    await expect(page.locator('.person-about__bio')).toHaveText(mamie.bio.trim());
    const mockup = page.locator('.person-hero__figure img');
    await expect(mockup).toHaveAttribute('src', mamie.mockup!.image);
    await expect(mockup).toHaveAttribute('alt', new RegExp(escapeRegExp(mamie.displayName)));
    await expect(page.getByText('Black History designs have plain sleeves.', { exact: false })).toBeVisible();
    await page.getByRole('link', { name: /Customize this shirt/ }).click();
    await expect(page).toHaveURL(new RegExp(`/design\\?person=${MAMIE}&quote=${mamie.featuredQuoteId}$`));
    await expect(page.getByTestId('print-quote')).toHaveText(quote(mamie.featuredQuoteId!).text);
  });
});

test.describe('choosing a person and a quote', () => {
  test('step 1 is searchable, Divine Nine shoppers can filter by organization, and each design features exactly one person', async ({ page }) => {
    const total = people.length;
    const count = page.getByTestId('person-count');
    const listed = () =>
      page
        .locator('[data-testid^="person-option-"]')
        .evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')!.slice('person-option-'.length)).sort());

    await page.goto('/design');
    await expect(count).toHaveText(`Showing ${total} of ${total} people`);
    await expect(page.locator('[data-testid^="person-option-"]')).toHaveCount(total);

    // Search ignores case and accents, and matches organization names.
    await page.getByTestId('person-search').fill('BÁLDWIN');
    await expect.poll(listed).toEqual(people.filter((p) => /baldwin/i.test(p.displayName)).map((p) => p.id).sort());
    await page.getByTestId('person-search').fill('omega');
    await expect.poll(listed).toEqual(people.filter((p) => p.organizationId === 'omega-psi-phi').map((p) => p.id).sort());
    await page.getByTestId('person-search').fill('');

    // The organization filter appears for Divine Nine and lists all nine, as in the brief's table.
    await expect(page.getByTestId('org-filter')).toHaveCount(0);
    await chooseCollection(page, 'Divine Nine Founders');
    const organization = page.getByRole('combobox', { name: 'Organization' });
    await expect(organization).toBeVisible();
    await expect(organization.locator('option')).toHaveText([
      'All nine organizations',
      ...BRIEF_SLEEVES.map((row) => `${row.name} (${row.letters}, ${row.year})`),
    ]);
    await expect(count).toHaveText(`Showing ${people.filter((p) => p.collection === 'divine-nine').length} of ${total} people`);
    for (const org of organizations) {
      await organization.selectOption(org.id);
      const founders = people.filter((p) => p.organizationId === org.id).map((p) => p.id).sort();
      await expect.poll(listed, { message: org.name }).toEqual(founders);
      await expect(count).toHaveText(`Showing ${founders.length} of ${total} people`);
    }

    // One founder per design: choosing another replaces the first.
    await organization.selectOption('omega-psi-phi');
    await page.getByTestId(`person-option-${EDGAR}`).getByRole('radio').check();
    await page.getByTestId('person-option-frank-coleman').getByRole('radio').check();
    await expect(page.locator('[data-testid^="person-option-"] input:checked')).toHaveCount(1);
    await expect(page.getByTestId(`person-option-${EDGAR}`).getByRole('radio')).not.toBeChecked();
    await expect.poll(() => param(page, 'person')).toBe('frank-coleman');
    await expect(page.getByTestId('print-attribution')).toHaveText('Frank Coleman');

    // Leaving Divine Nine removes the organization filter and resets it.
    await chooseCollection(page, 'Black History');
    await expect(page.getByTestId('org-filter')).toHaveCount(0);
    await chooseCollection(page, 'Divine Nine Founders');
    await expect(page.getByTestId('org-filter')).toHaveValue('all');
  });

  test('step 2 shows each quote’s exact words, attribution, type and a source link that leaves the choice alone', async ({ page, context }) => {
    // A source opens in a new tab; keep these tests off the network.
    await context.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());
    const edgar = person(EDGAR);
    const options = quoteOptionsFor(edgar);
    expect(options.length).toBeGreaterThan(1);

    await page.goto(`/design?person=${EDGAR}`);
    await expectQuoteStep(page, EDGAR, null);
    await expect(page.getByRole('group', { name: `Quotes by ${edgar.displayName}` })).toBeVisible();
    for (const q of options) {
      const option = page.getByTestId(`quote-option-${q.id}`);
      await expect(option.locator('.cz-quote__text')).toHaveText(`“${q.text}”`);
      await expect(option.locator('.cz-quote__by')).toHaveText(edgar.displayName);
      await expect(option.locator('.cz-tag').first()).toHaveText(typeLabel(q));
      const link = option.getByRole('link');
      await expect(link).toHaveAttribute('href', q.sourceUrl);
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toContainText(q.sourceTitle);
      expect(await link.evaluate((a) => a.closest('label') === null && a.closest('.cz-quote__choice') === null)).toBe(true);
    }
    const popup = page.waitForEvent('popup');
    await page.getByTestId(`quote-option-${options[1]!.id}`).getByRole('link').click();
    await (await popup).close();
    await expect(page.locator('[data-testid^="quote-option-"] input:checked')).toHaveCount(0);
    await expect.poll(() => param(page, 'quote')).toBeNull();

    // Someone with one documented selection has it chosen for them.
    const cooper = person('oscar-james-cooper');
    expect(quoteOptionsFor(cooper)).toHaveLength(1);
    await page.goto(`/design?person=${cooper.id}`);
    await expect(page.getByTestId('step-customize')).toBeVisible();
    await openStep(page, 2);
    await expectQuoteStep(page, cooper.id, quoteOptionsFor(cooper)[0]!.id);
    await expect(page.getByTestId('step-quote')).toContainText(
      `This is the only documented option for ${cooper.displayName}, so it is already selected.`,
    );
  });

  test('the brief’s starter records each offer their selectable line, word for word, with a source', async ({ page }) => {
    expect(BRIEF_STARTERS).toHaveLength(7);
    for (const row of BRIEF_STARTERS) {
      const p = people.find((x) => x.displayName === row.name);
      expect(p, `${row.name} is in the catalog`).toBeTruthy();
      expect(p!.organizationId ? organizationOf(p!).name : collectionName(p!), row.name).toBe(row.collection);
      await page.goto(`/design?person=${p!.id}`);
      // The customizer opens on step 2, or on step 3 when the only option was chosen automatically.
      await expect(page.getByTestId('step-quote').or(page.getByTestId('step-customize'))).toBeVisible();
      if (!(await page.getByTestId('step-quote').isVisible())) await openStep(page, 2);
      const option = page
        .locator('[data-testid^="quote-option-"]')
        .filter({ has: page.locator('.cz-quote__text', { hasText: row.line }) });
      await expect(option, row.name).toHaveCount(1);
      await expect(option.locator('.cz-quote__text')).toHaveText(`“${row.line}”`);
      await expect(option.getByRole('link')).toHaveAttribute('href', /^https:\/\//);
      await expect(option.locator('.cz-quote__by')).toHaveText(row.name);
    }
  });
});

test.describe('organization slogans', () => {
  test('Mary Lou Allison Gardner Little’s design pairs “Greater Service, Greater Progress” with the label Sigma Gamma Rho slogan', async ({ page }) => {
    const maryLou = person(MARY_LOU);
    const slogan = quote(SGR_SLOGAN);
    expect(BRIEF).toContain('clearly labeled **Sigma Gamma Rho slogan**');
    expect(slogan).toMatchObject({ text: 'Greater Service, Greater Progress', label: 'Sigma Gamma Rho slogan' });

    await page.goto('/design');
    await chooseCollection(page, 'Divine Nine Founders');
    await page.getByTestId('org-filter').selectOption('sigma-gamma-rho');
    await page.getByTestId(`person-option-${MARY_LOU}`).getByRole('radio').check();
    await expect(page.getByTestId('print-quote')).toHaveText(slogan.text);
    await expect(page.getByTestId('print-label')).toHaveText(/^Sigma Gamma Rho slogan$/i);
    await expect(page.getByTestId('print-attribution')).toHaveText(`Honoring founder ${maryLou.displayName}`);

    await next(page).click();
    await expectQuoteStep(page, MARY_LOU, SGR_SLOGAN);
    const group = page.getByRole('group', { name: 'Organization slogan (not a personal quote)' });
    const option = group.getByTestId(`quote-option-${SGR_SLOGAN}`);
    await expect(option.locator('.cz-tag').first()).toHaveText('Sigma Gamma Rho slogan');
    await expect(option.locator('.cz-quote__by')).toHaveText(`Honoring founder ${maryLou.displayName}`);
    await expect(option).not.toContainText('Personal quote');
    await expect(option.getByRole('link')).toHaveAttribute('href', slogan.sourceUrl);
    await expect(page.getByTestId('quote-no-personal')).toBeVisible();

    await next(page).click();
    await chooseSize(page, 'L');
    const summary = await readSummary(page);
    expect(summary).toContain(`Featured founder: ${maryLou.displayName}`);
    expect(summary).toContain(`Quote: "${slogan.text}"`);
    expect(summary).toContain('Quote type: Sigma Gamma Rho slogan (organization slogan, not a personal quote)');
    expect(summary).not.toMatch(/^Person:/m);

    await page.getByTestId('save-design').click();
    await expect(page.getByTestId('save-status')).toHaveText('Design saved');
    await page.goto('/saved');
    await expect(page.locator('.sv-item figcaption')).toHaveText(`Sigma Gamma Rho slogan · Honoring founder ${maryLou.displayName}`);
  });

  test('the Phi Beta Sigma motto is never attributed to A. Langston Taylor', async ({ page }) => {
    const taylor = person(TAYLOR);
    const motto = quote(PBS_MOTTO);
    const own = quoteOptionsFor(taylor).filter((q) => q.type !== 'organization-slogan');
    expect(own.length).toBeGreaterThan(0);

    await page.goto(`/design?person=${TAYLOR}`);
    await expectQuoteStep(page, TAYLOR, null);
    const personal = page.getByRole('group', { name: `Quotes by ${taylor.displayName}` });
    const slogans = page.getByRole('group', { name: 'Organization slogan (not a personal quote)' });
    await expect(personal.locator('[data-testid^="quote-option-"]')).toHaveCount(own.length);
    await expect(personal).not.toContainText(motto.text);
    const option = slogans.getByTestId(`quote-option-${PBS_MOTTO}`);
    await expect(option.locator('.cz-tag').first()).toHaveText('Phi Beta Sigma motto');
    await expect(option.locator('.cz-quote__by')).toHaveText(`Honoring founder ${taylor.displayName}`);

    await chooseQuote(page, PBS_MOTTO);
    await expect(option.getByRole('radio')).toHaveAccessibleName(
      new RegExp(`Phi Beta Sigma motto.*${escapeRegExp(motto.text)}.*Honoring founder ${escapeRegExp(taylor.displayName)}`),
    );
    await expect(page.getByTestId('print-quote')).toHaveText(motto.text);
    await expect(page.getByTestId('print-label')).toHaveText(/^Phi Beta Sigma motto$/i);
    await expect(page.getByTestId('print-attribution')).toHaveText(`Honoring founder ${taylor.displayName}`);
    const shirt = page.getByTestId('shirt-front');
    await expect(shirt).toHaveAttribute(
      'aria-label',
      new RegExp(`the Phi Beta Sigma motto “${escapeRegExp(motto.text)}”, honoring founder ${escapeRegExp(taylor.displayName)}`),
    );
    await expect(shirt).not.toHaveAttribute('aria-label', new RegExp(`” by ${escapeRegExp(taylor.displayName)}`));

    await next(page).click();
    await chooseSize(page, 'M');
    const summary = await readSummary(page);
    expect(summary).toContain(`Featured founder: ${taylor.displayName}`);
    expect(summary).toContain('Quote type: Phi Beta Sigma motto (organization slogan, not a personal quote)');
    expect(summary).not.toContain(`Person: ${taylor.displayName}`);

    // His own documented words are his.
    await openStep(page, 2);
    await chooseQuote(page, own[0]!.id);
    await expect(page.getByTestId('print-label')).toHaveCount(0);
    await expect(page.getByTestId('print-attribution')).toHaveText(taylor.displayName);

    // The product page labels the motto the same way.
    await page.goto(`/people/${TAYLOR}`);
    const item = page.locator('.quote-item--slogan');
    await expect(item).toHaveCount(1);
    await expect(item.locator('.type-label')).toHaveText('Phi Beta Sigma motto');
    await expect(item).toContainText('This is the Phi Beta Sigma motto, not a personal quote.');
    await expect(item.locator('.quote-item__attribution')).not.toHaveText(taylor.displayName);
    if (taylor.mockupNote) await expect(page.getByTestId('mockup-note')).toHaveText(taylor.mockupNote);
  });

  test('every organization slogan prints with its label and honors the founder', async ({ page }) => {
    let printed = 0;
    for (const slogan of quotes.filter((q) => q.type === 'organization-slogan')) {
      // Omega Psi Phi's motto is offered to no one: every Omega founder has documented words of his own.
      const founder = people.find((p) => quoteOptionsFor(p).some((q) => q.id === slogan.id));
      if (!founder) continue;
      printed += 1;
      await page.goto(`/design?person=${founder.id}&quote=${slogan.id}`);
      await expect(page.getByTestId('print-quote')).toHaveText(slogan.text);
      await expect(page.getByTestId('print-label')).toHaveText(new RegExp(`^${escapeRegExp(slogan.label!)}$`, 'i'));
      await expect(page.getByTestId('print-attribution')).toHaveText(`Honoring founder ${founder.displayName}`);
    }
    expect(printed).toBeGreaterThanOrEqual(8);
  });
});

test.describe('preview', () => {
  test('every Divine Nine organization prints the brief’s founding year on the wearer’s right sleeve and its Greek letters on the left', async ({ page }) => {
    expect(BRIEF_SLEEVES).toHaveLength(9);
    for (const row of BRIEF_SLEEVES) {
      const org = organizations.find((o) => o.name === row.name);
      expect(org, row.name).toBeTruthy();
      const founder = people.find((p) => p.organizationId === org!.id)!;
      await page.goto(`/design?person=${founder.id}&view=sleeves`);
      const right = page.getByTestId('sleeve-wearer-right');
      const left = page.getByTestId('sleeve-wearer-left');
      await expect(right, row.name).toHaveText(row.year);
      await expect(left, row.name).toHaveText(row.letters);
      expect(centerX(await box(right)), `${row.name}: the year is on screen left`).toBeLessThan(centerX(await box(left)));
    }
  });

  test('without a standalone portrait the front is type only, with the relevant collage offered as a style reference', async ({ page }) => {
    const openFullPreview = async () => {
      const full = page.getByRole('button', { name: 'Full preview' });
      if (await full.isVisible()) await full.click();
    };

    // Edgar Amos Love: no portrait yet, so his approved mockup is the style reference.
    const edgar = person(EDGAR);
    expect(edgar.portrait).toBeUndefined();
    await page.goto(`/design?person=${EDGAR}&quote=${EDGAR_QUOTE}`);
    await expect(page.getByTestId('print-area')).toHaveAttribute('data-layout', 'type');
    await expect(page.getByTestId('print-portrait')).toHaveCount(0);
    await openFullPreview();
    const reference = page.getByTestId('style-reference');
    await expect(reference).toBeVisible();
    await expect(reference).toContainText('Style reference');
    const image = reference.locator('img');
    await expect(image).toHaveAttribute('src', edgar.mockup!.image);
    await expect(image).toHaveAttribute('alt', new RegExp(escapeRegExp(edgar.displayName)));
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

    // A founder without a mockup gets a collage of his organization.
    const jones = person('eugene-kinckle-jones');
    expect(jones.mockup).toBeUndefined();
    const jonesCollage = collages.find((c) => c.personIds.includes(jones.id)) ?? collages.find((c) => c.organizationIds?.includes(jones.organizationId!));
    await page.goto(`/design?person=${jones.id}`);
    await openFullPreview();
    await expect(page.getByTestId('style-reference')).toHaveAttribute('data-kind', 'collage');
    await expect(page.getByTestId('style-reference')).toContainText(`${jonesCollage!.title} collage`);

    // With a portrait: the portrait layer, and no style reference.
    const douglass = person(DOUGLASS);
    await page.goto(`/design?person=${DOUGLASS}&quote=${douglass.featuredQuoteId}`);
    await expect(page.getByTestId('print-area')).toHaveAttribute('data-layout', 'portrait');
    const portrait = page.getByTestId('print-portrait');
    await expect(portrait).toBeVisible();
    const mask = await portrait.evaluate((el) => {
      const style = getComputedStyle(el);
      return `${style.getPropertyValue('mask-image')} ${style.getPropertyValue('-webkit-mask-image')}`;
    });
    expect(mask).toMatch(new RegExp(`/portraits/${DOUGLASS}-(light|dark)\\.webp`));
    await openFullPreview();
    await expect(page.getByTestId('style-reference')).toHaveCount(0);
  });

  test('the halftone portrait is drawn at full quality from its first paint', async ({ page }) => {
    // Safari once drew the portrait from blocky, moire-ridden samples of its mask for seconds after it
    // appeared (the default phone view), then repainted it smoothly. The first paint must already be final.
    await page.goto(`/design?person=${DOUGLASS}&quote=${person(DOUGLASS).featuredQuoteId}`);
    const portrait = page.getByTestId('print-portrait');
    await expect(portrait).toHaveAttribute('data-extent', 'ready');
    await page.waitForTimeout(700);
    const first = await portrait.screenshot();
    await page.waitForTimeout(3500);
    const settled = await portrait.screenshot();
    expect(await meanDifference(first, settled)).toBeLessThan(1.5);
  });

  test('the front print sits well below the collar and the whole design is centered', async ({ page }) => {
    for (const [personId, quoteId] of [
      [EDGAR, EDGAR_QUOTE],
      [MAMIE, MAMIE_QUOTE],
      [DOUGLASS, person(DOUGLASS).featuredQuoteId!],
      [MARY_LOU, SGR_SLOGAN],
    ] as const) {
      await page.goto(`/design?person=${personId}&quote=${quoteId}`);
      await expect(page.getByTestId('print-quote')).toHaveText(quote(quoteId).text);
      if (person(personId).portrait) await expect(page.getByTestId('print-portrait')).toHaveAttribute('data-extent', 'ready');
      await settle(page);
      const g = await page.evaluate(() => {
        const rect = (el: Element) => el.getBoundingClientRect();
        const shirt = rect(document.querySelector('[data-testid="shirt-front"]')!);
        const area = rect(document.querySelector('[data-testid="print-area"]')!);
        const blockEl = document.querySelector('[data-testid="print-area"] .jvp-print__block')!;
        const lines: Array<{ left: number; right: number }> = [];
        for (const el of blockEl.querySelectorAll('p')) {
          const range = document.createRange();
          range.selectNodeContents(el);
          for (const r of range.getClientRects()) if (r.width > 0.5) lines.push({ left: r.left, right: r.right });
        }
        const portraitEl = document.querySelector('[data-testid="print-portrait"]');
        const block = rect(blockEl);
        return {
          shirt: { x: shirt.x, y: shirt.y, width: shirt.width, height: shirt.height },
          areaCenter: area.x + area.width / 2,
          lineCenters: lines.map((l) => (l.left + l.right) / 2),
          glyphTop: Math.min(...Array.from(blockEl.querySelectorAll('p')).map((p) => rect(p).top)),
          blockCenterY: block.top + block.height / 2,
          portraitCenter: portraitEl ? rect(portraitEl).x + rect(portraitEl).width / 2 : null,
          maskX: portraitEl ? getComputedStyle(portraitEl).getPropertyValue('mask-position').split(' ')[0] || getComputedStyle(portraitEl).getPropertyValue('-webkit-mask-position').split(' ')[0] : null,
        };
      });
      const shirtCenter = g.shirt.x + g.shirt.width / 2;
      const tolerance = g.shirt.width * 0.015;
      expect(Math.abs(g.areaCenter - shirtCenter), `${personId}: print area centered`).toBeLessThan(tolerance);
      for (const center of g.lineCenters) expect(Math.abs(center - shirtCenter), `${personId}: each line centered`).toBeLessThan(tolerance);
      if (g.portraitCenter !== null) {
        expect(Math.abs(g.portraitCenter - shirtCenter), `${personId}: portrait centered`).toBeLessThan(tolerance);
        expect(g.maskX, `${personId}: portrait mask centered in its box`).toMatch(/^(50%|center)$/);
      }
      // Lowered from the collar: the approved mockups start the quote 13% to 21% of the shirt width below the neckline.
      const neckline = g.shirt.y + g.shirt.height * (90 / 880);
      expect((g.glyphTop - neckline) / g.shirt.width, `${personId}: quote lowered from the collar`).toBeGreaterThan(0.11);
      // A type-only design is centered on the chest, about 40% down the shirt.
      if (g.portraitCenter === null) {
        const down = (g.blockCenterY - g.shirt.y) / g.shirt.height;
        expect(down, `${personId}: type centered on the chest`).toBeGreaterThan(0.33);
        expect(down, `${personId}: type centered on the chest`).toBeLessThan(0.47);
      }
    }
  });

  test('the ink contrast readout shows at least 4.5:1 for every garment color, matching the printed ink', async ({ page }) => {
    test.setTimeout(120_000);
    for (const [personId, quoteId] of [
      [EDGAR, EDGAR_QUOTE],
      [MAMIE, MAMIE_QUOTE],
    ] as const) {
      const p = person(personId);
      await page.goto(`/design?person=${personId}&quote=${quoteId}`);
      await expect(page.getByTestId('step-customize')).toBeVisible();
      const offered = garmentsFor(p);
      await expect(page.locator('[data-testid^="garment-option-"]')).toHaveCount(offered.length);
      await expect(page.getByTestId(`garment-option-${p.defaultGarmentId}`)).toContainText('Approved color');
      for (const garment of offered) {
        await chooseColor(page, garment.id);
        await expect(page.getByTestId('shirt-front')).toHaveAttribute('data-garment', garment.id);
        const readout = (await page.getByTestId('ink-readout').textContent()) ?? '';
        const match = readout.match(/^Ink: (.+?) · (\d+\.\d):1 contrast/);
        expect(match, `${garment.id} readout "${readout}"`).not.toBeNull();
        const [, inkName, ratio] = match!;
        expect(Number(ratio), `${garment.id} readout`).toBeGreaterThanOrEqual(4.5);
        const ink = inks.find((i) => i.name === inkName);
        expect(ink, `${inkName} is a catalog ink`).toBeTruthy();
        // The printed quote really is that ink, and it reaches 4.5:1 on the garment color.
        await expect
          .poll(() => page.getByTestId('print-quote').evaluate((el) => getComputedStyle(el).color).then(rgbToHex))
          .toBe(ink!.hex.toLowerCase());
        const actual = contrast(ink!.hex.toLowerCase(), garment.hex.toLowerCase());
        expect(actual, `${garment.id}: ${inkName}`).toBeGreaterThanOrEqual(4.5);
        expect(actual.toFixed(1), `${garment.id}: the readout matches`).toBe(ratio);
        await expect(page.locator('.cz-ink')).toContainText(`Print ink: ${inkName}`);
        await expect(page.locator('.cz-ink')).toContainText(`contrast ${ratio}:1 (at least 4.5:1)`);
      }
    }
  });
});

test.describe('saving and sharing', () => {
  test('the copyable summary names the collection, person, quote, color, size and sleeve details', async ({ page, browser }) => {
    await recordClipboardAndShare(page);
    const edgar = person(EDGAR);
    const edgarQuote = quote(EDGAR_QUOTE);
    const omega = organizationOf(edgar);
    const purple = find(garments, edgar.defaultGarmentId, 'garment');

    await page.goto(`/design?person=${EDGAR}&quote=${EDGAR_QUOTE}`);
    await chooseSize(page, 'XL');
    const inkName = ((await page.getByTestId('ink-readout').textContent()) ?? '').match(/^Ink: (.+?) · /)![1]!;
    await page.getByTestId('copy-summary').click();
    await expect(page.getByTestId('save-status')).toHaveText('Summary copied');
    const copied = await lastCopied(page);
    expect(copied).toBe(await readSummary(page));
    const lines = copied.split('\n');
    for (const line of [
      'Just Vintage, Not Forgotten: custom T-shirt design',
      `Collection: ${collectionName(edgar)}`,
      `Organization: ${omega.name} (${omega.greekLetters}, founded ${omega.foundingYear})`,
      `Person: ${edgar.displayName}`,
      `Quote: "${edgarQuote.text}"`,
      'Quote type: Personal quote',
      `Source: ${edgarQuote.sourceUrl}`,
      `Garment color: ${purple.name}`,
      'Size: XL',
      `Ink: ${inkName}`,
      `Wearer's right sleeve: ${omega.foundingYear}`,
      `Wearer's left sleeve: ${omega.greekLetters}`,
      'Inside collar: JUST VINTAGE / NOT FORGOTTEN / XL',
    ]) {
      expect(lines, 'summary line').toContain(line);
    }

    // The link in the summary reopens the same design on another device.
    await page.getByTestId('copy-link').click();
    await expect(page.getByTestId('save-status')).toHaveText('Link copied');
    const link = await lastCopied(page);
    expect(lines).toContain(`Design link: ${link}`);
    const elsewhere = await browser.newContext();
    const other = await elsewhere.newPage();
    await other.goto(link);
    await expect(other.getByTestId('print-quote')).toHaveText(edgarQuote.text);
    await expect(other.getByTestId(`garment-option-${purple.id}`).getByRole('radio')).toBeChecked();
    await expect(other.getByTestId('size-option-XL').getByRole('radio')).toBeChecked();
    await elsewhere.close();

    // Share hands the same link to the system share sheet.
    await page.getByTestId('share-design').click();
    await expect(page.getByTestId('save-status')).toHaveText('Design shared');
    const shared = await page.evaluate(() => (window as unknown as { __shared: Array<{ url: string; text: string }> }).__shared.at(-1));
    expect(shared?.url).toBe(link);
    expect(shared?.text).toContain(edgar.displayName);

    // The saved designs page copies the same summary.
    await page.getByTestId('save-design').click();
    await expect(page.getByTestId('save-status')).toHaveText('Design saved');
    await page.goto('/saved');
    await page.getByRole('button', { name: `Copy summary for the ${edgar.displayName} design` }).click();
    await expect(page.getByTestId('saved-status')).toHaveText('Summary copied');
    expect(await lastCopied(page)).toBe(copied);

    // A Black History design says its sleeves are plain and names no organization.
    const mamie = person(MAMIE);
    await page.goto(`/design?person=${MAMIE}&quote=${MAMIE_QUOTE}&size=M`);
    const summary = await readSummary(page);
    expect(summary).toContain(`Collection: ${collectionName(mamie)}`);
    expect(summary).toContain(`Person: ${mamie.displayName}`);
    expect(summary).toContain(`Quote: "${quote(MAMIE_QUOTE).text}"`);
    expect(summary).toContain(`Garment color: ${find(garments, mamie.defaultGarmentId, 'garment').name}`);
    expect(summary).toContain('Size: M');
    expect(summary).toContain('Sleeves: Plain (no sleeve print)');
    expect(summary).not.toContain('Organization:');
    expect(summary).not.toContain("Wearer's");
  });
});

test.describe('layout', () => {
  test('phones stack the preview above the steps; desktop shows them side by side', async ({ page }) => {
    await page.goto(`/design?person=${JUST}&quote=${quoteOptionsFor(person(JUST))[0]!.id}`);
    await expect(page.getByTestId('step-customize')).toBeVisible();
    await settle(page);
    const preview = await box(page.getByTestId('preview'));
    const controls = await box(page.locator('.cz-controls'));
    if ((page.viewportSize()?.width ?? 0) >= 1024) {
      // Side by side: the preview column on the left, beside the steps.
      expect(preview.x + preview.width).toBeLessThanOrEqual(controls.x);
      expect(preview.y).toBeLessThan(controls.y + controls.height);
      expect(controls.y).toBeLessThan(preview.y + preview.height);
    } else {
      // Stacked: the preview above the steps, in the same column.
      expect(preview.y + preview.height).toBeLessThanOrEqual(controls.y + 1);
      expect(preview.x).toBeLessThan(controls.x + controls.width);
      expect(controls.x).toBeLessThan(preview.x + preview.width);
    }
    // Either way the shirt stays in view while the shopper works down to the end of the steps.
    await page.getByTestId('design-summary').evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await settle(page);
    await expect(page.getByTestId('design-summary')).toBeInViewport();
    await expect(page.getByTestId('shirt-front')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test('the layout switches between stacked and side by side at the 1024px desktop breakpoint', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome', 'Checked once, on desktop Chrome.');
    await page.goto(`/design?person=${EDGAR}&quote=${EDGAR_QUOTE}`);
    for (const [width, sideBySide] of [
      [1024, true],
      [1023, false],
      [768, false],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await settle(page);
      const preview = await box(page.getByTestId('preview'));
      const controls = await box(page.locator('.cz-controls'));
      expect(preview.x + preview.width <= controls.x, `${width}px side by side`).toBe(sideBySide);
      expect(preview.y + preview.height <= controls.y + 1, `${width}px stacked`).toBe(!sideBySide);
    }
  });
});
