/** Settings: dollars and percent to cents and basis points, validation (with pricingError), saving, server errors and status. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api, ApiError } from '../../src/lib/api';
import { DEFAULT_PRICING } from '../../src/lib/pricing';
import {
  bpsToPercent,
  centsToDollars,
  exampleLine,
  formFromSettings,
  parseDollars,
  parsePercent,
  readSettingsForm,
} from '../../src/features/admin/SettingsPage';
import { SETTINGS, STATS, renderAdmin } from './admin-test-utils';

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
  admin.saveSettings.mockImplementation(async (s) => s);
});

afterEach(() => {
  cleanup();
});

describe('conversions', () => {
  it('reads dollar amounts as cents', () => {
    expect(parseDollars('34')).toBe(3400);
    expect(parseDollars('$34.5')).toBe(3450);
    expect(parseDollars(' 6.95 ')).toBe(695);
    expect(parseDollars('1,034.00')).toBe(103400);
    expect(parseDollars('.99')).toBe(99);
    expect(parseDollars('0')).toBe(0);
    // Floating point never leaks into cents.
    expect(parseDollars('19.99')).toBe(1999);
    expect(parseDollars('0.29')).toBe(29);
    expect(parseDollars('abc')).toBeNull();
    expect(parseDollars('3.999')).toBeNull();
    expect(parseDollars('-5')).toBeNull();
    expect(parseDollars('')).toBeNull();
  });

  it('reads sales tax percent as basis points', () => {
    expect(parsePercent('7.25')).toBe(725);
    expect(parsePercent('7.25%')).toBe(725);
    expect(parsePercent('0')).toBe(0);
    expect(parsePercent('10')).toBe(1000);
    expect(parsePercent('8.875')).toBeNull();
    expect(parsePercent('x')).toBeNull();
    expect(bpsToPercent(725)).toBe('7.25');
    expect(bpsToPercent(0)).toBe('0');
    expect(bpsToPercent(1000)).toBe('10');
    expect(centsToDollars(3700)).toBe('37.00');
  });

  it('round-trips the stored settings through the form', () => {
    const form = formFromSettings(SETTINGS);
    expect(form.basePrice).toBe('34.00');
    expect(form.upcharges['2XL']).toBe('3.00');
    expect(form.freeShippingAt).toBe('100.00');
    expect(readSettingsForm(form)).toEqual({
      errors: {},
      formError: null,
      settings: { mode: 'demo', acceptingOrders: true, pricing: DEFAULT_PRICING },
    });
    const never = formFromSettings({ ...SETTINGS, pricing: { ...SETTINGS.pricing, freeShippingThresholdCents: null } });
    expect(never.freeShippingAt).toBe('');
  });
});

describe('validation', () => {
  const base = () => formFromSettings(SETTINGS);

  it('blank free shipping means never; blank upcharge and tax mean zero', () => {
    const { settings } = readSettingsForm({ ...base(), freeShippingAt: '', taxPercent: '', upcharges: { ...base().upcharges, '3XL': '' } });
    expect(settings?.pricing.freeShippingThresholdCents).toBeNull();
    expect(settings?.pricing.taxBps).toBe(0);
    expect(settings?.pricing.sizeUpchargeCents['3XL']).toBe(0);
  });

  it('names each bad field in plain words', () => {
    const { errors, settings } = readSettingsForm({
      ...base(),
      basePrice: '0.50',
      shippingFlat: '',
      freeShippingAt: 'lots',
      taxPercent: '25',
      upcharges: { ...base().upcharges, XL: 'two' },
      productionTimeText: 'x'.repeat(161),
    });
    expect(settings).toBeNull();
    expect(errors).toEqual({
      basePrice: 'Shirt price must be at least $1.00.',
      shippingFlat: 'Enter the shipping amount, or 0 for free shipping.',
      freeShippingAt: 'Enter the free shipping amount in dollars, like 100.00.',
      taxPercent: 'Sales tax must be between 0% and 20%.',
      'upcharge-XL': 'Enter the XL upcharge in dollars, like 3.00.',
      productionTimeText: 'Keep this under 160 characters.',
    });
    expect(readSettingsForm({ ...base(), basePrice: '1500' }).errors.basePrice).toBe('Keep it at $1,000.00 or less.');
  });

  it('builds the example line from the prices', () => {
    expect(exampleLine(DEFAULT_PRICING)).toBe('A 2XL shirt costs $37.00; an order of two L shirts totals $74.95 with shipping $6.95.');
    expect(exampleLine({ ...DEFAULT_PRICING, freeShippingThresholdCents: 6000, taxBps: 725 })).toBe(
      'A 2XL shirt costs $37.00; an order of two L shirts totals $72.93 with shipping $0.00 and tax $4.93.',
    );
  });
});

describe('settings page', () => {
  it('shows the mode cards, the toggle, prices in dollars and the server status', async () => {
    renderAdmin('/admin/settings');
    const form = await screen.findByTestId('settings-form');
    const radios = within(form).getAllByRole('radio');
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(['demo', 'request', 'stripe']);
    expect(screen.getByRole('radio', { name: /Demo/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /Demo/ })).toHaveAccessibleDescription(/without charging anyone/);
    expect(screen.getByRole('switch', { name: /Accepting orders/ })).toBeChecked();
    expect(screen.getByLabelText('Shirt price')).toHaveValue('34.00');
    expect(screen.getByLabelText('Free shipping at')).toHaveValue('100.00');
    expect(screen.getByLabelText('Sales tax')).toHaveValue('0');
    expect(screen.getByLabelText('2XL')).toHaveValue('3.00');
    const status = screen.getByTestId('server-status');
    expect(status).toHaveTextContent('Card payments (Stripe): Not connected');
    expect(status).toHaveTextContent('STRIPE_SECRET_KEY');
    expect(status).toHaveTextContent('New order emails: Connected');
  });

  it('saves the prices in cents and the tax in basis points', async () => {
    const user = userEvent.setup();
    renderAdmin('/admin/settings');
    await user.click(await screen.findByRole('radio', { name: /Request/ }));
    await user.click(screen.getByRole('switch', { name: /Accepting orders/ }));
    await user.clear(screen.getByLabelText('Shirt price'));
    await user.type(screen.getByLabelText('Shirt price'), '36.50');
    await user.clear(screen.getByLabelText('3XL'));
    await user.type(screen.getByLabelText('3XL'), '6');
    await user.clear(screen.getByLabelText('Free shipping at'));
    await user.clear(screen.getByLabelText('Sales tax'));
    await user.type(screen.getByLabelText('Sales tax'), '7.25');
    expect(screen.getByText('You have unsaved changes.')).toBeInTheDocument();
    expect(screen.getByTestId('price-example')).toHaveTextContent(
      'A 2XL shirt costs $39.50; an order of two L shirts totals $85.75 with shipping $6.95 and tax $5.80.',
    );
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(admin.saveSettings).toHaveBeenCalledWith({
      mode: 'request',
      acceptingOrders: false,
      pricing: {
        basePriceCents: 3650,
        sizeUpchargeCents: { S: 0, M: 0, L: 0, XL: 0, '2XL': 300, '3XL': 600 },
        shippingFlatCents: 695,
        freeShippingThresholdCents: null,
        taxBps: 725,
        productionTimeText: 'Printed to order in 5 to 7 business days, then shipped.',
        currency: 'usd',
      },
    });
    expect(await screen.findByText('Settings saved. The store uses them right away.')).toBeInTheDocument();
    expect(screen.getByLabelText('Shirt price')).toHaveValue('36.50');
    expect(screen.getByLabelText('3XL')).toHaveValue('6.00');
  });

  it('does not save invalid prices and focuses the first problem', async () => {
    const user = userEvent.setup();
    renderAdmin('/admin/settings');
    await user.clear(await screen.findByLabelText('Shipping per order'));
    await user.clear(screen.getByLabelText('Shirt price'));
    await user.type(screen.getByLabelText('Shirt price'), 'abc');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(admin.saveSettings).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Shirt price')).toHaveFocus();
    expect(screen.getByLabelText('Shirt price')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Shirt price')).toHaveAccessibleDescription(/Enter the shirt price in dollars, like 34.00./);
    expect(screen.getByLabelText('Shipping per order')).toHaveAccessibleDescription(/Enter the shipping amount, or 0 for free shipping./);
    expect(screen.getByTestId('price-example')).toHaveTextContent('Fix the prices above to see an example.');
  });

  it('shows a server error and moves focus to it', async () => {
    const user = userEvent.setup();
    admin.saveSettings.mockRejectedValue(new ApiError('Upcharge for 3XL is not valid.', 400));
    renderAdmin('/admin/settings');
    await user.click(await screen.findByRole('button', { name: 'Save settings' }));
    const error = await screen.findByTestId('settings-error');
    expect(error).toHaveTextContent('Could not save. Upcharge for 3XL is not valid.');
    await waitFor(() => expect(error.parentElement).toHaveFocus());
  });

  it('warns when Stripe is chosen but the server has no Stripe key', async () => {
    const user = userEvent.setup();
    renderAdmin('/admin/settings');
    await user.click(await screen.findByRole('radio', { name: /Stripe/ }));
    expect(screen.getByTestId('stripe-warning')).toHaveTextContent('no Stripe key yet');
  });
});
