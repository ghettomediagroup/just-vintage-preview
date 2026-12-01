/**
 * Checkout form rules. They mirror what the store API enforces (docs/COMMERCE-API.md), so most
 * mistakes are caught before anything is sent; the server still has the final say.
 */
import { BASE_URL } from '../../lib/basePath';
import { MAX_CART_LINES, MAX_QTY_PER_LINE } from '../../lib/pricing';
import type { CartLine, CheckoutRequest, PaymentMode } from '../../types/commerce';

/** US states and the District of Columbia, by postal code. */
export const US_STATES: ReadonlyArray<readonly [code: string, name: string]> = [
  ['AL', 'Alabama'],
  ['AK', 'Alaska'],
  ['AZ', 'Arizona'],
  ['AR', 'Arkansas'],
  ['CA', 'California'],
  ['CO', 'Colorado'],
  ['CT', 'Connecticut'],
  ['DE', 'Delaware'],
  ['DC', 'District of Columbia'],
  ['FL', 'Florida'],
  ['GA', 'Georgia'],
  ['HI', 'Hawaii'],
  ['ID', 'Idaho'],
  ['IL', 'Illinois'],
  ['IN', 'Indiana'],
  ['IA', 'Iowa'],
  ['KS', 'Kansas'],
  ['KY', 'Kentucky'],
  ['LA', 'Louisiana'],
  ['ME', 'Maine'],
  ['MD', 'Maryland'],
  ['MA', 'Massachusetts'],
  ['MI', 'Michigan'],
  ['MN', 'Minnesota'],
  ['MS', 'Mississippi'],
  ['MO', 'Missouri'],
  ['MT', 'Montana'],
  ['NE', 'Nebraska'],
  ['NV', 'Nevada'],
  ['NH', 'New Hampshire'],
  ['NJ', 'New Jersey'],
  ['NM', 'New Mexico'],
  ['NY', 'New York'],
  ['NC', 'North Carolina'],
  ['ND', 'North Dakota'],
  ['OH', 'Ohio'],
  ['OK', 'Oklahoma'],
  ['OR', 'Oregon'],
  ['PA', 'Pennsylvania'],
  ['RI', 'Rhode Island'],
  ['SC', 'South Carolina'],
  ['SD', 'South Dakota'],
  ['TN', 'Tennessee'],
  ['TX', 'Texas'],
  ['UT', 'Utah'],
  ['VT', 'Vermont'],
  ['VA', 'Virginia'],
  ['WA', 'Washington'],
  ['WV', 'West Virginia'],
  ['WI', 'Wisconsin'],
  ['WY', 'Wyoming'],
];

/** US territories and military mail codes, which the store also ships to. */
export const US_TERRITORIES: ReadonlyArray<readonly [code: string, name: string]> = [
  ['AS', 'American Samoa'],
  ['GU', 'Guam'],
  ['MP', 'Northern Mariana Islands'],
  ['PR', 'Puerto Rico'],
  ['VI', 'U.S. Virgin Islands'],
  ['AA', 'Armed Forces Americas (AA)'],
  ['AE', 'Armed Forces Europe (AE)'],
  ['AP', 'Armed Forces Pacific (AP)'],
];

const STATE_CODES = new Set([...US_STATES, ...US_TERRITORIES].map(([code]) => code));

/** Length limits, matching the API. */
export const LIMITS = {
  name: 80,
  email: 254,
  phone: 30,
  line1: 100,
  line2: 100,
  city: 60,
  notes: 500,
} as const;

export const ZIP_PATTERN = /^\d{5}(-\d{4})?$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface CheckoutFields {
  name: string;
  email: string;
  phone: string;
  shipName: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
  notes: string;
  /** "I understand each shirt is printed to order." */
  acknowledged: boolean;
}

export type FieldName = keyof CheckoutFields;

export const EMPTY_FIELDS: CheckoutFields = {
  name: '',
  email: '',
  phone: '',
  shipName: '',
  line1: '',
  line2: '',
  city: '',
  state: '',
  postalCode: '',
  notes: '',
  acknowledged: false,
};

/** Fields in the order they appear on the page (the error summary lists errors in this order). */
export const FIELD_ORDER: FieldName[] = [
  'name',
  'email',
  'phone',
  'shipName',
  'line1',
  'line2',
  'city',
  'state',
  'postalCode',
  'notes',
  'acknowledged',
];

/** Labels used in the error summary. */
export const FIELD_LABELS: Record<FieldName, string> = {
  name: 'Full name',
  email: 'Email',
  phone: 'Phone',
  shipName: 'Name on the package',
  line1: 'Street address',
  line2: 'Apartment, suite or unit',
  city: 'City',
  state: 'State',
  postalCode: 'ZIP code',
  notes: 'Order notes',
  acknowledged: 'Printed to order',
};

export type FieldErrors = Partial<Record<FieldName, string>>;

/** True when the shopper types a shipping address on this site (Stripe collects it in stripe mode). */
export function needsAddress(mode: PaymentMode): boolean {
  return mode !== 'stripe';
}

/** Normalizes a ZIP: digits, plus an optional dash and four digits. */
export function cleanZip(value: string): string {
  const trimmed = value.trim();
  const digits = trimmed.replace(/[^\d]/g, '');
  if (/^\d{9}$/.test(digits) && !trimmed.includes('-')) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return trimmed;
}

/** One field's problem, or undefined when it is fine. */
export function validateField(field: FieldName, fields: CheckoutFields, mode: PaymentMode): string | undefined {
  const value = typeof fields[field] === 'string' ? (fields[field] as string).trim() : '';
  const address = needsAddress(mode);
  switch (field) {
    case 'name':
      if (!value) return 'Enter your full name.';
      if (value.length > LIMITS.name) return `Use ${LIMITS.name} characters or fewer.`;
      return undefined;
    case 'email':
      if (!value) return 'Enter your email address, so we can send updates about your order.';
      if (value.length > LIMITS.email || !EMAIL_PATTERN.test(value)) return 'Enter an email address like name@example.com.';
      return undefined;
    case 'phone':
      if (value.length > LIMITS.phone) return `Use ${LIMITS.phone} characters or fewer.`;
      return undefined;
    case 'shipName':
      if (!address) return undefined;
      if (!value) return 'Enter the name for the package.';
      if (value.length > LIMITS.name) return `Use ${LIMITS.name} characters or fewer.`;
      return undefined;
    case 'line1':
      if (!address) return undefined;
      if (!value) return 'Enter the street address.';
      if (value.length > LIMITS.line1) return `Use ${LIMITS.line1} characters or fewer.`;
      return undefined;
    case 'line2':
      if (!address) return undefined;
      if (value.length > LIMITS.line2) return `Use ${LIMITS.line2} characters or fewer.`;
      return undefined;
    case 'city':
      if (!address) return undefined;
      if (!value) return 'Enter the city.';
      if (value.length > LIMITS.city) return `Use ${LIMITS.city} characters or fewer.`;
      return undefined;
    case 'state':
      if (!address) return undefined;
      if (!STATE_CODES.has(value)) return 'Choose a state.';
      return undefined;
    case 'postalCode':
      if (!address) return undefined;
      if (!value) return 'Enter the ZIP code.';
      if (!ZIP_PATTERN.test(cleanZip(value))) return 'Enter a 5-digit ZIP code, like 60615 or 60615-1234.';
      return undefined;
    case 'notes':
      if (value.length > LIMITS.notes) return `Keep notes to ${LIMITS.notes} characters or fewer.`;
      return undefined;
    case 'acknowledged':
      return fields.acknowledged ? undefined : 'Please confirm you understand each shirt is printed to order.';
  }
}

export function validateCheckout(fields: CheckoutFields, mode: PaymentMode): FieldErrors {
  const errors: FieldErrors = {};
  for (const field of FIELD_ORDER) {
    const error = validateField(field, fields, mode);
    if (error) errors[field] = error;
  }
  return errors;
}

/** Problems with the cart itself (the cart store already keeps these in range). */
export function cartProblem(lines: CartLine[]): string | null {
  if (lines.length === 0) return 'Your cart is empty.';
  if (lines.length > MAX_CART_LINES) return `Your cart can hold up to ${MAX_CART_LINES} different designs.`;
  if (lines.some((l) => l.qty < 1 || l.qty > MAX_QTY_PER_LINE)) return `Each design can be ordered 1 to ${MAX_QTY_PER_LINE} times.`;
  return null;
}

/**
 * Where this copy of the site lives, so Stripe returns the shopper to the same place: the origin
 * plus the base path (for example https://ghettomediagroup.github.io/just-vintage-preview/).
 * The API keeps the path and returns the shopper to <returnOrigin>/ordered and <returnOrigin>/cart.
 */
export function siteRoot(origin: string = window.location.origin): string {
  return `${origin}${BASE_URL}`;
}

export function buildCheckoutRequest(lines: CartLine[], fields: CheckoutFields, mode: PaymentMode): CheckoutRequest {
  const trim = (s: string) => s.trim();
  const phone = trim(fields.phone);
  const notes = trim(fields.notes);
  const request: CheckoutRequest = {
    items: lines.map(({ personId, quoteId, garmentId, size, qty }) => ({ personId, quoteId, garmentId, size, qty })),
    customer: { name: trim(fields.name), email: trim(fields.email), ...(phone ? { phone } : {}) },
    returnOrigin: siteRoot(),
  };
  if (needsAddress(mode)) {
    const line2 = trim(fields.line2);
    request.shipping = {
      name: trim(fields.shipName),
      line1: trim(fields.line1),
      ...(line2 ? { line2 } : {}),
      city: trim(fields.city),
      state: trim(fields.state),
      postalCode: cleanZip(fields.postalCode),
      country: 'US',
    };
  }
  if (notes) request.notes = notes;
  return request;
}

/* ---------- Checkout draft (this tab only) ---------- */

const DRAFT_KEY = 'jvnf.v1.checkoutDraft';

/**
 * What the shopper has typed, kept in this tab (sessionStorage) so leaving the page, or coming back
 * from Stripe with Cancel, does not lose it. Cleared when an order is placed or the tab closes.
 */
export function loadCheckoutDraft(): CheckoutFields {
  try {
    const raw = window.sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return EMPTY_FIELDS;
    const parsed = JSON.parse(raw) as Partial<Record<FieldName, unknown>>;
    const fields: CheckoutFields = { ...EMPTY_FIELDS };
    for (const key of FIELD_ORDER) {
      if (key === 'acknowledged') continue;
      const value = parsed[key];
      if (typeof value === 'string') fields[key] = value.slice(0, 600);
    }
    return fields;
  } catch {
    return EMPTY_FIELDS;
  }
}

export function saveCheckoutDraft(fields: CheckoutFields): void {
  try {
    // The acknowledgement is asked again on each visit.
    const rest: Partial<Record<FieldName, string>> = {};
    for (const key of FIELD_ORDER) if (key !== 'acknowledged') rest[key] = fields[key];
    window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(rest));
  } catch {
    /* storage blocked */
  }
}

export function clearCheckoutDraft(): void {
  try {
    window.sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    /* ignore */
  }
}
