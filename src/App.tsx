/**
 * Router and root layout. `routes` is exported so tests can mount the real
 * route tree with createMemoryRouter.
 *
 * The customizer, the saved designs page and the person pages (which draw the
 * live shirt preview) load on demand, so the home, collection and about pages
 * do not download the customizer and preview code up front. Their document
 * titles stay on the route (`handle`), so a title is set before a page's code
 * arrives, and a page whose code cannot be downloaded shows the error page
 * inside the layout.
 */
import { createBrowserRouter, type RouteObject } from 'react-router';
import { ROUTER_BASENAME } from './lib/basePath';
import { RouterProvider } from 'react-router/dom';
import { Layout } from './components/Layout';
import type { RouteHandle } from './components/documentTitle';
import { PageLoading } from './components/PageLoading';
import { RoutedPage } from './components/RoutedPage';
import { ensureInitialHistoryKey } from './components/scrollKey';
import { getPerson } from './data/catalog';
import { AboutPage } from './pages/AboutPage';
import { BlackHistoryPage } from './pages/BlackHistoryPage';
import { DivineNinePage } from './pages/DivineNinePage';
import { ErrorPage } from './pages/ErrorPage';
import { HomePage } from './pages/HomePage';
import { NotFoundPage } from './pages/NotFoundPage';

const handle = (title: RouteHandle['title']): RouteHandle => ({ title });

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <Layout />,
    errorElement: <ErrorPage standalone />,
    children: [
      {
        // The page plus scroll restoration, which starts only once the page (not the loading state) is shown.
        element: <RoutedPage />,
        // Errors inside a page (including a page whose code fails to download) render within the header and footer.
        errorElement: <ErrorPage />,
        // Shown inside the layout while an on-demand page's code downloads on the first visit.
        hydrateFallbackElement: <PageLoading />,
        children: [
          { index: true, element: <HomePage />, handle: handle('') },
          {
            path: 'collections/black-history',
            element: <BlackHistoryPage />,
            handle: handle('Black History Collection'),
          },
          {
            path: 'collections/divine-nine',
            element: <DivineNinePage />,
            handle: handle('Divine Nine Founders'),
          },
          {
            path: 'people/:personId',
            lazy: async () => ({ Component: (await import('./pages/PersonPage')).PersonPage }),
            handle: handle((params) => getPerson(params.personId)?.displayName ?? 'Person not found'),
          },
          {
            path: 'design',
            lazy: async () => ({ Component: (await import('./features/customizer/DesignPage')).DesignPage }),
            handle: handle('Design your shirt'),
          },
          {
            path: 'saved',
            lazy: async () => ({ Component: (await import('./features/customizer/SavedPage')).SavedPage }),
            handle: handle('Saved designs'),
          },
          { path: 'about', element: <AboutPage />, handle: handle('About') },
          {
            path: 'cart',
            lazy: async () => ({ Component: (await import('./features/shop/CartPage')).CartPage }),
            handle: handle('Your cart'),
          },
          {
            path: 'ordered',
            lazy: async () => ({ Component: (await import('./features/shop/OrderedPage')).OrderedPage }),
            handle: handle('Order confirmation'),
          },
          {
            path: 'orders',
            lazy: async () => ({ Component: (await import('./features/shop/TrackOrderPage')).TrackOrderPage }),
            handle: handle('Track your order'),
          },
          {
            path: 'orders/:orderId',
            lazy: async () => ({ Component: (await import('./features/shop/OrderPage')).OrderPage }),
            handle: handle((params) => `Order ${params.orderId ?? ''}`.trim()),
          },
          {
            path: 'size-guide',
            lazy: async () => ({ Component: (await import('./features/shop/policies/SizeGuidePage')).SizeGuidePage }),
            handle: handle('Size guide'),
          },
          {
            path: 'shipping-returns',
            lazy: async () => ({ Component: (await import('./features/shop/policies/ShippingReturnsPage')).ShippingReturnsPage }),
            handle: handle('Shipping and returns'),
          },
          {
            path: 'privacy',
            lazy: async () => ({ Component: (await import('./features/shop/policies/PrivacyPage')).PrivacyPage }),
            handle: handle('Privacy'),
          },
          {
            path: 'terms',
            lazy: async () => ({ Component: (await import('./features/shop/policies/TermsPage')).TermsPage }),
            handle: handle('Terms of sale'),
          },
          { path: '*', element: <NotFoundPage />, handle: handle('Page not found') },
        ],
      },
    ],
  },
  {
    // The store admin has its own layout (no storefront header or footer) and loads on demand.
    path: '/admin/*',
    lazy: async () => ({ Component: (await import('./features/admin/AdminApp')).AdminApp }),
    errorElement: <ErrorPage standalone />,
    hydrateFallbackElement: <PageLoading />,
    handle: handle('Store admin'),
  },
];

/*
 * On-demand pages use the function form of `lazy`. The object form ({ Component: () => ... }) records
 * that it has loaded by clearing the property on the shared route definition, so a second router
 * built from `routes` (in tests, or after a hot reload) could never load that page again.
 */
let browserRouter: ReturnType<typeof createBrowserRouter> | undefined;

function getBrowserRouter() {
  if (!browserRouter) {
    // Before the router reads history: a fresh page load gets its own scroll restoration key.
    ensureInitialHistoryKey();
    browserRouter = createBrowserRouter(routes, { basename: ROUTER_BASENAME });
  }
  return browserRouter;
}

export function App() {
  return <RouterProvider router={getBrowserRouter()} />;
}
