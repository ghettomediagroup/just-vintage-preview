import { useEffect } from 'react';
import { Link, isRouteErrorResponse, useRouteError } from 'react-router';
import { useDocumentTitle } from '../components/documentTitle';
import './StatusPage.css';

const CHUNK_ERROR = /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk|Unable to preload CSS/i;
const RELOAD_KEY = 'jvnf.chunkReloadAt';

/**
 * Right after a site update, a page opened before the update may ask for code files that have
 * been replaced, or that have not reached every edge server yet. Reload once to pick up the
 * current files; a guard stops a reload loop if the files really are unavailable.
 */
function useReloadOnceAfterUpdate(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const isChunkError = CHUNK_ERROR.test(message);
  useEffect(() => {
    if (!isChunkError) return;
    try {
      const last = Number(window.sessionStorage.getItem(RELOAD_KEY) || 0);
      if (Date.now() - last < 30_000) return;
      window.sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    } catch {
      return;
    }
    window.location.reload();
  }, [isChunkError]);
}

/**
 * Shown when a page fails to render. Inside the layout it keeps the header and
 * footer; at the root it stands alone.
 */
export function ErrorPage({ standalone = false }: { standalone?: boolean }) {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  useReloadOnceAfterUpdate(error);
  useDocumentTitle(notFound ? 'Page not found' : 'Something went wrong');

  if (import.meta.env.DEV && error && !notFound) {
    console.error(error);
  }

  const content = (
    <section className="status-page container" aria-labelledby="error-title">
      <p className="eyebrow">{notFound ? 'Not found' : 'Something went wrong'}</p>
      <h1 id="error-title" className="status-page__title">
        {notFound ? 'We could not find that page.' : 'This page did not load.'}
      </h1>
      <p className="status-page__lede">
        {notFound
          ? 'The link may be out of date. Everything in the collections is still a click away.'
          : 'Please try again. Your saved designs are safe in this browser.'}
      </p>
      <div className="status-page__actions">
        {notFound ? null : (
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            Try again
          </button>
        )}
        <Link to="/" className={notFound ? 'btn btn-primary' : 'btn btn-secondary'}>
          Back to home
        </Link>
      </div>
    </section>
  );

  if (!standalone) return content;
  return (
    <main id="main" tabIndex={-1} className="status-page--standalone">
      {content}
    </main>
  );
}
