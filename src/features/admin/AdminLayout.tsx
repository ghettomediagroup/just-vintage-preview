/** Admin chrome: brand bar with "Admin", navigation (Orders shows how many orders wait to print), sign out. */
import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { Wordmark } from '../../components/Wordmark';
import { BASE_URL } from '../../lib/basePath';
import { errorMessage, useAdmin } from './adminContext';
import { DashboardIcon, OrdersIcon, SettingsIcon, SignOutIcon, StoreIcon } from './icons';

const navClass = ({ isActive }: { isActive: boolean }) => (isActive ? 'adm-nav__link is-active' : 'adm-nav__link');

export function AdminLayout() {
  const { toPrint, signOut, role, userName } = useAdmin();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  async function handleSignOut() {
    setSigningOut(true);
    setSignOutError(null);
    try {
      await signOut();
    } catch (err) {
      setSignOutError(`Could not sign out. ${errorMessage(err)}`);
      setSigningOut(false);
    }
  }

  return (
    <div className="adm" data-testid="admin-shell">
      <a
        className="skip-link"
        href="#adm-main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('adm-main')?.focus();
        }}
      >
        Skip to main content
      </a>
      <header className="adm-bar">
        <div className="adm-bar__inner">
          <Link to="/admin" className="adm-brand">
            <span className="visually-hidden">Just Vintage, Not Forgotten admin, dashboard</span>
            <Wordmark size="sm" className="adm-brand__mark" />
            <span className="adm-brand__tag" aria-hidden="true">
              Admin
            </span>
          </Link>

          <nav className="adm-nav" aria-label="Admin">
            <ul className="adm-nav__list" role="list">
              <li>
                <NavLink to="/admin" end className={navClass}>
                  <DashboardIcon className="adm-nav__icon" />
                  <span>Dashboard</span>
                </NavLink>
              </li>
              <li>
                <NavLink to="/admin/orders" className={navClass} data-testid="nav-orders">
                  <OrdersIcon className="adm-nav__icon" />
                  <span>Orders</span>
                  {toPrint ? (
                    <span className="adm-badge" data-testid="to-print-badge">
                      <span aria-hidden="true">{toPrint}</span>
                      <span className="visually-hidden">, {toPrint} to print</span>
                    </span>
                  ) : null}
                </NavLink>
              </li>
              {role === 'owner' && (
                <li>
                  <NavLink to="/admin/settings" className={navClass} data-testid="nav-settings">
                    <SettingsIcon className="adm-nav__icon" />
                    <span>Settings</span>
                  </NavLink>
                </li>
              )}
              <li>
                <a href={BASE_URL} className="adm-nav__link" target="_blank" rel="noopener">
                  <StoreIcon className="adm-nav__icon" />
                  <span>View store</span>
                  <span className="visually-hidden"> (opens in a new tab)</span>
                </a>
              </li>
            </ul>
          </nav>

          <p className="adm-whoami" data-testid="signed-in-as">
            <span className="adm-whoami__name">{userName}</span>
            <span className="adm-whoami__role">{role === 'owner' ? 'Owner' : 'Production'}</span>
          </p>
          <button type="button" className="adm-signout" onClick={handleSignOut} disabled={signingOut} data-testid="sign-out">
            <SignOutIcon className="adm-nav__icon" />
            <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
          </button>
        </div>
      </header>
      {signOutError && (
        <p className="adm-alert adm-alert--error adm-container" role="alert">
          {signOutError}
        </p>
      )}
      <main id="adm-main" className="adm-main" tabIndex={-1}>
        <div className="adm-container">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
