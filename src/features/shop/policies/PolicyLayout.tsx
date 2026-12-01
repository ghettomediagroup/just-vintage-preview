/** Shared layout for the shop help pages: size guide, shipping and returns, privacy, terms. */
import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import '../shop.css';

export const POLICY_LINKS = [
  { to: '/orders', label: 'Track your order' },
  { to: '/size-guide', label: 'Size guide' },
  { to: '/shipping-returns', label: 'Shipping and returns' },
  { to: '/privacy', label: 'Privacy' },
  { to: '/terms', label: 'Terms of sale' },
] as const;

export function PolicyLayout({
  eyebrow = 'Shop help',
  title,
  lede,
  children,
  testId,
}: {
  eyebrow?: string;
  title: string;
  lede?: ReactNode;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div className="policy-page" data-testid={testId}>
      <div className="page-intro policy-intro paper-grain">
        <div className="container">
          <p className="eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          {lede ? <p className="lede">{lede}</p> : null}
        </div>
      </div>
      <div className="container policy-layout">
        <div className="policy-content">{children}</div>
        <nav className="policy-nav" aria-label="Shop help">
          <h2 className="policy-nav__title">Shop help</h2>
          <ul role="list">
            {POLICY_LINKS.map((link) => (
              <li key={link.to}>
                <NavLink to={link.to} end>
                  {link.label}
                </NavLink>
              </li>
            ))}
          </ul>
          <Link className="btn btn-primary btn-small policy-nav__cta" to="/design">
            Design your shirt
          </Link>
        </nav>
      </div>
    </div>
  );
}

export function PolicySection({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  const headingId = `${id ?? title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-title`;
  return (
    <section id={id} className="policy-section" aria-labelledby={headingId}>
      <h2 id={headingId}>{title}</h2>
      {children}
    </section>
  );
}
