import type { ReactNode } from 'react';
import { NavLink, useLocation, type NavLinkProps } from 'react-router';
import { DESIGN_PATH } from './navigation';

export interface DesignLinkProps {
  className?: NavLinkProps['className'];
  children: ReactNode;
}

/**
 * "Design your shirt" link to the customizer, shared by the header, the mobile menu and the footer.
 *
 * On the customizer itself the address carries the design (/design?person=...), so a plain link
 * to /design would add a history entry that the customizer immediately turns back into the same
 * address, and the shopper's first Back press would seem to do nothing. There the link replaces
 * the current entry instead. It is a NavLink, so it is marked as the current page there.
 */
export function DesignLink({ className, children }: DesignLinkProps) {
  const { pathname } = useLocation();
  return (
    <NavLink to={DESIGN_PATH} replace={pathname === DESIGN_PATH} className={className}>
      {children}
    </NavLink>
  );
}
