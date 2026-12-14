/**
 * Bindings, vars and secrets the Worker reads. See docs/COMMERCE-API.md, "Configuration".
 */
export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;

  /** The Worker's public origin, e.g. https://just-vintage.ghettomediagroup.workers.dev */
  APP_URL?: string;
  /** Comma separated origins allowed to call the public endpoints from another site. */
  ALLOWED_ORIGINS?: string;

  /** Owner sign-in: everything, including store settings. */
  ADMIN_PASSWORD?: string;
  /** Optional production partner sign-in: orders, printing and shipping, no store settings. */
  PRODUCTION_PASSWORD?: string;
  SESSION_SECRET?: string;
  /** Display names shown in the admin and on each order's history. */
  OWNER_NAME?: string;
  PRODUCTION_NAME?: string;

  STRIPE_SECRET_KEY?: string;
  /** Test only: a fake Stripe on localhost. */
  STRIPE_API_BASE?: string;

  RESEND_KEY?: string;
  OWNER_EMAIL?: string;
  EMAIL_FROM?: string;
  /** Test only: a fake Resend on localhost. */
  RESEND_API_BASE?: string;
}
