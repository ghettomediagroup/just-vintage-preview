/** Primary navigation, shared by the header, the mobile menu and the footer. */
export interface NavItem {
  to: string;
  label: string;
  /** Match the path exactly (used for Home). */
  end?: boolean;
}

export const PRIMARY_NAV: NavItem[] = [
  { to: '/', label: 'Home', end: true },
  { to: '/collections/black-history', label: 'Black History Collection' },
  { to: '/collections/divine-nine', label: 'Divine Nine Founders' },
  { to: '/about', label: 'About' },
];

export const DESIGN_PATH = '/design';
export const SAVED_PATH = '/saved';
