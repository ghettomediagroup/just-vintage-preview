import { useEffect, useLayoutEffect, useRef } from 'react';
import { Outlet, useLocation, useMatches, useNavigation } from 'react-router';
import { SITE_NAME, titleFromMatches } from './documentTitle';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';
import './Layout.css';

export const MAIN_ID = 'main';

/** Moves focus without scrolling (ScrollRestoration owns the scroll position). */
function focusElement(element: HTMLElement | null): boolean {
  if (!element) return false;
  if (!element.hasAttribute('tabindex')) {
    element.setAttribute('tabindex', '-1');
    element.classList.add('focus-target');
  }
  element.focus({ preventScroll: true });
  return true;
}

function hashTarget(hash: string): HTMLElement | null {
  if (!hash) return null;
  try {
    return document.getElementById(decodeURIComponent(hash.slice(1)));
  } catch {
    return null;
  }
}

/**
 * Root layout: skip link, header, routed page, footer, titles and focus handling.
 * Scroll restoration is part of the routed page (see RoutedPage).
 */
export function Layout() {
  const location = useLocation();
  const matches = useMatches();
  const routeTitle = titleFromMatches(matches);
  // True while the next page's code downloads after a click (pages such as the customizer load on demand).
  const loadingNextPage = useNavigation().state !== 'idle';

  // Route titles apply before paint, so a page can still refine its own title in an effect.
  useLayoutEffect(() => {
    document.title = routeTitle ?? SITE_NAME;
  }, [routeTitle, location.pathname]);

  // After a navigation, put keyboard and screen reader focus where the reader is taken:
  // the start of the new page, or the section an in-page link points to. Query-only
  // changes (the customizer keeps its state in the URL) leave focus alone.
  const previous = useRef<{ pathname: string; hash: string } | null>(null);
  useEffect(() => {
    const last = previous.current;
    previous.current = { pathname: location.pathname, hash: location.hash };
    if (!last) return; // first load: the browser starts at the top of the document
    if (location.hash && focusElement(hashTarget(location.hash))) return;
    if (last.pathname !== location.pathname) focusElement(document.getElementById(MAIN_ID));
  }, [location.key, location.pathname, location.hash]);

  return (
    <div className="site">
      <div className="route-progress" data-active={loadingNextPage} aria-hidden="true" />
      <a
        className="skip-link"
        href={`#${MAIN_ID}`}
        onClick={(event) => {
          event.preventDefault();
          const main = document.getElementById(MAIN_ID);
          focusElement(main);
          main?.scrollIntoView();
        }}
      >
        Skip to main content
      </a>
      <SiteHeader />
      <main id={MAIN_ID} tabIndex={-1} className="site-main">
        <Outlet />
      </main>
      <SiteFooter />
    </div>
  );
}
