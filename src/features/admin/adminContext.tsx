/**
 * Shared admin plumbing: every admin call goes through `call`, so an expired session (401)
 * returns to the sign-in screen with "Please sign in again." wherever it happens. Also the
 * data loading hook, the "to print" badge count and page heading focus.
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useLocation } from 'react-router';
import { ApiError } from '../../lib/api';
import type { AdminRole } from '../../types/commerce';
import { adminTitle } from './format';

/** Thrown in place of a 401 after the admin has returned to the sign-in screen. Callers ignore it. */
export class SessionExpiredError extends Error {
  constructor() {
    super('Please sign in again.');
  }
}

export interface AdminContextValue {
  /** Runs an admin request. A 401 signs the owner out and rejects with SessionExpiredError. */
  call: <T>(request: () => Promise<T>) => Promise<T>;
  /** Paid orders waiting to print (the Orders badge). Null until known. */
  toPrint: number | null;
  setToPrint: (count: number) => void;
  /** Reloads the badge count from the stats endpoint. */
  refreshToPrint: () => void;
  signOut: () => Promise<void>;
  /** True once the owner has moved between admin pages (or just signed in), so a new page's heading takes focus. */
  shouldFocusHeading: () => boolean;
  /** Owner: everything. Production: orders, printing and shipping, no store settings. */
  role: AdminRole;
  /** Display name of whoever is signed in. */
  userName: string;
}

const AdminContext = createContext<AdminContextValue | null>(null);
export const AdminProvider = AdminContext.Provider;

export function useAdmin(): AdminContextValue {
  const value = useContext(AdminContext);
  if (!value) throw new Error('useAdmin must be used inside the admin');
  return value;
}

/** Human message for an error from an admin call. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

export function isNetworkError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 0;
}

export interface AdminData<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  reload: () => void;
  /** Replaces the loaded data (after an update returns the new version). */
  setData: (data: T) => void;
}

/** Loads data for an admin page. Keeps the last good data while reloading; ignores stale answers. */
export function useAdminData<T>(load: () => Promise<T>, deps: readonly unknown[]): AdminData<T> {
  const { call } = useAdmin();
  const [state, setState] = useState<{ data: T | undefined; error: unknown; loading: boolean }>({
    data: undefined,
    error: undefined,
    loading: true,
  });
  const [attempt, setAttempt] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    let live = true;
    setState((s) => ({ data: s.data, error: undefined, loading: true }));
    call(() => loadRef.current()).then(
      (data) => {
        if (live) setState({ data, error: undefined, loading: false });
      },
      (error: unknown) => {
        if (!live || error instanceof SessionExpiredError) return;
        setState((s) => ({ data: s.data, error, loading: false }));
      },
    );
    return () => {
      live = false;
    };
  }, [call, attempt, ...deps]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const setData = useCallback((data: T) => setState({ data, error: undefined, loading: false }), []);
  return { ...state, reload, setData };
}

/**
 * Sets the document title and returns a ref for the page's h1. After the owner moves to a
 * new admin page, the heading takes focus so screen readers announce the new page.
 */
export function usePageHeading(title: string): RefObject<HTMLHeadingElement | null> {
  const ref = useRef<HTMLHeadingElement>(null);
  const { shouldFocusHeading } = useAdmin();
  const { pathname } = useLocation();

  useLayoutEffect(() => {
    document.title = adminTitle(title);
  }, [title]);

  useEffect(() => {
    if (shouldFocusHeading()) ref.current?.focus({ preventScroll: false });
  }, [pathname, shouldFocusHeading]);

  return ref;
}
