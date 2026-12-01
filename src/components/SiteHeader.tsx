import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useMatch } from 'react-router';
import { getCollection, getPerson } from '../data/catalog';
import { useCartCount } from '../lib/cart';
import { useSavedDesignCount } from '../lib/storage';
import { DesignLink } from './DesignLink';
import { BagIcon, BookmarkIcon, CloseIcon, MenuIcon } from './Icons';
import { PRIMARY_NAV, SAVED_PATH } from './navigation';
import { Wordmark } from './Wordmark';
import './SiteHeader.css';

/** Matches the CSS breakpoint where the full navigation fits in the bar. */
const DESKTOP_QUERY = '(min-width: 68em)';

/** On a person page, the collection that person belongs to is the current section. */
function useSectionPath(): string | undefined {
  const match = useMatch('/people/:personId');
  const person = getPerson(match?.params.personId);
  return person ? getCollection(person.collection).path : undefined;
}

function SavedLink({ count, className }: { count: number; className: string }) {
  return (
    // The name starts with the visible text ("Saved 2") so voice control users can say what they see.
    <NavLink to={SAVED_PATH} className={className} aria-label={`Saved, ${count} ${count === 1 ? 'design' : 'designs'}`}>
      <BookmarkIcon className="site-saved__icon" />
      <span className="site-saved__label">Saved</span>{' '}
      <span className={count > 0 ? 'count-badge' : 'count-badge count-badge--empty'}>{count}</span>
    </NavLink>
  );
}

function CartLink({ count, className, testId }: { count: number; className: string; testId?: string }) {
  return (
    // Same pattern as Saved: the name starts with the visible text ("Cart 2").
    <NavLink to="/cart" className={className} data-testid={testId} aria-label={`Cart, ${count} ${count === 1 ? 'item' : 'items'}`}>
      <BagIcon className="site-saved__icon" />
      <span className="site-saved__label">Cart</span>{' '}
      <span className={count > 0 ? 'count-badge count-badge--cart' : 'count-badge count-badge--empty'}>{count}</span>
    </NavLink>
  );
}

export function SiteHeader() {
  const location = useLocation();
  const sectionPath = useSectionPath();
  const savedCount = useSavedDesignCount();
  const cartCount = useCartCount();
  const panelId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // The menu belongs to the history entry it was opened on, so any navigation
  // (including choosing a link inside the menu) closes it without an effect.
  const [openOnKey, setOpenOnKey] = useState<string | null>(null);
  const open = openOnKey === location.key;

  const close = useCallback((returnFocus: boolean) => {
    setOpenOnKey(null);
    if (returnFocus) toggleRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target) || toggleRef.current?.contains(target)) return;
      close(false);
    };
    const desktop = window.matchMedia?.(DESKTOP_QUERY);
    const onBreakpoint = (event: MediaQueryListEvent) => {
      if (event.matches) close(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    desktop?.addEventListener?.('change', onBreakpoint);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
      desktop?.removeEventListener?.('change', onBreakpoint);
    };
  }, [open, close]);

  return (
    <header className="site-header">
      <div className="container site-header__bar">
        <Link to="/" className="site-brand">
          <span className="visually-hidden">Just Vintage, Not Forgotten, home</span>
          <Wordmark size="md" className="site-brand__mark" />
        </Link>

        <nav className="site-nav site-nav--desktop" aria-label="Main">
          <ul className="site-nav__list" role="list">
            {PRIMARY_NAV.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    isActive || item.to === sectionPath ? 'site-nav__link is-active' : 'site-nav__link'
                  }
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="site-header__actions">
          <DesignLink className="btn btn-primary btn-small site-header__cta">Design your shirt</DesignLink>
          <SavedLink count={savedCount} className="site-saved" />
          <CartLink count={cartCount} className="site-saved site-cart" testId="header-cart" />
          <button
            ref={toggleRef}
            type="button"
            className="site-menu-toggle"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => (open ? close(false) : setOpenOnKey(location.key))}
          >
            {open ? <CloseIcon /> : <MenuIcon />}
            <span className="site-menu-toggle__label">Menu</span>
          </button>
        </div>
      </div>

      <div ref={panelRef} id={panelId} className="site-menu" hidden={!open}>
        <nav className="container site-menu__inner" aria-label="Main">
          <ul className="site-menu__list" role="list">
            {PRIMARY_NAV.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    isActive || item.to === sectionPath ? 'site-menu__link active' : 'site-menu__link'
                  }
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
          <div className="site-menu__actions">
            <DesignLink className="btn btn-primary site-menu__cta">Design your shirt</DesignLink>
            <SavedLink count={savedCount} className="btn btn-quiet site-menu__saved" />
            <CartLink count={cartCount} className="btn btn-quiet site-menu__saved site-menu__cart" testId="menu-cart" />
          </div>
        </nav>
      </div>
    </header>
  );
}
