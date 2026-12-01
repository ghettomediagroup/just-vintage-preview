import { Link } from 'react-router';
import { DesignLink } from './DesignLink';
import { PRIMARY_NAV, SAVED_PATH } from './navigation';
import { Wordmark } from './Wordmark';
import './SiteFooter.css';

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
        </nav>

        <div className="site-footer__note">
          <h2 className="site-footer__heading">Before you order</h2>
          <p>
            Online checkout is not open yet. Designs you save stay in this browser on this device and are not sent
            anywhere.
          </p>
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
