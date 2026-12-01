/**
 * The front print in a real browser: short quotes stay within their line limit
 * (measured from the rendered text, not estimated), long quotes never clip or
 * touch the portrait at phone width, the quote starts well below the collar,
 * the portrait stands on the hem, and prompts print in full ink.
 * Uses relative URLs, so it runs against whatever baseURL the config provides.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

interface QuoteRow {
  id: string;
  text: string;
  type: string;
  personId?: string;
  organizationId?: string;
}
interface PersonRow {
  id: string;
  organizationId?: string;
  featuredQuoteId?: string;
  portrait?: unknown;
}

const catalog = <T,>(file: string): T =>
  JSON.parse(readFileSync(new URL(`../../src/data/catalog/${file}`, import.meta.url), 'utf8')) as T;
const quotes = catalog<QuoteRow[]>('quotes.json');
const people = catalog<PersonRow[]>('people.json');

/** A person whose design can print this quote. A slogan goes to a founder who is offered it. */
function personFor(quote: QuoteRow): string | undefined {
  if (quote.type !== 'organization-slogan') return quote.personId;
  const founders = people.filter((p) => p.organizationId === quote.organizationId);
  return founders.find((f) => f.featuredQuoteId === quote.id || !quotes.some((q) => q.personId === f.id))?.id;
}

async function openFront(page: Page, personId: string, quoteId?: string) {
  await page.goto(`/design?person=${personId}${quoteId ? `&quote=${quoteId}` : ''}&view=front`);
  await expect(page.getByTestId('shirt-front')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/** Rendered lines of the printed quote, from the distinct tops of its line boxes. */
function renderedLines(page: Page): Promise<number> {
  return page.evaluate(() => {
    const quote = document.querySelector('[data-testid="print-quote"]');
    if (!quote) return 0;
    const range = document.createRange();
    range.selectNodeContents(quote);
    const tops = new Set(
      Array.from(range.getClientRects())
        .filter((r) => r.width > 0.5)
        .map((r) => Math.round(r.top)),
    );
    return tops.size;
  });
}

/** Geometry of the front print, in px. */
function printGeometry(page: Page) {
  return page.evaluate(() => {
    const box = (el: Element | null) => {
      const r = el!.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
    };
    const area = document.querySelector('[data-testid="print-area"]')!;
    const block = area.querySelector('.jvp-print__block')!;
    const range = document.createRange();
    range.selectNodeContents(block);
    const glyphs = Array.from(range.getClientRects()).filter((r) => r.width > 0.5);
    const portrait = area.querySelector('[data-testid="print-portrait"]');
    let ink: { top: number; bottom: number } | null = null;
    if (portrait) {
      const style = getComputedStyle(portrait);
      const maskH = parseFloat((style.maskSize || style.webkitMaskSize).split(' ')[1]!);
      const maskTop = parseFloat((style.maskPosition || style.webkitMaskPosition).split(' ')[1]!);
      const top = portrait.getBoundingClientRect().top;
      ink = { top: top + maskTop, bottom: top + maskTop + maskH * parseFloat(style.getPropertyValue('--ink-end')) };
    }
    return {
      shirt: box(document.querySelector('[data-testid="shirt-front"]')),
      area: box(area),
      block: box(block),
      portrait: portrait ? box(portrait) : null,
      ink,
      glyphTop: Math.min(...glyphs.map((r) => r.top)),
      glyphsOutside: glyphs.some((r) => r.left < area.getBoundingClientRect().left - 0.75 || r.right > area.getBoundingClientRect().right + 0.75 || r.bottom > area.getBoundingClientRect().bottom + 0.75),
      overflow: Array.from(block.children).some((el) => el.scrollWidth > el.clientWidth + 0.5),
    };
  });
}

test.describe('front print', () => {
  test('keeps every short quote within one or two rendered lines', async ({ page }) => {
    test.setTimeout(180_000);
    const short = quotes.filter((q) => q.text.length <= 48);
    expect(short.length).toBeGreaterThan(10);
    for (const quote of short) {
      const personId = personFor(quote);
      if (!personId) continue;
      await openFront(page, personId, quote.id);
      await expect(page.getByTestId('print-quote')).toHaveText(quote.text);
      const limit = quote.text.length <= 20 ? 1 : 2;
      await expect.poll(() => renderedLines(page), { message: `${quote.id} rendered lines` }).toBeLessThanOrEqual(limit);
    }
  });

  test('starts the quote well below the collar and stands the portrait on the hem', async ({ page }) => {
    for (const personId of ['frederick-douglass', 'martin-luther-king-jr', 'ernest-everett-just']) {
      const person = people.find((p) => p.id === personId)!;
      expect(person.portrait, personId).toBeTruthy();
      await openFront(page, personId, person.featuredQuoteId);
      await expect(page.getByTestId('print-portrait')).toHaveAttribute('data-extent', 'ready');
      const g = await printGeometry(page);
      const unit = g.shirt.width / 1000; // shirt drawing units
      const neckline = g.shirt.top + 90 * unit;
      const hem = g.shirt.top + 838 * unit;
      // The approved mockups start the quote 13% to 21% of the shirt width below the neckline.
      expect((g.glyphTop - neckline) / g.shirt.width, `${personId} quote below the collar`).toBeGreaterThan(0.11);
      // The portrait box reaches the hem, never overlaps the type, and its ink ends just above the hem.
      expect(Math.abs(g.area.bottom - hem), `${personId} print area ends at the hem`).toBeLessThan(3 * unit);
      expect(g.portrait!.top, `${personId} portrait below the type`).toBeGreaterThanOrEqual(g.block.bottom - 0.75);
      const gap = (hem - g.ink!.bottom) / g.shirt.height;
      expect(gap, `${personId} ink ends near the hem`).toBeGreaterThan(-0.01);
      expect(gap, `${personId} ink ends near the hem`).toBeLessThan(0.06);
    }
  });

  test('prints prompts and placeholders in full ink', async ({ page }) => {
    await openFront(page, 'edgar-amos-love');
    const placeholder = page.getByTestId('print-placeholder');
    await expect(placeholder).toBeVisible();
    const style = await placeholder.evaluate((el) => {
      const own = getComputedStyle(el);
      return { opacity: own.opacity, color: own.color, ink: getComputedStyle(el.closest('[data-testid="print-area"]')!).color };
    });
    expect(style.opacity).toBe('1');
    expect(style.color).toBe(style.ink);
  });
});

test.describe('front print on a small phone', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('wraps long quotes without clipping or covering the portrait', async ({ page }) => {
    const longest = [
      'ernest-everett-just-harmonious-organization',
      'frederick-douglass-limits-of-tyrants',
      'medgar-evers-press-forward-relentlessly',
      'mary-church-terrell-bar-of-justice',
    ];
    for (const quoteId of longest) {
      const quote = quotes.find((q) => q.id === quoteId)!;
      await openFront(page, quote.personId!, quoteId);
      await expect(page.getByTestId('print-portrait')).toBeVisible();
      const g = await printGeometry(page);
      expect(g.glyphsOutside, `${quoteId} glyphs inside the print area`).toBe(false);
      expect(g.overflow, `${quoteId} no sideways overflow`).toBe(false);
      expect(g.block.bottom, `${quoteId} type inside the print area`).toBeLessThanOrEqual(g.area.bottom + 0.75);
      expect(g.portrait!.top, `${quoteId} portrait below the type`).toBeGreaterThanOrEqual(g.block.bottom - 0.75);
    }
  });
});
