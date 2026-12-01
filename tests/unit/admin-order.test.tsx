/** Order page: allowed actions per status, confirmations, the ship form, cancel warnings, notes and the timeline. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api, ApiError } from '../../src/lib/api';
import { CARD_REFUND_WARNING, cardWasCharged, NEXT_STATUSES, statusActions } from '../../src/features/admin/format';
import { initialShipValues, shipPatch, ShipForm, validateShipment, type ShipValues } from '../../src/features/admin/ShipForm';
import type { AdminOrder, OrderStatus } from '../../src/types/commerce';
import { SETTINGS, STATS, makeOrder, renderAdmin } from './admin-test-utils';

vi.mock('../../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/api')>();
  const admin = Object.fromEntries(Object.keys(actual.api.admin).map((key) => [key, vi.fn()])) as unknown as typeof actual.api.admin;
  return { ...actual, ADMIN_ON_THIS_ORIGIN: true, api: { ...actual.api, admin } };
});

const admin = vi.mocked(api.admin);
let current: AdminOrder;

function serve(order: AdminOrder) {
  current = order;
  admin.order.mockImplementation(async () => current);
  admin.updateOrder.mockImplementation(async (_id, patch) => {
    const now = new Date().toISOString();
    const events = [...current.events];
    if (patch.carrier) events.push({ at: now, type: 'tracking', message: `Tracking saved: ${patch.carrier} ${patch.trackingNumber}.`, actor: 'admin' });
    if (patch.status) events.push({ at: now, type: 'status', status: patch.status, message: `Marked ${patch.status}.`, actor: 'admin' });
    current = {
      ...current,
      status: patch.status ?? current.status,
      ...(patch.carrier ? { tracking: { carrier: patch.carrier, number: patch.trackingNumber!, url: patch.trackingUrl ?? 'https://track.example.com/x' } } : {}),
      events,
    };
    return current;
  });
}

const actionButtons = () => within(screen.getByTestId('order-actions')).queryAllByRole('button').map((b) => b.textContent);

beforeEach(() => {
  vi.resetAllMocks();
  admin.session.mockResolvedValue({ signedIn: true });
  admin.stats.mockResolvedValue(STATS);
  admin.settings.mockResolvedValue(SETTINGS);
});

afterEach(() => {
  cleanup();
});

describe('allowed status changes', () => {
  it('offers exactly the contract transitions, forward step first and cancel last', () => {
    const labels = (s: OrderStatus) => statusActions(s).map((a) => a.label);
    expect(labels('requested')).toEqual(['Mark paid', 'Cancel order']);
    expect(labels('pending_payment')).toEqual(['Cancel order']);
    expect(labels('paid')).toEqual(['Start printing', 'Cancel order']);
    expect(labels('in_production')).toEqual(['Mark shipped', 'Move back to To print', 'Cancel order']);
    expect(labels('shipped')).toEqual(['Mark delivered', 'Move back to Printing']);
    expect(labels('delivered')).toEqual(['Move back to Shipped']);
    expect(labels('cancelled')).toEqual([]);
    for (const status of Object.keys(NEXT_STATUSES) as OrderStatus[]) {
      expect(statusActions(status).map((a) => a.to).sort()).toEqual([...NEXT_STATUSES[status]].sort());
    }
  });

  it.each([
    ['requested', ['Mark paid', 'Cancel order']],
    ['pending_payment', ['Cancel order']],
    ['paid', ['Start printing', 'Cancel order']],
    ['in_production', ['Mark shipped', 'Move back to To print', 'Cancel order']],
    ['shipped', ['Mark delivered', 'Move back to Printing']],
    ['delivered', ['Move back to Shipped']],
    ['cancelled', []],
  ] as Array<[OrderStatus, string[]]>)('a %s order shows %j', async (status, expected) => {
    serve(makeOrder({ status }));
    renderAdmin('/admin/orders/JV-TEST22');
    await screen.findByTestId('order-actions');
    expect(actionButtons()).toEqual(expected);
    // A production sheet only for orders that will be printed.
    const printable = status !== 'cancelled' && status !== 'pending_payment';
    expect(Boolean(screen.queryByTestId('print-sheet'))).toBe(printable);
  });
});

describe('status actions', () => {
  it('start printing asks first, then updates the order, the badge and the history', async () => {
    const user = userEvent.setup();
    serve(makeOrder({ status: 'paid' }));
    renderAdmin('/admin/orders/JV-TEST22');
    await user.click(await screen.findByTestId('action-in_production'));
    const dialog = screen.getByRole('dialog', { name: 'Start printing JV-TEST22?' });
    expect(within(dialog).getByRole('button', { name: 'Start printing' })).toHaveFocus();
    const statsCalls = admin.stats.mock.calls.length;
    await user.click(within(dialog).getByRole('button', { name: 'Start printing' }));
    expect(admin.updateOrder).toHaveBeenCalledWith('JV-TEST22', { status: 'in_production' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByTestId('order-flash')).toHaveTextContent('Printing started.');
    await waitFor(() => expect(screen.getByTestId('order-flash')).toHaveFocus());
    expect(screen.getByTestId('order-page')).toHaveAttribute('data-status', 'in_production');
    expect(admin.stats.mock.calls.length).toBeGreaterThan(statsCalls);
    expect(screen.getAllByTestId('timeline-event')[0]).toHaveTextContent('Printing');
  });

  it('Go back and Escape close a confirmation without changing anything', async () => {
    const user = userEvent.setup();
    serve(makeOrder({ status: 'shipped', tracking: { carrier: 'USPS', number: '9400100000000000000000' } }));
    renderAdmin('/admin/orders/JV-TEST22');
    const opener = await screen.findByTestId('action-delivered');
    await user.click(opener);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    await user.click(opener);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(admin.updateOrder).not.toHaveBeenCalled();
  });

  it('keeps keyboard focus inside a dialog', async () => {
    const user = userEvent.setup();
    serve(makeOrder({ status: 'paid' }));
    renderAdmin('/admin/orders/JV-TEST22');
    await user.click(await screen.findByTestId('action-in_production'));
    const dialog = screen.getByRole('dialog');
    const [back, confirm] = within(dialog).getAllByRole('button');
    expect(confirm).toHaveFocus();
    await user.tab();
    expect(back).toHaveFocus();
    await user.tab({ shift: true });
    expect(confirm).toHaveFocus();
  });

  it('shows a server refusal inside the dialog', async () => {
    const user = userEvent.setup();
    serve(makeOrder({ status: 'requested', mode: 'request', isDemo: false, paidAt: undefined }));
    admin.updateOrder.mockRejectedValue(new ApiError('An order that is Delivered cannot be marked Paid.', 409));
    renderAdmin('/admin/orders/JV-TEST22');
    await user.click(await screen.findByTestId('action-paid'));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark paid' }));
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('An order that is Delivered cannot be marked Paid.');
  });
});

describe('cancel warnings', () => {
  it('knows when a cancel leaves a card charge to refund', () => {
    const base = { mode: 'stripe' as const, isDemo: false, stripeSessionId: 'cs_1', paidAt: '2026-12-01T10:00:00Z' };
    expect(cardWasCharged({ ...base, status: 'paid' })).toBe(true);
    expect(cardWasCharged({ ...base, status: 'in_production' })).toBe(true);
    expect(cardWasCharged({ ...base, status: 'pending_payment', paidAt: undefined })).toBe(false);
    expect(cardWasCharged({ ...base, isDemo: true, status: 'paid' })).toBe(false);
    expect(cardWasCharged({ ...base, mode: 'request', status: 'paid' })).toBe(false);
  });

  it('a paid Stripe order warns that cancelling does not refund the card', async () => {
    const user = userEvent.setup();
    serve(makeOrder({ status: 'in_production', mode: 'stripe', isDemo: false, stripeSessionId: 'cs_test_1' }));
    renderAdmin('/admin/orders/JV-TEST22');
    await user.click(await screen.findByTestId('action-cancelled'));
    const dialog = screen.getByRole('alertdialog', { name: 'Cancel order JV-TEST22?' });
    expect(within(dialog).getByTestId('confirm-warning')).toHaveTextContent(CARD_REFUND_WARNING);
    expect(CARD_REFUND_WARNING).toBe('This does not refund the card. Refund the customer in your Stripe dashboard.');
    // The safe choice takes focus first.
    expect(within(dialog).getByRole('button', { name: 'Keep order' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel order' }));
    expect(admin.updateOrder).toHaveBeenCalledWith('JV-TEST22', { status: 'cancelled' });
    expect(await screen.findByText('Order cancelled.')).toBeInTheDocument();
    expect(actionButtons()).toEqual([]);
  });

  it('a demo order says no card was charged; an unpaid checkout warns it could still be paid', async () => {
    const user = userEvent.setup();
    serve(makeOrder({ status: 'paid', mode: 'demo', isDemo: true }));
    renderAdmin('/admin/orders/JV-TEST22');
    await user.click(await screen.findByTestId('action-cancelled'));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('This is a demo order, so no card was charged.');
    expect(screen.queryByTestId('confirm-warning')).not.toBeInTheDocument();
    cleanup();

    serve(makeOrder({ status: 'pending_payment', mode: 'stripe', isDemo: false, paidAt: undefined }));
    renderAdmin('/admin/orders/JV-TEST22');
    await user.click(await screen.findByTestId('action-cancelled'));
    expect(screen.getByTestId('confirm-warning')).toHaveTextContent('could still pay');
  });
});

describe('ship form', () => {
  const values = (over: Partial<ShipValues> = {}): ShipValues => ({ carrier: 'USPS', otherCarrier: '', trackingNumber: '', trackingUrl: '', ...over });

  it('requires a tracking number and checks the carrier name and link', () => {
    expect(validateShipment(values())).toEqual({ trackingNumber: 'Enter the tracking number.' });
    expect(validateShipment(values({ trackingNumber: '9400 1000 0000' }))).toEqual({});
    expect(validateShipment(values({ trackingNumber: '12' })).trackingNumber).toBe('That tracking number is too short.');
    expect(validateShipment(values({ trackingNumber: 'ABC#123' })).trackingNumber).toBe('Use only letters, numbers and dashes.');
    expect(validateShipment(values({ trackingNumber: 'A'.repeat(61) })).trackingNumber).toBe('That tracking number is too long.');
    expect(validateShipment(values({ carrier: 'Other', trackingNumber: 'LC-1234' })).otherCarrier).toBe('Enter the carrier name.');
    expect(validateShipment(values({ trackingNumber: 'LC-1234', trackingUrl: 'http://example.com/t' })).trackingUrl).toMatch(/https:\/\//);
    expect(validateShipment(values({ trackingNumber: 'LC-1234', trackingUrl: 'https://example.com/t/1' }))).toEqual({});
  });

  it('sends the carrier name, the number without spaces in capitals, and the link only when given', () => {
    expect(shipPatch(values({ trackingNumber: '1z 999 aa1' }))).toEqual({ carrier: 'USPS', trackingNumber: '1Z999AA1' });
    expect(shipPatch(values({ carrier: 'Other', otherCarrier: ' Local courier ', trackingNumber: 'LC-1', trackingUrl: 'https://c.example.com/1' }))).toEqual({
      carrier: 'Local courier',
      trackingNumber: 'LC-1',
      trackingUrl: 'https://c.example.com/1',
    });
  });

  it('prefills from existing tracking; the store rebuilds links for the big carriers', () => {
    expect(initialShipValues({ carrier: 'UPS', number: '1Z999', url: 'https://ups.example.com' })).toEqual({
      carrier: 'UPS',
      otherCarrier: '',
      trackingNumber: '1Z999',
      trackingUrl: '',
    });
    expect(initialShipValues({ carrier: 'Local courier', number: 'LC-1', url: 'https://c.example.com/1' })).toEqual({
      carrier: 'Other',
      otherCarrier: 'Local courier',
      trackingNumber: 'LC-1',
      trackingUrl: 'https://c.example.com/1',
    });
  });

  it('focuses the first problem and submits once it is fixed', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<ShipForm submitLabel="Mark shipped" busy={false} onSubmit={onSubmit} onCancel={() => {}} />);
    await user.selectOptions(screen.getByLabelText('Carrier'), 'Other');
    await user.click(screen.getByRole('button', { name: 'Mark shipped' }));
    expect(screen.getByLabelText('Carrier name')).toHaveFocus();
    expect(screen.getByLabelText('Carrier name')).toHaveAccessibleDescription('Enter the carrier name.');
    expect(screen.getByLabelText(/Tracking number/)).toHaveAttribute('aria-invalid', 'true');
    expect(onSubmit).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Carrier name'), 'Local courier');
    await user.type(screen.getByLabelText(/Tracking number/), 'lc-1234');
    await user.click(screen.getByRole('button', { name: 'Mark shipped' }));
    expect(onSubmit).toHaveBeenCalledWith({ carrier: 'Local courier', trackingNumber: 'LC-1234' });
  });

  it('marking shipped sends the status with the tracking, then shows it', async () => {
    const user = userEvent.setup();
    serve(makeOrder({ status: 'in_production' }));
    renderAdmin('/admin/orders/JV-TEST22');
    await user.click(await screen.findByTestId('action-shipped'));
    const dialog = screen.getByRole('dialog', { name: 'Mark JV-TEST22 shipped' });
    await user.click(within(dialog).getByRole('button', { name: 'Mark shipped' }));
    expect(within(dialog).getByText('Enter the tracking number.')).toBeInTheDocument();
    expect(admin.updateOrder).not.toHaveBeenCalled();
    await user.selectOptions(within(dialog).getByLabelText('Carrier'), 'UPS');
    await user.type(within(dialog).getByLabelText(/Tracking number/), '1Z 999 AA1 01 2345 6784');
    await user.click(within(dialog).getByRole('button', { name: 'Mark shipped' }));
    expect(admin.updateOrder).toHaveBeenCalledWith('JV-TEST22', { status: 'shipped', carrier: 'UPS', trackingNumber: '1Z999AA10123456784' });
    expect(await screen.findByTestId('tracking-number')).toHaveTextContent('1Z999AA10123456784');
    expect(screen.getByTestId('tracking-carrier')).toHaveTextContent('UPS');
    expect(screen.getByTestId('edit-tracking')).toHaveTextContent('Edit tracking');
  });
});

describe('order details', () => {
  it('shows the customer with mail and phone links, notes, and the address with Copy', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    serve(makeOrder({ notes: 'Gift, please no receipt in the box.' }));
    renderAdmin('/admin/orders/JV-TEST22');
    expect(await screen.findByTestId('customer-email')).toHaveAttribute('href', expect.stringMatching(/^mailto:pat@example\.com\?subject=/));
    expect(screen.getByTestId('customer-phone')).toHaveAttribute('href', 'tel:5550100');
    expect(screen.getByTestId('customer-notes')).toHaveTextContent('Gift, please no receipt in the box.');
    await user.click(screen.getByTestId('copy-address'));
    expect(writeText).toHaveBeenCalledWith('Pat Example\n100 Example Street\nApt 2\nSpringfield, IL 62701\nUnited States');
    expect(await screen.findByText('Address copied.')).toBeInTheDocument();
  });

  it('adds an internal note and shows the history newest first', async () => {
    const user = userEvent.setup();
    const order = makeOrder({
      events: [
        { at: '2026-11-30T10:00:00Z', type: 'created', message: 'Order placed.', actor: 'customer' },
        { at: '2026-11-30T10:05:00Z', type: 'payment', message: 'Demo order, no card charged', actor: 'system' },
      ],
    });
    serve(order);
    admin.addNote.mockImplementation(async (_id, text) => {
      current = { ...current, events: [...current.events, { at: '2026-12-01T09:00:00Z', type: 'note', message: text, actor: 'admin' }] };
      return current;
    });
    renderAdmin('/admin/orders/JV-TEST22');
    const events = await screen.findAllByTestId('timeline-event');
    expect(events.map((e) => e.dataset.type)).toEqual(['payment', 'created']);
    expect(events[0]).toHaveTextContent('Store system');

    await user.click(screen.getByTestId('note-submit'));
    expect(screen.getByText('Write a note first.')).toBeInTheDocument();
    expect(screen.getByLabelText('Add an internal note')).toHaveFocus();
    await user.type(screen.getByLabelText('Add an internal note'), '  Called the customer about sizing.  ');
    await user.click(screen.getByTestId('note-submit'));
    expect(admin.addNote).toHaveBeenCalledWith('JV-TEST22', 'Called the customer about sizing.');
    expect(await screen.findByText('Note added.')).toBeInTheDocument();
    const after = screen.getAllByTestId('timeline-event');
    expect(after[0]).toHaveAttribute('data-type', 'note');
    expect(after[0]).toHaveTextContent('Called the customer about sizing.');
    expect(after[0]).toHaveTextContent('Admin');
    expect(screen.getByLabelText('Add an internal note')).toHaveValue('');
  });

  it('says when an order does not exist', async () => {
    admin.order.mockRejectedValue(new ApiError('Order not found.', 404));
    renderAdmin('/admin/orders/JV-NOPE22');
    expect(await screen.findByTestId('order-not-found')).toHaveTextContent('There is no order JV-NOPE22.');
  });

  it('a 401 on an update returns to sign-in', async () => {
    const user = userEvent.setup();
    serve(makeOrder({ status: 'paid' }));
    admin.updateOrder.mockRejectedValue(new ApiError('Please sign in.', 401));
    renderAdmin('/admin/orders/JV-TEST22');
    await user.click(await screen.findByTestId('action-in_production'));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Start printing' }));
    expect(await screen.findByTestId('signin-notice')).toHaveTextContent('Please sign in again.');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
