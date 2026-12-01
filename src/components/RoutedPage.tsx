import { Outlet, ScrollRestoration } from 'react-router';
import { getScrollKey } from './scrollKey';

/**
 * The routed page, with scroll restoration.
 *
 * Scroll restoration lives here, in the page route, rather than in the layout. On a first visit
 * to a page whose code loads on demand (the customizer, saved designs, person pages), React Router
 * shows the loading state in place of this element. Restoring a saved position against that
 * short loading state would leave the page near the top (the browser clamps the position to the
 * shorter page), so restoration starts only once the page itself is on screen.
 */
export function RoutedPage() {
  return (
    <>
      <Outlet />
      <ScrollRestoration getKey={getScrollKey} />
    </>
  );
}
