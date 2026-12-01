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

  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;

  STRIPE_SECRET_KEY?: string;
  /** Test only: a fake Stripe on localhost. */
  STRIPE_API_BASE?: string;

  RESEND_KEY?: string;
  OWNER_EMAIL?: string;
  EMAIL_FROM?: string;
  /** Test only: a fake Resend on localhost. */
  RESEND_API_BASE?: string;
}
