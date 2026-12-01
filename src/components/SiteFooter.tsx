import { Link } from 'react-router';
import { useStoreConfig } from '../features/shop/useStoreConfig';
import { DesignLink } from './DesignLink';
import { PRIMARY_NAV, SAVED_PATH } from './navigation';
import { Wordmark } from './Wordmark';
import './SiteFooter.css';

const HELP_LINKS = [
  { to: '/orders', label: 'Track your order' },
  { to: '/size-guide', label: 'Size guide' },
  { to: '/shipping-returns', label: 'Shipping and returns' },
  { to: '/privacy', label: 'Privacy' },
  { to: '/terms', label: 'Terms' },
];

/** How ordering works right now, from the store settings (or why it is not open on this copy of the site). */
function OrderingNote() {
  const store = useStoreConfig();
  let line = '';
  if (store.offline) line = 'Online checkout is not open on this copy of the site.';
  else if (!store.loading && !store.config.acceptingOrders) line = 'Ordering is paused right now.';
  else if (!store.loading && store.effectiveMode === 'demo') line = 'This is a preview store: orders placed here are demo orders and no card is charged.';
  else if (!store.loading && store.effectiveMode === 'request') line = 'Place an order and we email you a secure payment link to confirm it.';
  else if (!store.loading && store.effectiveMode === 'stripe') line = 'Card payments are handled securely by Stripe.';
  return (
    <p>
      Every shirt is printed to order. {line ? `${line} ` : ''}Your cart and the designs you save stay in this browser on this
      device until you order.
    </p>
  );
}

export function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="site-footer">
      <div className="container site-footer__inner">
        <div className="site-footer__brand">
          <Link to="/" className="site-footer__mark">
            <span className="visually-hidden">Just Vintage, Not Forgotten, home</span>
            <Wordmark size="lg" />
          </Link>
          <p className="site-footer__tagline">
            Vintage tees printed with documented words from Black history, and the people who spoke them.
          </p>
        </div>

        <nav className="site-footer__nav" aria-label="Footer">
          <div className="site-footer__group">
            <h2 className="site-footer__heading">Explore</h2>
            <ul role="list">
              {PRIMARY_NAV.map((item) => (
                <li key={item.to}>
                  <Link to={item.to}>{item.label}</Link>
                </li>
              ))}
            </ul>
          </div>
          <div className="site-footer__group">
            <h2 className="site-footer__heading">Make it yours</h2>
            <ul role="list">
              <li>
                <DesignLink>Design your shirt</DesignLink>
              </li>
              <li>
                <Link to={SAVED_PATH}>Saved designs</Link>
              </li>
              <li>
                <Link to="/about#quotes">How quotes are chosen</Link>
              </li>
              <li>
                <Link to="/about#images">Image notes and credits</Link>
              </li>
            </ul>
          </div>
          <div className="site-footer__group">
            <h2 className="site-footer__heading">Help</h2>
            <ul role="list">
              {HELP_LINKS.map((item) => (
                <li key={item.to}>
                  <Link to={item.to}>{item.label}</Link>
                </li>
              ))}
            </ul>
          </div>
        </nav>

        <div className="site-footer__note">
          <h2 className="site-footer__heading">Before you order</h2>
          <OrderingNote />
        </div>
      </div>
      <div className="container">
        {/* The rule sits on this inner block, so it spans the content width, not the side gutters. */}
        <div className="site-footer__legal">
          <p>© {year} Just Vintage, Not Forgotten. Shirt images are concept mockups.</p>
        </div>
      </div>
    </footer>
  );
}
