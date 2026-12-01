/**
 * Site pages end to end in a real browser: home, collections, person pages,
 * about, not found, the header and mobile menu, keyboard focus, images,
 * accessibility, phone layout, scroll positions and on-demand page code.
 * Uses relative URLs, so it runs against whatever baseURL the Playwright config provides.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const SITE_PAGES = [
  '/',
  '/collections/black-history',
  '/collections/divine-nine',
  '/people/edgar-amos-love',
  '/people/mary-lou-allison-gardner-little',
  '/people/mamie-till-mobley',
  '/people/eugene-kinckle-jones',
  '/people/nelson-mandela',
  '/about',
  '/no-such-page',
  '/people/no-such-person',
];

/** Person pages whose quote context holds long web addresses (they once ran off phone screens). */
const LONG_CONTEXT_PEOPLE = [
  'james-baldwin',
  'ida-b-wells',
  'fannie-lou-hamer',
  'fred-hampton',
  'rosa-parks',
  'marcus-garvey',
  'nelson-mandela',
];

const ALL_PEOPLE = (
  JSON.parse(readFileSync(new URL('../../src/data/catalog/people.json', import.meta.url), 'utf8')) as { id: string }[]
).map((p) => p.id);

const phoneWidth = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1088;
const isWebKit = (page: Page) => page.context().browser()?.browserType().name() === 'webkit';

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

/**
 * Elements in #main that reach past its edges. The page clips sideways overflow, so this is
 * content that would be cut off without any scroll bar. An ancestor inside #main that crops its
 * own content on purpose (an image frame) counts as the edge, and shapes inside an SVG are left
 * out because their geometry boxes ignore clip paths.
 */
async function contentOutsideMain(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const main = document.querySelector('#main')!;
    const edge = main.getBoundingClientRect();
    const outside: string[] = [];
    for (const el of main.querySelectorAll<HTMLElement | SVGElement>('*')) {
      if ((el as SVGElement).ownerSVGElement) continue;
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      let left = box.left;
      let right = box.right;
      for (let a = el.parentElement; a && a !== main; a = a.parentElement) {
        if (getComputedStyle(a).overflowX !== 'visible') {
          const crop = a.getBoundingClientRect();
          left = Math.max(left, crop.left);
          right = Math.min(right, crop.right);
        }
      }
      if (right > left && (right > edge.right + 0.5 || left < edge.left - 0.5)) {
        outside.push(`${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '').split(' ')[0]}`);
      }
    }
    return outside;
  });
}

/** Presses Tab (Option+Tab in Safari, which otherwise skips links) until the target has focus. */
async function tabTo(page: Page, target: Locator, max = 60) {
  const key = isWebKit(page) ? 'Alt+Tab' : 'Tab';
  for (let i = 0; i < max; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

test.describe('site pages', () => {
  test('home leads with the headline, the Heritage Six collage and both collections', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('Just Vintage, Not Forgotten');
    const hero = page.getByTestId('home-hero');
    await expect(hero.getByRole('heading', { level: 1 })).toHaveText('Their words still speak.');
    const collage = hero.locator('img').first();
    await expect(collage).toHaveAttribute('srcset', /heritage-six-480\.webp/);
    await expect.poll(() => collage.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(page.getByTestId('collection-card-black-history')).toBeVisible();
    await expect(page.getByTestId('collection-card-divine-nine')).toBeVisible();

    await hero.getByRole('link', { name: /design your shirt/i }).click();
    await expect(page).toHaveURL(/\/design$/);
    await expect(page.getByTestId('customizer')).toBeVisible();
    await expect(page).toHaveTitle('Design your shirt · Just Vintage, Not Forgotten');
  });

  test('on phones the Heritage Six collage starts in the first screen, after the main button', async ({ page }) => {
    test.skip(!phoneWidth(page) || (page.viewportSize()?.width ?? 0) >= 768, 'Phones only.');
    await page.goto('/');
    const hero = page.getByTestId('home-hero');
    const art = await hero.locator('figure').boundingBox();
    const design = await hero.getByRole('link', { name: /design your shirt/i }).boundingBox();
    const viewport = page.viewportSize()!;
    expect(art!.y).toBeLessThan(viewport.height - 120);
    expect(design!.y + design!.height).toBeLessThanOrEqual(art!.y);
  });

  test('collection cards are one column on phones and side by side on wide screens', async ({ page }) => {
    await page.goto('/');
    const a = await page.getByTestId('collection-card-black-history').boundingBox();
    const b = await page.getByTestId('collection-card-divine-nine').boundingBox();
    expect(a && b).toBeTruthy();
    if ((page.viewportSize()?.width ?? 0) < 768) expect(b!.y).toBeGreaterThan(a!.y + a!.height - 1);
    else expect(Math.abs(b!.y - a!.y)).toBeLessThan(2);
  });

  test('collection cards show a focus ring when reached by keyboard', async ({ page }) => {
    await page.goto('/');
    const cards = page.locator('.collection-cards');
    await cards.scrollIntoViewIfNeeded();
    // Both card images finish loading first, so only the focus ring can change between the two captures.
    await expect
      .poll(() =>
        cards.evaluate((el) => [...el.querySelectorAll('img')].every((img) => img.complete && img.naturalWidth > 0)),
      )
      .toBe(true);
    for (const testId of ['collection-card-black-history', 'collection-card-divine-nine']) {
      const link = page.getByTestId(testId).locator('.collection-card__link');
      await page.getByTestId(testId).scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const before = await cards.screenshot({ animations: 'disabled' });
      await tabTo(page, link);
      await expect(link).toBeFocused();
      const after = await cards.screenshot({ animations: 'disabled' });
      expect(after.equals(before), `${testId} looks the same with keyboard focus`).toBe(false);
    }
  });

  test('Black History Collection shows the approved collages with linked people', async ({ page }) => {
    await page.goto('/collections/black-history');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Black History Collection');
    const heritage = page.getByRole('region', { name: 'Heritage Six' });
    await expect(heritage.getByRole('link', { name: 'James Baldwin' })).toHaveAttribute('href', '/people/james-baldwin');
    await page.getByRole('region', { name: 'Speaking Out' }).getByRole('link', { name: 'Mamie Till-Mobley' }).click();
    await expect(page).toHaveURL(/\/people\/mamie-till-mobley$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mamie Till-Mobley');
    // A new page starts at the top, with focus at the start of the content.
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator('#main')).toBeFocused();
  });

  test('Divine Nine Founders leads with Omega Psi Phi and jump links reach each organization', async ({ page }) => {
    await page.goto('/collections/divine-nine');
    const collageTitles = page.locator('.collage-section h2');
    await expect(collageTitles.first()).toHaveText('Omega Psi Phi Founders');
    await expect(page.locator('.org-block')).toHaveCount(9);

    await page.locator('.org-jump').getByRole('link', { name: /Sigma Gamma Rho/ }).click();
    await expect(page).toHaveURL(/#org-sigma-gamma-rho$/);
    const block = page.locator('#org-sigma-gamma-rho');
    await expect(block).toBeFocused();
    await expect(block).toBeInViewport();
    await expect(block.getByText('ΣΓΡ').first()).toBeVisible();
  });

  test('each organization takes a full row, so no block leaves a hole beside another', async ({ page }) => {
    await page.goto('/collections/divine-nine');
    const list = await page.locator('.org-list').boundingBox();
    const blocks = page.locator('.org-block');
    await expect(blocks).toHaveCount(9);
    for (const box of await blocks.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))) {
      expect(Math.abs(box.x - list!.x)).toBeLessThan(1);
      expect(Math.abs(box.width - list!.width)).toBeLessThan(1);
    }
  });

  test('a founder page shows the quote, its source, and the sleeve marks from the wearer’s view', async ({ page }) => {
    await page.goto('/people/edgar-amos-love');
    await expect(page).toHaveTitle('Edgar Amos Love · Just Vintage, Not Forgotten');
    const quote = page.locator('.quote-item').first();
    await expect(quote).toContainText('Personal quote');
    await expect(quote).toContainText('I want Omega to be a shining light among all the fraternities among us.');
    await expect(quote.getByRole('link', { name: /Source|Omega Psi Phi/ }).first()).toHaveAttribute('href', /^https:\/\//);

    const details = page.getByRole('region', { name: 'Sleeves and inside collar' });
    await expect(details.getByTestId('preview-view-sleeves')).toHaveAttribute('aria-selected', 'true');
    await expect(details.getByTestId('sleeve-wearer-right')).toHaveText('1911');
    await expect(details.getByTestId('sleeve-wearer-left')).toHaveText('ΩΨΦ');
    // Facing the shirt, the wearer's right sleeve (the year) is on the screen left.
    const right = await details.getByTestId('sleeve-wearer-right').boundingBox();
    const left = await details.getByTestId('sleeve-wearer-left').boundingBox();
    expect(right!.x).toBeLessThan(left!.x);
    await details.getByTestId('preview-view-collar').click();
    await expect(details.getByTestId('collar-line-1')).toHaveText('JUST VINTAGE');
    await expect(details.getByTestId('collar-line-2')).toHaveText('NOT FORGOTTEN');

    await page.getByRole('link', { name: /customize this shirt/i }).click();
    await expect(page).toHaveURL(/\/design\?.*person=edgar-amos-love/);
    await expect(page).toHaveURL(/quote=edgar-amos-love-shining-light/);
    // No color in the link: the approved color is the starting point, not the shopper's pick.
    expect(new URL(page.url()).searchParams.has('color')).toBe(false);
    await expect(page.getByTestId('print-quote')).toContainText('shining light');
  });

  test('a founder without a mockup leads with the live shirt printing the labeled motto', async ({ page }) => {
    await page.goto('/people/eugene-kinckle-jones');
    const hero = page.getByTestId('person-hero-preview');
    await expect(hero.getByTestId('print-quote')).toHaveText('First of All, Servants of All, We Shall Transcend All');
    await expect(hero.getByTestId('print-label')).toHaveText(/Alpha Phi Alpha motto/i);
    await expect(hero.getByTestId('print-attribution')).toHaveText('Honoring founder Eugene Kinckle Jones');
    await expect(hero.getByTestId('sleeve-wearer-right')).toHaveText('1906');
    await expect(page.getByTestId('print-placeholder')).toHaveCount(0);
    await expect(page.getByText(/^Live preview in Washed Black/)).toBeVisible();
    await expect(page.getByRole('link', { name: /customize this shirt/i })).toHaveAttribute(
      'href',
      '/design?person=eugene-kinckle-jones&quote=alpha-phi-alpha-motto',
    );
  });

  test('a mockup that prints different words says so under the image', async ({ page }) => {
    await page.goto('/people/fred-hampton');
    const note = page.locator('.person-hero__figure').getByTestId('mockup-note');
    await expect(note).toBeVisible();
    await expect(note).toContainText('earlier wording');
    await expect(page.getByText('On the approved design', { exact: true })).toHaveCount(0);
    await expect(page.locator('.quote-item').first()).toContainText('Documented version of the approved design’s line');
  });

  test('person pages with long source addresses fit the screen', async ({ page }) => {
    for (const id of LONG_CONTEXT_PEOPLE) {
      await page.goto(`/people/${id}`);
      await expect(page.locator('#main h1')).toBeVisible();
      expect(await horizontalOverflow(page), id).toBeLessThanOrEqual(0);
      expect(await contentOutsideMain(page), id).toEqual([]);
    }
  });

  test('every person page fits a 320px screen with nothing cut off', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome', 'One full sweep is enough; the other projects check the risky pages.');
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 320, height: 640 });
    const problems: string[] = [];
    for (const id of ALL_PEOPLE) {
      await page.goto(`/people/${id}`);
      await expect(page.locator('#main h1')).toBeVisible();
      const outside = await contentOutsideMain(page);
      const overflow = await horizontalOverflow(page);
      if (outside.length > 0 || overflow > 0) problems.push(`${id}: ${overflow}px, ${outside.slice(0, 3).join(', ')}`);
    }
    expect(problems).toEqual([]);
  });

  test('a slogan is labeled as the organization’s and never as the founder’s words', async ({ page }) => {
    await page.goto('/people/mary-lou-allison-gardner-little');
    await expect(page.getByRole('heading', { name: 'Organization slogan (not a personal quote)' })).toBeVisible();
    const slogan = page.locator('.quote-item--slogan');
    await expect(slogan).toContainText('Sigma Gamma Rho slogan');
    await expect(slogan).toContainText('Greater Service, Greater Progress');
    await expect(slogan).toContainText('Honoring founder Mary Lou Allison Gardner Little');
    await expect(slogan).not.toContainText('Personal quote');
  });

  test('unknown people and pages get a friendly not found message', async ({ page }) => {
    await page.goto('/people/no-such-person');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We could not find that person.');
    await page.goto('/no-such-page');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We could not find that page.');
    await expect(page).toHaveTitle('Page not found · Just Vintage, Not Forgotten');
  });

  test('the header shows the saved design count from this browser', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => {
      const now = new Date().toISOString();
      window.localStorage.setItem(
        'jvnf.v1.savedDesigns',
        JSON.stringify([
          {
            id: 'e2e-site-1',
            schemaVersion: 1,
            personId: 'edgar-amos-love',
            quoteId: 'edgar-amos-love-shining-light',
            garmentId: 'royal-purple',
            size: 'XL',
            createdAt: now,
            updatedAt: now,
          },
        ]),
      );
    });
    await page.reload();
    await expect(page.getByRole('link', { name: 'Saved, 1 design' }).first()).toBeVisible();
    await page.evaluate(() => window.localStorage.clear());
  });

  test('keyboard users can skip to the content', async ({ page, browserName }) => {
    await page.goto('/about');
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    const skip = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main')).toBeFocused();
  });

  test('link previews have an image with its size and description', async ({ page }) => {
    await page.goto('/');
    const meta = (property: string) => page.locator(`meta[property="${property}"]`);
    await expect(meta('og:image')).toHaveAttribute('content', /\/og-image\.jpg$/);
    await expect(meta('og:image:width')).toHaveAttribute('content', '1200');
    await expect(meta('og:image:height')).toHaveAttribute('content', '630');
    await expect(meta('og:image:alt')).toHaveAttribute(
      'content',
      'Just Vintage, Not Forgotten wordmark and the line Their words still speak., beside two shirts from the Heritage Six collection',
    );
    await expect(meta('og:url')).toHaveAttribute('content', /\/$/);
    // The build fills in the site address; a placeholder must never reach the page.
    expect(await page.content()).not.toContain('%VITE_');
  });

  test('the footer rule lines up with the footer content', async ({ page }) => {
    await page.goto('/about');
    const legal = page.locator('.site-footer__legal');
    const rule = await legal.boundingBox();
    const text = await legal.locator('p').boundingBox();
    expect(Math.abs(rule!.x - text!.x)).toBeLessThan(1);
    expect(Math.abs(rule!.x + rule!.width - (text!.x + text!.width))).toBeLessThan(1);
  });
});

test.describe('history and scrolling', () => {
  test('a fresh page load never inherits another page’s scroll position', async ({ page }) => {
    await page.goto('/about');
    await expect(page.locator('#main h1')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 800));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(400);
    await page.goto('/collections/black-history');
    await expect(page.locator('#main h1')).toBeVisible();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('Design your shirt on the customizer does not add a history entry', async ({ page }) => {
    await page.goto('/people/edgar-amos-love');
    await page.getByRole('link', { name: /customize this shirt/i }).click();
    await expect(page.getByTestId('customizer')).toBeVisible();
    const designUrl = page.url();
    const length = await page.evaluate(() => history.length);
    if (phoneWidth(page)) {
      await page.getByRole('button', { name: 'Menu' }).click();
      await page.locator('.site-menu').getByRole('link', { name: 'Design your shirt' }).click();
    } else {
      await page.locator('.site-header__cta').click();
    }
    await expect.poll(() => page.url()).toBe(designUrl);
    expect(await page.evaluate(() => history.length)).toBe(length);
    // One Back press returns to the person page.
    await page.goBack();
    await expect(page).toHaveURL(/\/people\/edgar-amos-love$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Edgar Amos Love');
  });
});

test.describe('on-demand page code', () => {
  test('the home page does not download the customizer or person page code until needed', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('home-hero')).toBeVisible();
    const loaded = () =>
      page.evaluate(() => performance.getEntriesByType('resource').map((entry) => entry.name).join('\n'));
    expect(await loaded()).not.toMatch(/DesignPage|PersonPage|SavedPage/);
    await page.getByTestId('home-hero').getByRole('link', { name: /design your shirt/i }).click();
    await expect(page.getByTestId('customizer')).toBeVisible();
    expect(await loaded()).toMatch(/DesignPage/);
  });
});

test.describe('mobile menu', () => {
  test('opens and closes with the button, Escape and navigation', async ({ page }) => {
    test.skip(!phoneWidth(page), 'The menu button only shows below the desktop breakpoint.');
    await page.goto('/collections/black-history');
    const toggle = page.getByRole('button', { name: 'Menu' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const panel = page.locator('.site-menu');
    await expect(panel.getByRole('link', { name: 'Divine Nine Founders' })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
    await expect(panel).toBeHidden();

    await toggle.click();
    await panel.getByRole('link', { name: 'About' }).click();
    await expect(page).toHaveURL(/\/about$/);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(panel).toBeHidden();
  });
});

test.describe('layout and accessibility', () => {
  for (const path of SITE_PAGES) {
    test(`${path} has no horizontal scrolling and no serious accessibility issues`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('#main h1')).toBeVisible();
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
      expect(await contentOutsideMain(page)).toEqual([]);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  }

  test('works at 320px wide with 44px touch targets in the header', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    for (const path of ['/', '/collections/divine-nine', '/people/edgar-amos-love', '/people/nelson-mandela']) {
      await page.goto(path);
      await expect(page.locator('#main h1')).toBeVisible();
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
      expect(await contentOutsideMain(page), path).toEqual([]);
    }
    for (const target of [
      page.locator('.site-brand'),
      page.getByRole('link', { name: /^Saved/ }).first(),
      page.getByRole('button', { name: 'Menu' }),
    ]) {
      const box = await target.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.width).toBeGreaterThanOrEqual(44);
    }
  });
});
