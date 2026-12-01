/**
 * Customizer end to end in a real browser: the full mouse flow with the live
 * preview, a keyboard-only flow, accessibility checks, and phone layout checks.
 * Uses relative URLs, so it runs against whatever baseURL the config provides.
 */
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const EDGAR = 'edgar-amos-love';
const EDGAR_QUOTE = 'edgar-amos-love-shining-light';

async function freshDesignPage(page: Page, query = '') {
  await page.goto('/design');
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(`/design${query}`);
  await expect(page.getByTestId('customizer')).toBeVisible();
}

const next = (page: Page) => page.getByRole('button', { name: /^Next/ });

/**
 * Presses Tab until the locator has focus (or gives up after a few presses).
 * Safari only tabs to text fields by default; Option+Tab reaches every control.
 */
async function tabTo(page: Page, target: ReturnType<Page['locator']>, max = 8) {
  const key = page.context().browser()?.browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab';
  for (let i = 0; i < max; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

test.describe('customizer flow', () => {
  test('builds, previews, saves and reopens an Omega Psi Phi design', async ({ page }) => {
    await freshDesignPage(page);

    await page.getByTestId('person-search').fill('love');
    await expect(page.getByTestId('person-count')).toContainText(/Showing \d+ of \d+ people/);
    await page.getByTestId(`person-option-${EDGAR}`).getByRole('radio').check();
    await next(page).click();

    await expect(page.getByTestId('step-quote')).toBeVisible();
    await page.getByTestId(`quote-option-${EDGAR_QUOTE}`).getByRole('radio').check();
    await expect(page.getByTestId('print-quote')).toContainText('shining light');
    await expect(page.getByTestId('print-attribution')).toContainText('Edgar Amos Love');
    await next(page).click();

    await expect(page.getByTestId('step-customize')).toBeVisible();
    await expect(page.getByTestId('garment-option-royal-purple')).toContainText('Approved color');

    // Divine Nine sleeves: founding year on the wearer's right, Greek letters on the left.
    await page.getByTestId('preview-view-sleeves').click();
    await expect(page.getByTestId('sleeve-wearer-right')).toHaveText('1911');
    await expect(page.getByTestId('sleeve-wearer-left')).toHaveText('ΩΨΦ');

    // The size prints inside the collar.
    await page.getByTestId('preview-view-collar').click();
    await page.getByTestId('size-option-2XL').click();
    await expect(page.getByTestId('collar-size')).toHaveText('2XL');
    await expect(page.getByTestId('collar-line-1')).toHaveText('JUST VINTAGE');
    await expect(page.getByTestId('collar-line-2')).toHaveText('NOT FORGOTTEN');
    await expect(page).toHaveURL(/view=collar/);

    await page.getByTestId('save-design').click();
    await expect(page.getByTestId('save-status')).toHaveText('Design saved');
    await expect(page).toHaveURL(/saved=[A-Za-z0-9-]+/);
    const savedId = new URL(page.url()).searchParams.get('saved')!;

    // Refresh restores everything.
    await page.reload();
    await expect(page.getByTestId('step-customize')).toBeVisible();
    await expect(page.getByTestId('size-option-2XL').getByRole('radio')).toBeChecked();
    await expect(page.getByTestId('collar-size')).toHaveText('2XL');
    await expect(page.getByTestId('save-design')).toHaveText('Update design');

    // The saved page lists it and opens it again.
    await page.goto('/saved');
    await expect(page.getByTestId(`saved-item-${savedId}`)).toContainText('Edgar Amos Love');
    await page.getByTestId(`saved-open-${savedId}`).click();
    await expect(page).toHaveURL(new RegExp(`/design\\?saved=${savedId}`));
    await expect(page.getByTestId('size-option-2XL').getByRole('radio')).toBeChecked();
  });

  test('switching to a Black History person clears the quote and the sleeve marks', async ({ page }) => {
    await freshDesignPage(page, `?person=${EDGAR}&quote=${EDGAR_QUOTE}`);
    await page.getByRole('button', { name: /Step 1: Person/ }).click();
    await page.getByTestId('collection-filter').getByText('Black History', { exact: true }).click();
    await page.getByTestId('person-search').fill('Mamie');
    await page.getByTestId('person-option-mamie-till-mobley').getByRole('radio').check();
    await expect(page).not.toHaveURL(new RegExp(EDGAR_QUOTE));
    // No stale quote: either nothing is printed yet, or only one of Mamie Till-Mobley's own quotes.
    await expect(page.getByTestId('print-area')).not.toContainText('shining light');
    await page.getByRole('button', { name: /^Next/ }).click();
    await expect(page.getByTestId(`quote-option-${EDGAR_QUOTE}`)).toHaveCount(0);
    await expect(page.locator('[data-testid^="quote-option-"]').first()).toBeVisible();
    for (const id of await page.locator('[data-testid^="quote-option-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))) {
      expect(id).toMatch(/^quote-option-mamie-till-mobley-/);
    }
    await expect(page.locator('[data-testid^="quote-option-"] input:checked')).toHaveCount(0);
    await page.getByTestId('preview-view-sleeves').click();
    await expect(page.getByTestId('sleeve-wearer-right')).toHaveCount(0);
    await expect(page.getByTestId('sleeve-wearer-left')).toHaveCount(0);
  });

  test('can be completed with the keyboard alone', async ({ page }) => {
    await freshDesignPage(page);
    await page.getByTestId('person-search').focus();
    await page.keyboard.type('Edgar Amos');
    // Past the collection filter and "Clear search" to the result list.
    await tabTo(page, page.getByTestId(`person-option-${EDGAR}`).getByRole('radio'));
    await page.keyboard.press('Space');
    await expect(page.getByTestId(`person-option-${EDGAR}`).getByRole('radio')).toBeChecked();

    await next(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name: /Choose a quote/ })).toBeFocused();
    const quoteRadio = page.getByTestId(`quote-option-${EDGAR_QUOTE}`).getByRole('radio');
    await tabTo(page, quoteRadio);
    await page.keyboard.press('Space');
    await expect(quoteRadio).toBeChecked();

    await next(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name: /Pick a color and size/ })).toBeFocused();
    // Color group: the checked swatch takes focus; arrows move the choice.
    await tabTo(page, page.getByTestId('garment-option-royal-purple').getByRole('radio'));
    await page.keyboard.press('ArrowRight');
    const afterArrow = page.locator('[data-testid^="garment-option-"] input:checked');
    await expect(afterArrow).toHaveCount(1);
    await expect(afterArrow).not.toHaveValue('royal-purple');
    // The newly focused option still shows a focus ring (Safari does not match :focus-visible after arrow keys).
    await expect(page.locator('[data-testid^="garment-option-"] input:focus + label')).toHaveCSS('outline-style', 'solid');
    // Size group: nothing is chosen yet, so Tab lands on the first size.
    await tabTo(page, page.getByTestId('size-option-S').getByRole('radio'));
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('size-option-M').getByRole('radio')).toBeChecked();
    await expect(page.getByTestId('size-option-M').locator('label')).toHaveCSS('outline-style', 'solid');

    await page.getByTestId('save-design').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('save-status')).toHaveText('Design saved');
  });
});

test.describe('customizer accessibility', () => {
  const scan = async (page: Page) => {
    // Let color transitions settle so contrast is measured on final colors, and let the
    // smooth scroll after "Next" finish so every target is measured where it stays.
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
    const results = await new AxeBuilder({ page })
      .include('[data-testid="customizer"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  };

  test('has no axe violations on any step', async ({ page }) => {
    await freshDesignPage(page);
    await scan(page);
    await page.getByTestId(`person-option-${EDGAR}`).getByRole('radio').check();
    await next(page).click();
    await expect(page.getByRole('heading', { level: 2, name: /Choose a quote/ })).toBeFocused();
    await scan(page);
    await page.getByTestId(`quote-option-${EDGAR_QUOTE}`).getByRole('radio').check();
    await next(page).click();
    await expect(page.getByRole('heading', { level: 2, name: /Pick a color and size/ })).toBeFocused();
    await page.getByTestId('size-option-L').click();
    await page.getByTestId('design-summary').locator('summary').click();
    await scan(page);
    // Phones and tablets: the full preview, too.
    const fullPreview = page.getByRole('button', { name: 'Full preview' });
    if (await fullPreview.isVisible()) {
      await fullPreview.click();
      await expect(page.getByRole('button', { name: 'Smaller preview' })).toBeVisible();
      await scan(page);
    }
  });

  test('has no axe violations on the saved designs page', async ({ page }) => {
    await freshDesignPage(page, `?person=${EDGAR}&quote=${EDGAR_QUOTE}&size=L`);
    await page.getByTestId('save-design').click();
    await expect(page.getByTestId('save-status')).toHaveText('Design saved');
    await page.goto('/saved');
    // The saved page loads on demand; scan it once it is on screen.
    await expect(page.getByTestId('saved-list')).toBeVisible();
    await page.waitForTimeout(300);
    const results = await new AxeBuilder({ page })
      .include('.sv-page')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});

test.describe('customizer on a small phone', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('never scrolls sideways and keeps touch targets at least 44px', async ({ page }) => {
    await freshDesignPage(page, `?person=${EDGAR}&quote=${EDGAR_QUOTE}`);
    for (const step of ['customize', 'quote', 'person'] as const) {
      if (step !== 'customize') {
        await page.getByRole('button', { name: new RegExp(`Step ${step === 'quote' ? 2 : 1}:`) }).click();
      }
      await expect(page.getByTestId(`step-${step}`)).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `horizontal overflow on ${step}`).toBeLessThanOrEqual(0);

      const small = await page.evaluate(() => {
        const root = document.querySelector('[data-testid="customizer"]')!;
        const targets = root.querySelectorAll<HTMLElement>(
          'button, select, input[type="search"], a[href], .cz-person__label, .cz-quote__label, .cz-swatch__label, .cz-size__label, .cz-segmented__option span',
        );
        return Array.from(targets)
          .filter((el) => !el.closest('[data-testid="preview"]') && el.getClientRects().length > 0)
          .map((el) => ({ el, box: el.getBoundingClientRect() }))
          .filter(({ box }) => box.height < 44 || box.width < 44)
          .map(({ el, box }) => `${el.tagName.toLowerCase()}.${el.className} "${el.textContent?.trim().slice(0, 30)}" ${Math.round(box.width)}x${Math.round(box.height)}`);
      });
      expect(small, `small targets on ${step}`).toEqual([]);
    }
  });

  test('keeps the action bar on screen from the first view', async ({ page }) => {
    await freshDesignPage(page);
    const bar = page.locator('.cz-actionbar');
    await expect(bar).toBeInViewport();
    await expect(next(page)).toBeInViewport();
  });
});

/** Where an element is on screen, and the band left visible between a pinned preview and the action bar. */
async function visibility(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel)!;
    const box = el.getBoundingClientRect();
    const preview = document.querySelector('.cz-preview')!;
    const pinned = window.innerWidth < 1024 && getComputedStyle(preview).position === 'sticky';
    const bandTop = pinned ? Math.max(0, preview.getBoundingClientRect().bottom) : 0;
    const bandBottom = Math.min(window.innerHeight, document.querySelector('.cz-actionbar')!.getBoundingClientRect().top);
    return { top: box.top, bottom: box.bottom, left: box.left, right: box.right, bandTop, bandBottom, width: window.innerWidth };
  }, selector);
}

test.describe('customizer on phones', () => {
  for (const width of [320, 360]) {
    test(`keeps Next on screen for a long name at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await freshDesignPage(page, '?person=bessie-mae-downey-rhoades-martin');
      await page.getByRole('button', { name: /Step 1: Person/ }).click();
      await expect(page.locator('.cz-actionbar__hint')).toContainText('Bessie Mae Downey Rhoades Martin');
      const next = await visibility(page, '.cz-actionbar__next');
      expect(next.right).toBeLessThanOrEqual(next.width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  }

  for (const size of [
    { width: 320, height: 568 },
    { width: 393, height: 659 },
  ]) {
    test(`shows the whole shirt above the action bar when a design opens at ${size.width}x${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      // As from "Customize this shirt" on a product page.
      await freshDesignPage(page, '?person=frederick-douglass&color=washed-black');
      await expect(page.getByTestId('print-portrait')).toBeVisible();
      const shirt = await visibility(page, '[data-testid="shirt-front"]');
      expect(shirt.top).toBeGreaterThanOrEqual(0);
      expect(shirt.bottom).toBeLessThanOrEqual(shirt.bandBottom);
    });
  }

  test('keeps the shirt in view while choosing a quote and a color', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 });
    await freshDesignPage(page, `?person=${EDGAR}`);
    await expect(page.getByTestId('step-quote')).toBeVisible();
    await page.getByTestId('quote-option-edgar-amos-love-lose-the-ideals').getByRole('radio').check();
    let shirt = await visibility(page, '[data-testid="shirt-front"]');
    expect(shirt.top).toBeGreaterThanOrEqual(0);
    expect(shirt.bottom).toBeLessThan(shirt.bandBottom);
    await expect(page.getByTestId('print-quote')).toContainText('ideals');

    await next(page).click();
    await page.getByTestId('garment-option-sand').click();
    shirt = await visibility(page, '[data-testid="shirt-front"]');
    expect(shirt.top).toBeGreaterThanOrEqual(0);
    expect(shirt.bottom).toBeLessThan(shirt.bandBottom);
    await expect(page.getByTestId('shirt-front')).toHaveAttribute('data-garment', 'sand');

    // The full preview shows everything, and choosing again returns to the compact one.
    await page.getByRole('button', { name: 'Full preview' }).click();
    await expect(page.getByRole('button', { name: 'Smaller preview' })).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('style-reference')).toBeVisible();
    await page.getByTestId('size-option-L').click();
    await expect(page.getByRole('button', { name: 'Full preview' })).toHaveAttribute('aria-expanded', 'false');
  });

  test('keeps the focused person in view after Space and arrow keys', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 659 });
    await freshDesignPage(page);
    await page.getByTestId('person-search').focus();
    const firstRadio = page.locator('[data-testid^="person-option-"] input').first();
    await tabTo(page, firstRadio);
    await page.keyboard.press('Space');
    await expect(firstRadio).toBeChecked();
    for (let i = 0; i <= 6; i += 1) {
      const box = await visibility(page, '[data-testid^="person-option-"]:has(input:focus)');
      expect(box.top, `option after ${i} arrow presses`).toBeGreaterThanOrEqual(box.bandTop);
      expect(box.bottom, `option after ${i} arrow presses`).toBeLessThanOrEqual(box.bandBottom);
      await page.keyboard.press('ArrowDown');
    }
  });

  test('wraps quote context inside its card', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 839 });
    await freshDesignPage(page, '?person=nelson-mandela');
    const summaries = page.locator('.cz-quote__context summary');
    for (let i = 0; i < (await summaries.count()); i += 1) await summaries.nth(i).click();
    const edges = await page.evaluate(() => ({
      controls: document.querySelector('.cz-controls')!.getBoundingClientRect().right,
      cards: Math.max(...[...document.querySelectorAll('.cz-quote')].map((c) => c.getBoundingClientRect().right)),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }));
    expect(edges.cards).toBeLessThanOrEqual(edges.controls + 1);
    expect(edges.overflow).toBeLessThanOrEqual(0);
  });
});
