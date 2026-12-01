/**
 * The store admin (orders side), mounted at /admin/* outside the storefront layout.
 *
 * - On a copy of the site that cannot sign in (the static GitHub Pages preview calls the store
 *   server from another origin, so the admin cookie cannot work), it points to the store server.
 * - Otherwise it checks the session, shows the password sign-in when signed out, and the admin
 *   (dashboard, orders, order page, print sheets, settings) when signed in.
 * - Any 401 from an admin call returns to the sign-in screen with "Please sign in again."
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router';
import { ADMIN_ON_THIS_ORIGIN, api, ApiError } from '../../lib/api';
import { AdminProvider, SessionExpiredError, errorMessage, usePageHeading, type AdminContextValue } from './adminContext';
import { AdminLayout } from './AdminLayout';
import { DashboardPage } from './DashboardPage';
import { STORE_ADMIN_URL } from './format';
import { OrderPage } from './OrderPage';
import { OrdersPage } from './OrdersPage';
import { PrintPage } from './PrintPage';
import { SettingsPage } from './SettingsPage';
import { AdminChecking, AdminElsewhere, AdminUnavailable, SignInScreen } from './SignInScreen';
import './admin.css';

/** Keeps search engines out of the admin while it is on screen. */
function useNoIndex() {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    meta.setAttribute('data-admin', '');
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
}

type Phase =
  | { name: 'checking' }
  | { name: 'signed-out'; notice: string | null }
  | { name: 'signed-in'; focusOnStart: boolean }
  | { name: 'no-server' }
  | { name: 'unavailable'; message: string };

const onStoreServer = () => typeof window !== 'undefined' && STORE_ADMIN_URL.startsWith(window.location.origin + '/');

export function AdminApp() {
  useNoIndex();
  if (!ADMIN_ON_THIS_ORIGIN) return <AdminElsewhere reason="preview" />;
  return <AdminGate />;
}

function AdminGate() {
  const [phase, setPhase] = useState<Phase>({ name: 'checking' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    api.admin.session().then(
      ({ signedIn }) => {
        if (live) setPhase(signedIn ? { name: 'signed-in', focusOnStart: false } : { name: 'signed-out', notice: null });
      },
      (err: unknown) => {
        if (!live) return;
        if (err instanceof ApiError && err.status === 401) setPhase({ name: 'signed-out', notice: null });
        // A static host answers 404: there is no store server behind this copy of the site.
        else if (err instanceof ApiError && (err.status === 404 || err.status === 405) && !onStoreServer()) setPhase({ name: 'no-server' });
        else setPhase({ name: 'unavailable', message: errorMessage(err) });
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  const onExpired = useCallback(() => setPhase({ name: 'signed-out', notice: 'Please sign in again.' }), []);
  const onSignedOut = useCallback(() => setPhase({ name: 'signed-out', notice: 'You are signed out.' }), []);

  switch (phase.name) {
    case 'checking':
      return <AdminChecking />;
    case 'no-server':
      return <AdminElsewhere reason="no-server" />;
    case 'unavailable':
      return (
        <AdminUnavailable
          message={phase.message}
          onRetry={() => {
            setPhase({ name: 'checking' });
            setAttempt((n) => n + 1);
          }}
        />
      );
    case 'signed-out':
      return <SignInScreen notice={phase.notice} onSignedIn={() => setPhase({ name: 'signed-in', focusOnStart: true })} />;
    case 'signed-in':
      return <AdminShell focusOnStart={phase.focusOnStart} onExpired={onExpired} onSignedOut={onSignedOut} />;
  }
}

interface AdminShellProps {
  focusOnStart: boolean;
  onExpired: () => void;
  onSignedOut: () => void;
}

function AdminShell({ focusOnStart, onExpired, onSignedOut }: AdminShellProps) {
  const location = useLocation();
  const initialPath = useRef(location.pathname);
  const moved = useRef(focusOnStart);
  // Monotonic (false to true), so it is safe to note during render; page effects read it right after.
  if (location.pathname !== initialPath.current) moved.current = true;

  const [toPrint, setToPrint] = useState<number | null>(null);
  const expired = useRef(false);

  const call = useCallback(
    async function call<T>(request: () => Promise<T>): Promise<T> {
      if (expired.current) throw new SessionExpiredError();
      try {
        return await request();
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          if (!expired.current) {
            expired.current = true;
            onExpired();
          }
          throw new SessionExpiredError();
        }
        throw err;
      }
    },
    [onExpired],
  );

  const refreshToPrint = useCallback(() => {
    call(() => api.admin.stats()).then(
      (stats) => setToPrint(stats.toPrint),
      () => {
        /* the badge is a convenience; pages show their own errors */
      },
    );
  }, [call]);

  useEffect(() => {
    refreshToPrint();
  }, [refreshToPrint]);

  const signOut = useCallback(async () => {
    try {
      await api.admin.logout();
    } catch (err) {
      // An expired session is already signed out.
      if (!(err instanceof ApiError && err.status === 401)) throw err;
    }
    onSignedOut();
  }, [onSignedOut]);

  const shouldFocusHeading = useCallback(() => moved.current, []);

  const value = useMemo<AdminContextValue>(
    () => ({ call, toPrint, setToPrint, refreshToPrint, signOut, shouldFocusHeading }),
    [call, toPrint, refreshToPrint, signOut, shouldFocusHeading],
  );

  return (
    <AdminProvider value={value}>
      <Routes>
        <Route path="print" element={<PrintPage />} />
        <Route element={<AdminLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="orders/:orderId" element={<OrderPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<AdminNotFound />} />
        </Route>
      </Routes>
    </AdminProvider>
  );
}

function AdminNotFound() {
  const heading = usePageHeading('Page not found');
  return (
    <section className="adm-page">
      <h1 ref={heading} tabIndex={-1} className="adm-page__title">
        Page not found
      </h1>
      <p>This admin page does not exist.</p>
      <p>
        <Link to="/admin" className="btn btn-primary">
          Go to the dashboard
        </Link>
      </p>
    </section>
  );
}
