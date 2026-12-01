import { Link } from 'react-router';
import './StatusPage.css';

export function NotFoundPage() {
  return (
    <section className="status-page container" aria-labelledby="not-found-title">
      <p className="eyebrow">Page not found</p>
      <h1 id="not-found-title" className="status-page__title">
        We could not find that page.
      </h1>
      <p className="status-page__lede">
        The link may be out of date or mistyped. The collections, the customizer and your saved designs are all still here.
      </p>
      <div className="status-page__actions">
        <Link to="/" className="btn btn-primary">
          Back to home
        </Link>
        <Link to="/design" className="btn btn-secondary">
          Design your shirt
        </Link>
      </div>
      <nav className="status-page__links" aria-label="Popular pages">
        <h2>Popular pages</h2>
        <ul role="list">
          <li>
            <Link to="/collections/black-history">Black History Collection</Link>
          </li>
          <li>
            <Link to="/collections/divine-nine">Divine Nine Founders</Link>
          </li>
          <li>
            <Link to="/saved">Saved designs</Link>
          </li>
          <li>
            <Link to="/about">About</Link>
          </li>
        </ul>
      </nav>
    </section>
  );
}
