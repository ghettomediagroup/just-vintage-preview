/**
 * Production spec: every printed detail comes from the order snapshot. A Divine Nine slogan item
 * (sleeves, slogan label, portrait masks), a Black History item (plain sleeves), designs that no
 * longer match the catalog, and the print sheet with its three views.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { api } from '../../src/lib/api';
import { designFromSnapshot, itemCollectionLine, OrderItemCard } from '../../src/features/admin/ProductionSpec';
import { parseIds } from '../../src/features/admin/PrintPage';
import { BLACK_HISTORY_ITEM, OMEGA_ITEM, SETTINGS, SLOGAN_ITEM, STATS, makeOrder, renderAdmin } from './admin-test-utils';

vi.mock('../../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/api')>();
  const admin = Object.fromEntries(Object.keys(actual.api.admin).map((key) => [key, vi.fn()])) as unknown as typeof actual.api.admin;
  return { ...actual, ADMIN_ON_THIS_ORIGIN: true, api: { ...actual.api, admin } };
});

const admin = vi.mocked(api.admin);

beforeEach(() => {
  vi.resetAllMocks();
  admin.session.mockResolvedValue({ signedIn: true });
  admin.stats.mockResolvedValue(STATS);
  admin.settings.mockResolvedValue(SETTINGS);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const cell = (root: HTMLElement, label: string | RegExp) => {
  const header = within(root).getByRole('rowheader', { name: label });
  return header.closest('tr')!.querySelector('td')!;
};

describe('Divine Nine item with sleeves and a slogan', () => {
  it('prints the slogan with its label, the founder line, both sleeves and the portrait masks', () => {
    render(<OrderItemCard item={SLOGAN_ITEM} index={0} count={2} />);
    const card = screen.getByTestId('order-item-0');
    expect(within(card).getByRole('heading', { name: 'Mary Lou Allison Gardner Little' })).toBeInTheDocument();
    expect(card).toHaveTextContent('Item 1 of 2 · Divine Nine Founders · Sigma Gamma Rho · ΣΓΡ · founded 1922');
    expect(card).toHaveTextContent('1 × $34.00 = $34.00');

    const spec = within(card).getByRole('table', { name: /Print spec, item 1 of 2/ });
    expect(cell(spec, 'Quantity')).toHaveTextContent('1');
    expect(cell(spec, 'Size')).toHaveTextContent('M');
    expect(cell(spec, 'Shirt color')).toHaveTextContent('Royal Blue #17318C');
    // Exactly as printed: no added quotation marks.
    expect(cell(spec, 'Quote, exactly as printed').textContent).toBe('Greater Service, Greater Progress');
    expect(cell(spec, 'Slogan label')).toHaveTextContent('Sigma Gamma Rho slogan');
    expect(cell(spec, 'Slogan label')).toHaveTextContent('not a personal quote');
    expect(cell(spec, 'Attribution line').textContent).toBe('Honoring founder Mary Lou Allison Gardner Little');
    expect(cell(spec, 'Print ink')).toHaveTextContent('Gold #E6B95E');
    const portrait = cell(spec, 'Portrait');
    expect(portrait).toHaveTextContent('Pure White #F6F4EF');
    expect(within(portrait).getByRole('link', { name: /Light ink mask \(use this one\)/ })).toHaveAttribute(
      'href',
      '/portraits/mary-lou-allison-gardner-little-light.webp',
    );
    expect(within(portrait).getByRole('link', { name: /^Dark ink mask/ })).toHaveAttribute('href', '/portraits/mary-lou-allison-gardner-little-dark.webp');
    expect(within(portrait).getByRole('link', { name: /^Dark ink mask/ })).not.toHaveTextContent('use this one');
    expect(cell(spec, "Wearer's right sleeve")).toHaveTextContent('1922Founding year');
    expect(cell(spec, "Wearer's left sleeve")).toHaveTextContent('ΣΓΡGreek letters');
    expect(within(spec).queryByRole('rowheader', { name: 'Sleeves' })).not.toBeInTheDocument();
    expect(Array.from(cell(spec, 'Inside collar').querySelectorAll('span span')).map((s) => s.textContent)).toEqual([
      'JUST VINTAGE',
      'NOT FORGOTTEN',
      'M',
    ]);
    expect(within(cell(spec, 'Quote source')).getByRole('link')).toHaveAttribute('href', 'https://sgrho1922.org/');

    // The thumbnail is rebuilt from the snapshot ids, sleeve marks included.
    const shirt = within(card).getByTestId('shirt-front');
    expect(shirt).toHaveAttribute('data-garment', 'royal-blue');
    expect(within(card).getByTestId('sleeve-wearer-right')).toHaveTextContent('1922');
    expect(within(card).getByTestId('sleeve-wearer-left')).toHaveTextContent('ΣΓΡ');
    expect(within(card).getByTestId('print-label')).toHaveTextContent('Sigma Gamma Rho slogan');
    expect(within(card).queryByTestId('catalog-changed')).not.toBeInTheDocument();
  });

  it('a type-only design says so in the portrait row', () => {
    render(<OrderItemCard item={OMEGA_ITEM} index={1} count={2} />);
    const spec = screen.getByTestId('production-spec');
    expect(cell(spec, 'Portrait')).toHaveTextContent('No portrait (type only)');
    expect(cell(spec, "Wearer's right sleeve")).toHaveTextContent('1911');
    expect(cell(spec, "Wearer's left sleeve")).toHaveTextContent('ΩΨΦ');
    expect(within(spec).queryByRole('rowheader', { name: 'Slogan label' })).not.toBeInTheDocument();
    expect(cell(spec, 'Attribution line').textContent).toBe('Edgar Amos Love');
  });
});

describe('Black History item', () => {
  it('has plain sleeves and no sleeve marks on the drawing', () => {
    render(<OrderItemCard item={BLACK_HISTORY_ITEM} index={0} count={1} />);
    const card = screen.getByTestId('order-item-0');
    expect(itemCollectionLine(BLACK_HISTORY_ITEM)).toBe('Black History Collection');
    expect(card).toHaveTextContent('2 × $34.00 = $68.00');
    const spec = within(card).getByTestId('production-spec');
    expect(cell(spec, 'Quantity')).toHaveTextContent('2');
    expect(cell(spec, 'Sleeves')).toHaveTextContent('Plain sleeves');
    expect(within(spec).queryByRole('rowheader', { name: "Wearer's right sleeve" })).not.toBeInTheDocument();
    expect(within(spec).queryByRole('rowheader', { name: 'Slogan label' })).not.toBeInTheDocument();
    expect(cell(spec, 'Quote, exactly as printed').textContent).toBe('Power concedes nothing without a demand.');
    expect(cell(spec, 'Print ink')).toHaveTextContent('Vintage Cream #EFE3CA');
    expect(within(cell(spec, 'Portrait')).getByRole('link', { name: /Light ink mask \(use this one\)/ })).toBeInTheDocument();
    expect(within(card).queryByTestId('sleeve-wearer-right')).not.toBeInTheDocument();
    expect(within(card).queryByTestId('sleeve-wearer-left')).not.toBeInTheDocument();
  });
});

describe('when the catalog has changed', () => {
  it('a design that no longer resolves shows the snapshot text without a drawing', () => {
    const gone = { ...SLOGAN_ITEM, personId: 'no-such-person', personName: 'Retired Person' };
    expect(designFromSnapshot(gone).design).toBeNull();
    render(<OrderItemCard item={gone} index={0} count={1} />);
    expect(screen.getByTestId('no-preview')).toHaveTextContent('no longer in the catalog');
    expect(screen.queryByTestId('shirt-front')).not.toBeInTheDocument();
    expect(screen.getByTestId('spec-quote')).toHaveTextContent('Greater Service, Greater Progress');
    expect(screen.getByTestId('spec-sleeve-left')).toHaveTextContent('ΣΓΡ');
  });

  it('an edited quote or ink keeps the drawing but says to print from the spec', () => {
    const edited = { ...BLACK_HISTORY_ITEM, quoteText: 'Power concedes nothing without a demand. It never did and it never will.' };
    expect(designFromSnapshot(edited).changed).toBe(true);
    expect(designFromSnapshot(BLACK_HISTORY_ITEM).changed).toBe(false);
    render(<OrderItemCard item={edited} index={0} count={1} />);
    expect(screen.getByTestId('catalog-changed')).toHaveTextContent('Print from the spec');
    expect(screen.getByTestId('spec-quote')).toHaveTextContent('It never did and it never will.');
  });

  it('a garment no longer offered does not fall back to another color', () => {
    expect(designFromSnapshot({ ...BLACK_HISTORY_ITEM, garmentId: 'royal-blue' }).design).toBeNull();
  });
});

describe('production sheet', () => {
  it('parses the order list from the address', () => {
    expect(parseIds('JV-AAAAAA, JV-BBBBBB,,JV-AAAAAA')).toEqual(['JV-AAAAAA', 'JV-BBBBBB']);
    expect(parseIds(null)).toEqual([]);
  });

  it('shows the order id, ship-to and front, sleeve and collar drawings, then opens the print dialog', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    const orders = {
      'JV-SHEET2': makeOrder({ id: 'JV-SHEET2', items: [SLOGAN_ITEM, BLACK_HISTORY_ITEM], notes: 'Gift wrap.' }),
      'JV-SHEET3': makeOrder({ id: 'JV-SHEET3', items: [OMEGA_ITEM] }),
    };
    admin.order.mockImplementation(async (id) => orders[id as keyof typeof orders]);
    const { router } = renderAdmin('/admin/print?ids=JV-SHEET2,JV-SHEET3&auto=1');

    const sheet = await screen.findByTestId('sheet-JV-SHEET2');
    expect(within(sheet).getByRole('heading', { level: 2, name: 'JV-SHEET2' })).toBeInTheDocument();
    expect(sheet).toHaveTextContent('Springfield, IL 62701');
    expect(sheet).toHaveTextContent('Note from the customer: Gift wrap.');
    const items = within(sheet).getAllByTestId('sheet-item');
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(within(item).getByTestId('shirt-preview-front')).toBeInTheDocument();
      expect(within(item).getByTestId('shirt-preview-sleeves')).toBeInTheDocument();
      expect(within(item).getByTestId('shirt-preview-collar')).toBeInTheDocument();
    }
    expect(items[0]).toHaveTextContent('JV-SHEET2 · Item 1 of 2');
    expect(within(items[0]!).getAllByTestId('sleeve-wearer-left')[0]).toHaveTextContent('ΣΓΡ');
    expect(within(items[1]!).getByText('Black History designs have plain sleeves.')).toBeInTheDocument();
    expect(within(items[1]!).getByTestId('collar-size')).toHaveTextContent('L');
    expect(screen.getByTestId('sheet-JV-SHEET3')).toBeInTheDocument();
    expect(screen.queryByTestId('admin-shell')).not.toBeInTheDocument();

    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(router.state.location.search).toBe('?ids=JV-SHEET2%2CJV-SHEET3'));
    expect(print).toHaveBeenCalledTimes(1);
  });
});
