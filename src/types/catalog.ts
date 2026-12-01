/**
 * Catalog and design types for Just Vintage, Not Forgotten.
 *
 * The catalog is static data kept apart from the UI (see src/data/catalog/*.json).
 * Every person, quote, organization, garment and ink has a stable string ID.
 * IDs are lowercase kebab-case ASCII and must never be renamed once published,
 * because saved designs and share links reference them.
 */

export type CollectionId = 'black-history' | 'divine-nine';

export type OrganizationId =
  | 'alpha-phi-alpha'
  | 'alpha-kappa-alpha'
  | 'kappa-alpha-psi'
  | 'omega-psi-phi'
  | 'delta-sigma-theta'
  | 'phi-beta-sigma'
  | 'zeta-phi-beta'
  | 'sigma-gamma-rho'
  | 'iota-phi-theta';

export interface PaletteColor {
  name: string;
  hex: string;
}

export interface Organization {
  id: OrganizationId;
  /** Short display name, e.g. "Omega Psi Phi". */
  name: string;
  /** Full legal name, e.g. "Omega Psi Phi Fraternity, Inc." */
  legalName: string;
  kind: 'fraternity' | 'sorority';
  /** Printed on the wearer's RIGHT sleeve (screen left when facing the shirt). */
  foundingYear: number;
  /** ISO date, e.g. "1911-11-17", when documented. */
  foundingDate?: string;
  /** Where the organization was founded, e.g. "Howard University, Washington, D.C." */
  foundedAt?: string;
  /** Exact Greek capital letters (Unicode Greek block). Printed on the wearer's LEFT sleeve. */
  greekLetters: string;
  /** Official organization colors. */
  palette: PaletteColor[];
  /** Garment used on the approved mockup for this organization. */
  signatureGarmentId: string;
  /** Ink IDs to try first for this organization's designs, in order of preference. */
  inkPreference: string[];
  /** Optional ink IDs for portraits on this organization's designs (Omega prints portraits in old gold). */
  portraitInkPreference?: string[];
  /** Collective name for the founders, e.g. "Seven Jewels", when one is used. */
  founderGroupName?: string;
  officialSiteUrl?: string;
  /** Source for founding year (National Pan-Hellenic Council history page). */
  historySourceUrl: string;
  /** Source for the founder roster. */
  founderRosterUrl?: string;
}

/**
 * A standalone portrait prepared for screen printing.
 * Both files are alpha masks (white RGB, alpha = ink coverage), rendered with
 * CSS mask-image over a solid ink color so the portrait always matches the ink.
 */
export interface PortraitAsset {
  /** Mask for LIGHT ink on a DARK garment (highlights carry ink). */
  light: string;
  /** Mask for DARK ink on a LIGHT garment (shadows carry ink). */
  dark: string;
  /** Meaningful alt text, e.g. "Halftone portrait of Frederick Douglass". */
  alt: string;
  /** Photo credit line, e.g. "Library of Congress, Prints and Photographs Division". */
  credit: string;
  /** Page documenting the original photo and its rights status. */
  sourceUrl: string;
  /** Rights statement, e.g. "Public domain". */
  license: string;
}

/** Position of a person's shirt on an approved collage (0-based, row-major). */
export interface CollageRef {
  collageId: string;
  slot: number;
}

export interface Person {
  id: string;
  displayName: string;
  collection: CollectionId;
  /** Divine Nine founders only. */
  organizationId?: OrganizationId;
  born?: number;
  died?: number;
  /** Short descriptor, e.g. "Writer and activist" or "Founder of Omega Psi Phi". */
  role?: string;
  /** Short factual biography (1 to 3 sentences). */
  bio: string;
  bioSourceUrl?: string;
  /** Divine Nine founders: a source that confirms founder status. */
  founderSourceUrl?: string;
  /** Optional standalone portrait. When absent, the preview is type-only. */
  portrait?: PortraitAsset;
  /** Approved mockup crop for this person, when they appear on an approved collage. */
  mockup?: CollageRef & { image: string };
  /** Garment from the approved mockup (or the organization's signature garment). */
  defaultGarmentId: string;
  /** The quote printed on the approved design, when it is documented. */
  featuredQuoteId?: string;
  /** Shown in the quote step when this person has no documented personal quote yet. */
  noQuoteNote?: string;
  /** Caption for the approved mockup when its printed line differs from the documented quote. */
  mockupNote?: string;
}

export type QuoteType = 'personal' | 'excerpt' | 'organization-slogan';

export interface Quote {
  id: string;
  /** Exact text as printed (typographic apostrophes allowed). */
  text: string;
  type: QuoteType;
  /** Required for 'personal' and 'excerpt'. Never set for 'organization-slogan'. */
  personId?: string;
  /** Required for 'organization-slogan'. */
  organizationId?: OrganizationId;
  /** Required for 'organization-slogan', e.g. "Sigma Gamma Rho slogan". */
  label?: string;
  sourceUrl: string;
  /** Human-readable source, e.g. "West India Emancipation speech, August 3, 1857". */
  sourceTitle: string;
  /** Where and when it was said or written; for excerpts, the fuller passage or work. */
  context?: string;
  /** True when this is the line printed on the approved mockup. */
  onApprovedDesign?: boolean;
  /** Supplied in the owner's brief but not fully confirmed by our fact-check (see docs/quote-audit.md). */
  ownerSupplied?: boolean;
}

export interface Garment {
  id: string;
  name: string;
  hex: string;
  collections: CollectionId[];
  /** Default inks for this garment, in order of preference. */
  inkPreference: string[];
  /** Optional portrait inks for this garment. Default: near black on light garments, cream on dark ones. */
  portraitInkPreference?: string[];
}

export interface Ink {
  id: string;
  name: string;
  hex: string;
}

export interface CollageImage {
  src: string;
  srcSet: string;
  width: number;
  height: number;
}

export interface Collage {
  id: string;
  collection: CollectionId;
  title: string;
  description: string;
  image: CollageImage;
  /** Path of the untouched original in design-kit/. */
  original: string;
  /** People in slot order (row-major, left to right, top to bottom). */
  personIds: string[];
  organizationIds?: OrganizationId[];
  alt: string;
  /** Crop of the inside-collar detail shown at the bottom of the collage. */
  collarImage?: string;
}

export type SizeId = 'S' | 'M' | 'L' | 'XL' | '2XL' | '3XL';

export interface Size {
  id: SizeId;
  label: string;
}

export interface CollectionInfo {
  id: CollectionId;
  /** e.g. "Black History" */
  name: string;
  /** e.g. "Black History Collection" */
  title: string;
  description: string;
  path: string;
}

/** What a shopper chooses. This is exactly what gets saved and shared. */
export interface DesignSelection {
  personId: string;
  quoteId: string;
  garmentId: string;
  size: SizeId;
}

/** In-progress selection while the shopper is still choosing. */
export type DraftSelection = Partial<DesignSelection>;

export interface SavedDesign extends DesignSelection {
  id: string;
  schemaVersion: 1;
  createdAt: string;
  updatedAt: string;
}

export type InkMode = 'light-on-dark' | 'dark-on-light';

export interface SleeveMarks {
  /** Founding year. Wearer's RIGHT sleeve = screen LEFT when facing the shirt. */
  wearerRight: string;
  /** Exact Greek letters. Wearer's LEFT sleeve = screen RIGHT when facing the shirt. */
  wearerLeft: string;
}

/** Everything the preview needs, resolved from a selection and the catalog. */
export interface ResolvedDesign {
  person: Person;
  /** Undefined until a compatible quote is chosen. */
  quote?: Quote;
  organization?: Organization;
  garment: Garment;
  /** Ink for the quote, attribution, sleeve marks and collar print (at least 4.5:1). */
  ink: Ink & { contrast: number };
  inkMode: InkMode;
  /**
   * Ink for the portrait. The approved mockups print portraits in a neutral ink (near black on
   * light garments, cream on dark ones) even when the quote is colored, e.g. brick red quote with
   * a near-black portrait on Sand. At least 3:1 (WCAG non-text contrast).
   */
  portraitInk: Ink & { contrast: number };
  /** Picks the portrait mask: portrait.light when 'light-on-dark', portrait.dark otherwise. */
  portraitInkMode: InkMode;
  size?: SizeId;
  /** Divine Nine designs only. Undefined for Black History designs (plain sleeves). */
  sleeves?: SleeveMarks;
}

export type PreviewView = 'front' | 'sleeves' | 'collar';
