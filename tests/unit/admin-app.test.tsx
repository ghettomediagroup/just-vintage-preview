/** Admin shell: session check, sign-in, session expiry (401), network errors, sign out, and where the admin cannot run. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api, ApiError } from '../../src/lib/api';
import { STORE_ADMIN_URL } from '../../src/features/admin/format';
import { signInError } from '../../src/features/admin/SignInScreen';
import { SETTINGS, STATS, renderAdmin, sampleOrders, summaryOf } from './admin-test-utils';

const flags = vi.hoisted(() => ({ onOrigin: true }));

vi.mock('../../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/api')>();
  const admin = Object.fromEntries(Object.keys(actual.api.admin).map((key) => [key, vi.fn()])) as unknown as typeof actual.api.admin;
  return {
    ...actual,
    get ADMIN_ON_THIS_ORIGIN() {
      return flags.onOrigin;
    },
    api: { ...actual.api, admin },
  };
});

const admin = vi.mocked(api.admin);

beforeEach(() => {
  vi.resetAllMocks();
  flags.onOrigin = true;
  const orders = sampleOrders();
  admin.session.mockResolvedValue({ signedIn: true });
  admin.stats.mockResolvedValue(STATS);
  admin.settings.mockResolvedValue(SETTINGS);
  admin.orders.mockResolvedValue({ orders: orders.map(summaryOf) });
  admin.logout.mockResolvedValue({ signedIn: false });
});

afterEach(() => {
  cleanup();
});

describe('sign-in', () => {
  it('asks only for a password when signed out, and keeps search engines out', async () => {
    admin.session.mockResolvedValue({ signedIn: false });
    const { unmount } = renderAdmin('/admin');
    const password = await screen.findByLabelText('Password');
    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveAttribute('autocomplete', 'current-password');
    expect(screen.queryByLabelText(/user|email/i)).not.toBeInTheDocument();
    expect(password).toHaveFocus();
    expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute('content', expect.stringContaining('noindex'));
    unmount();
    expect(document.head.querySelector('meta[name="robots"][data-admin]')).toBeNull();
  });

  it('shows the API error for a wrong password, then opens the dashboard with the right one', async () => {
    const user = userEvent.setup();
    admin.session.mockResolvedValue({ signedIn: false });
    admin.login.mockRejectedValueOnce(new ApiError('That password is not right.', 401)).mockResolvedValueOnce({ signedIn: true });
    renderAdmin('/admin');
    const password = await screen.findByLabelText('Password');

    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByTestId('signin-error')).toHaveTextContent('Enter the store password.');
    expect(admin.login).not.toHaveBeenCalled();

    await user.type(password, 'wrong');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByTestId('signin-error')).toHaveTextContent('That password is not right.');
    expect(password).toHaveAttribute('aria-invalid', 'true');
    expect(password).toHaveFocus();

    await user.clear(password);
    await user.type(password, 'correct horse');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(admin.login).toHaveBeenLastCalledWith('correct horse');
    const heading = await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it('signs the production partner in without Settings, and shows who is signed in', async () => {
    const user = userEvent.setup();
    admin.session.mockResolvedValue({ signedIn: false });
    admin.login.mockResolvedValueOnce({ signedIn: true, role: 'production', name: 'Print Partner' });
    renderAdmin('/admin');
    await user.type(await screen.findByLabelText('Password'), 'partner password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });

    expect(screen.getByTestId('signed-in-as')).toHaveTextContent('Print Partner');
    expect(screen.getByTestId('signed-in-as')).toHaveTextContent('Production');
    const nav = screen.getByRole('navigation', { name: 'Admin' });
    expect(within(nav).getByRole('link', { name: /Orders/ })).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: /Settings/ })).not.toBeInTheDocument();
    // The demo banner tells the partner not to print, without a Settings link.
    const banner = await screen.findByTestId('demo-banner');
    expect(banner).toHaveTextContent('Do not print demo orders.');
    expect(within(banner).queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows a plain owner-only page when production opens Settings directly', async () => {
    admin.session.mockResolvedValue({ signedIn: true, role: 'production', name: 'Print Partner' });
    renderAdmin('/admin/settings');
    expect(await screen.findByTestId('owner-only')).toHaveTextContent('changed by the owner');
    expect(admin.settings).not.toHaveBeenCalled();
  });

  it('the owner sees Settings and their own name', async () => {
    admin.session.mockResolvedValue({ signedIn: true, role: 'owner', name: 'Owner Tester' });
    renderAdmin('/admin');
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    expect(screen.getByTestId('signed-in-as')).toHaveTextContent('Owner Tester');
    expect(within(screen.getByRole('navigation', { name: 'Admin' })).getByRole('link', { name: /Settings/ })).toBeInTheDocument();
  });

  it('explains rate limits and a store server without a password set', () => {
    expect(signInError(new ApiError('Too many sign-in attempts. Please wait 15 minutes and try again.', 429))).toBe(
      'Too many sign-in attempts. Please wait 15 minutes and try again.',
    );
    expect(signInError(new ApiError('Request failed (429).', 429))).toBe('Too many tries. Wait 15 minutes, then try again.');
    expect(signInError(new ApiError('Admin sign-in is not set up yet.', 503))).toMatch(/^Admin sign-in is not set up yet\. .*ADMIN_PASSWORD/);
    expect(signInError(new ApiError('Request failed (401).', 401))).toBe('That password is not right. Try again.');
    expect(signInError(new ApiError('We could not reach the store right now. Check your connection and try again.', 0))).toMatch(/could not reach/);
  });

  it('shows a 429 from the server under the password field', async () => {
    const user = userEvent.setup();
    admin.session.mockResolvedValue({ signedIn: false });
    admin.login.mockRejectedValue(new ApiError('Too many sign-in attempts. Please wait 15 minutes and try again.', 429));
    renderAdmin('/admin');
    await user.type(await screen.findByLabelText('Password'), 'guess');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByTestId('signin-error')).toHaveTextContent('Too many sign-in attempts. Please wait 15 minutes and try again.');
  });
});

describe('session expiry and errors', () => {
  it('returns to sign-in with "Please sign in again." when an admin call answers 401', async () => {
    admin.orders.mockRejectedValue(new ApiError('Please sign in.', 401));
    renderAdmin('/admin');
    expect(await screen.findByTestId('signin-notice')).toHaveTextContent('Please sign in again.');
    expect(screen.queryByTestId('admin-shell')).not.toBeInTheDocument();
  });

  it('a 401 while saving returns to sign-in too', async () => {
    const user = userEvent.setup();
    admin.saveSettings.mockRejectedValue(new ApiError('Please sign in.', 401));
    renderAdmin('/admin/settings');
    await user.click(await screen.findByTestId('settings-save'));
    expect(await screen.findByTestId('signin-notice')).toHaveTextContent('Please sign in again.');
  });

  it('network errors show a retry that loads again', async () => {
    const user = userEvent.setup();
    admin.stats
      .mockRejectedValueOnce(new ApiError('We could not reach the store right now. Check your connection and try again.', 0))
      .mockRejectedValueOnce(new ApiError('We could not reach the store right now. Check your connection and try again.', 0))
      .mockResolvedValue(STATS);
    renderAdmin('/admin');
    const alert = await screen.findByText('No connection to the store.');
    const box = alert.closest('[role="alert"]') as HTMLElement;
    expect(box).toHaveTextContent('Check your connection and try again.');
    await user.click(within(box).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('stat-toPrint')).toHaveTextContent('2');
  });

  it('when the session check itself fails, offers to try again', async () => {
    const user = userEvent.setup();
    admin.session.mockRejectedValueOnce(new ApiError('We could not reach the store right now. Check your connection and try again.', 0));
    renderAdmin('/admin');
    expect(await screen.findByRole('heading', { name: 'Could not reach the store' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
  });
});

describe('layout', () => {
  it('has the brand, "Admin", navigation with the to-print badge, and sign out', async () => {
    const user = userEvent.setup();
    renderAdmin('/admin');
    const nav = await screen.findByRole('navigation', { name: 'Admin' });
    expect(within(nav).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page');
    await waitFor(() => expect(within(nav).getByRole('link', { name: 'Orders, 2 to print' })).toHaveAttribute('href', '/admin/orders'));
    expect(within(nav).getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/admin/settings');
    expect(within(nav).getByRole('link', { name: /^View store\s*\(opens in a new tab\)$/ })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: /Just Vintage, Not Forgotten admin/ })).toHaveAttribute('href', '/admin');
    expect(screen.getByText('Admin', { selector: '.adm-brand__tag' })).toBeInTheDocument();

    await user.click(screen.getByTestId('sign-out'));
    expect(admin.logout).toHaveBeenCalled();
    expect(await screen.findByTestId('signin-notice')).toHaveTextContent('You are signed out.');
  });

  it('shows the demo banner on the dashboard in demo mode only', async () => {
    renderAdmin('/admin');
    expect(await screen.findByTestId('demo-banner')).toHaveTextContent(
      'Demo mode: orders are not charged. Switch to request or Stripe in Settings.',
    );
    cleanup();
    admin.settings.mockResolvedValue({ ...SETTINGS, mode: 'stripe', stripeConfigured: false });
    renderAdmin('/admin');
    expect(await screen.findByTestId('stripe-missing-banner')).toBeInTheDocument();
    expect(screen.queryByTestId('demo-banner')).not.toBeInTheDocument();
  });

  it('lists ready-to-print orders oldest first with a print-all link', async () => {
    renderAdmin('/admin');
    const list = await screen.findByTestId('ready-list');
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((r) => r.dataset.testid)).toEqual(['order-row-JV-PAID33', 'order-row-JV-PAID22']);
    expect(screen.getByTestId('print-all')).toHaveAttribute('href', '/admin/print?ids=JV-PAID33,JV-PAID22');
  });
});

describe('where the admin cannot sign in', () => {
  it('the GitHub Pages copy points to the store server and never calls the admin API', async () => {
    flags.onOrigin = false;
    renderAdmin('/admin/orders');
    const panel = await screen.findByTestId('admin-elsewhere');
    expect(within(panel).getByRole('heading', { name: 'The store admin lives on the store server' })).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Open the store admin' })).toHaveAttribute('href', STORE_ADMIN_URL);
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    expect(admin.session).not.toHaveBeenCalled();
  });

  it('a static copy with no API (404) shows the same panel', async () => {
    admin.session.mockRejectedValue(new ApiError('Request failed (404).', 404));
    renderAdmin('/admin');
    expect(await screen.findByTestId('admin-elsewhere')).toBeInTheDocument();
  });
});
