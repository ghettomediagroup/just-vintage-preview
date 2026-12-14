/** Sign-in (password only) and the panel shown where the admin cannot run (the static preview copy). */
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Wordmark } from '../../components/Wordmark';
import { api, ApiError } from '../../lib/api';
import type { AdminSession } from '../../types/commerce';
import { adminTitle, STORE_ADMIN_URL } from './format';

function AuthFrame({ children, title }: { children: ReactNode; title: string }) {
  useLayoutEffect(() => {
    document.title = adminTitle(title);
  }, [title]);
  return (
    <div className="adm-auth">
      <main className="adm-auth__card card" id="adm-main">
        <div className="adm-auth__brand">
          <Wordmark size="md" />
          <span className="adm-brand__tag">Admin</span>
        </div>
        {children}
      </main>
      <p className="adm-auth__back">
        <Link to="/">Back to the store</Link>
      </p>
    </div>
  );
}

/** The API's own sentence when it has one; plain fallbacks for a wrong password or too many tries. */
export function signInError(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Something went wrong. Please try again.';
  const generic = !err.message || err.message.startsWith('Request failed') || err.message === 'Please sign in.';
  if (err.status === 401 && generic) return 'That password is not right. Try again.';
  if (err.status === 429 && generic) return 'Too many tries. Wait 15 minutes, then try again.';
  if (err.status === 503) {
    const lead = generic ? 'Sign-in is not set up on the store server yet.' : err.message;
    return `${lead} Whoever manages the store server needs to set the admin password (ADMIN_PASSWORD and SESSION_SECRET).`;
  }
  return err.message;
}

export interface SignInScreenProps {
  /** A message from the previous session, e.g. "Please sign in again." */
  notice?: string | null;
  onSignedIn: (session: AdminSession) => void;
}

export function SignInScreen({ notice, onSignedIn }: SignInScreenProps) {
  const passwordId = useId();
  const errorId = useId();
  const showId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!password) {
      setError('Enter the store password.');
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const session = await api.admin.login(password);
      onSignedIn(session);
    } catch (err) {
      setError(signInError(err));
      setBusy(false);
      inputRef.current?.select();
      inputRef.current?.focus();
    }
  }

  return (
    <AuthFrame title="Sign in">
      <h1 className="adm-auth__title">Sign in to the store admin</h1>
      <p className="adm-auth__lede">Orders, printing and store settings for Just Vintage, Not Forgotten. Sign in with your own password.</p>
      {notice && !error && (
        <p className="adm-alert adm-alert--info" role="status" data-testid="signin-notice">
          {notice}
        </p>
      )}
      <form className="adm-form" onSubmit={submit} noValidate data-testid="signin-form">
        <div className="adm-field">
          <label htmlFor={passwordId} className="adm-label">
            Password
          </label>
          <input
            ref={inputRef}
            id={passwordId}
            className="adm-input"
            type={show ? 'text' : 'password'}
            name="password"
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            readOnly={busy}
          />
          {error && (
            <p id={errorId} className="adm-field__error" role="alert" data-testid="signin-error">
              {error}
            </p>
          )}
        </div>
        <label className="adm-check" htmlFor={showId}>
          <input id={showId} type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
          <span>Show password</span>
        </label>
        <button type="submit" className="btn btn-primary adm-auth__submit" disabled={busy} aria-busy={busy || undefined}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </AuthFrame>
  );
}

/** The admin needs the store server's own address (the sign-in cookie only works there). */
export function AdminElsewhere({ reason = 'preview' }: { reason?: 'preview' | 'no-server' }) {
  return (
    <AuthFrame title="Admin">
      <section data-testid="admin-elsewhere">
        <h1 className="adm-auth__title">The store admin lives on the store server</h1>
        <p className="adm-auth__lede">
          {reason === 'preview'
            ? 'This copy of the site is a preview. Orders, printing and settings are managed on the store server, where your sign-in works.'
            : 'This copy of the site has no order system behind it. Orders, printing and settings are managed on the store server.'}
        </p>
        <a className="btn btn-primary adm-auth__submit" href={STORE_ADMIN_URL}>
          Open the store admin
        </a>
        <p className="adm-auth__url">{STORE_ADMIN_URL.replace(/^https:\/\//, '')}</p>
      </section>
    </AuthFrame>
  );
}

/** The session check itself failed (not a sign-out): explain and offer a retry. */
export function AdminUnavailable({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <AuthFrame title="Admin">
      <h1 className="adm-auth__title">Could not reach the store</h1>
      <p className="adm-alert adm-alert--error" role="alert">
        {message}
      </p>
      <button type="button" className="btn btn-primary adm-auth__submit" onClick={onRetry}>
        Try again
      </button>
    </AuthFrame>
  );
}

export function AdminChecking() {
  return (
    <div className="adm-auth">
      <p className="adm-loading" role="status">
        <span className="adm-spinner" aria-hidden="true" />
        Opening the store admin…
      </p>
    </div>
  );
}
