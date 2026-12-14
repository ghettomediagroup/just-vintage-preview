# Store API contract (cart, checkout, orders, admin)

Modeled on the ShacreateSweets shop: the cart lives in the browser, a Cloudflare Worker re-prices
everything from its own data, stores the order in D1, and (in stripe mode) sends the shopper to Stripe
Checkout. Payment is confirmed by asking Stripe when the shopper returns and again whenever the admin
lists orders, so a closed tab never leaves an order stuck unpaid.

Types: `src/types/commerce.ts`. Client: `src/lib/api.ts`. Pricing: `src/lib/pricing.ts`.
Print spec builder: `src/lib/productionSpec.ts` (the Worker must use it so the order matches the preview).

## Hosting

- One Worker, `just-vintage`, on the GMG Cloudflare account (`1e64dde81e8ac8aadc4ae4b638a3b2a8`),
  at `https://just-vintage.ghettomediagroup.workers.dev`. It serves the built site from `dist/`
  (static assets, single-page-application fallback) and runs first only for `/api/*`.
- D1 database `just-vintage`, binding `DB`. Schema: `db/schema.sql`.
- The GitHub Pages copy (`https://ghettomediagroup.github.io/just-vintage-preview/`) is built with
  `VITE_API_BASE=https://just-vintage.ghettomediagroup.workers.dev`, so its cart and order pages call
  the Worker. CORS: the Worker allows origins in `ALLOWED_ORIGINS` (comma separated var) for the public
  endpoints only. Admin endpoints never send CORS headers; the admin only works on the Worker origin.

## Configuration

Vars: `APP_URL` (Worker origin), `ALLOWED_ORIGINS`.
Secrets (all optional except the admin pair):
- `ADMIN_PASSWORD`: owner sign-in password. `SESSION_SECRET`: HMAC key for the admin cookie.
- `PRODUCTION_PASSWORD` (optional): sign-in for the partner who prints and ships. Same admin, minus
  changing store settings. Must differ from `ADMIN_PASSWORD` or it is ignored.
- `OWNER_NAME`, `PRODUCTION_NAME` (optional): display names in the admin bar and on each order's
  history. Kept as secrets so personal names stay out of this public repository.
- `STRIPE_SECRET_KEY`: enables stripe mode (test or live key; a restricted key with Checkout
  Sessions write is enough). `STRIPE_API_BASE`: test only, points at a fake Stripe.
- `RESEND_KEY`, `OWNER_EMAIL`, `EMAIL_FROM`: order alert email to the owner. Fail-soft.

## Rules the Worker enforces

- Prices, totals, ink colors and every printed detail come from the server (settings in D1 plus the
  bundled catalog). Anything price-like in a request is ignored.
- Each item must be a complete, valid design: `sanitizeSelection` keeps every field, the garment is
  offered for the person's collection, the quote belongs to the person (or is that person's
  organization slogan), size is valid. Otherwise 409 with a clear message naming the person.
- 1 to 25 lines, qty 1 to 20 per line. Name required (1 to 80), valid email, phone optional (30).
- Shipping address required in demo and request modes, US only, all fields trimmed and length-limited,
  ZIP `^\d{5}(-\d{4})?$`, state a 2-letter US code.
- `acceptingOrders: false` closes checkout (409 "Ordering is paused right now.").
- Order ids: `JV-` plus 6 characters from `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`. Order token: 32 random hex.
- Rate limit: 10 checkouts per IP per 10 minutes; 10 order lookups per IP per 10 minutes;
  5 failed admin sign-ins per IP per 15 minutes. 429 with a friendly message.
- All responses `cache-control: no-store`, JSON errors as `{ "error": "Human sentence." }`.

## Public endpoints

### GET /api/config -> PublicConfig
`stripeReady` is true only when mode is stripe and `STRIPE_SECRET_KEY` is set.

### POST /api/checkout (CheckoutRequest) -> CheckoutResponse
- demo: order stored with status `paid`, `is_demo = 1`, `paid_at = now`, event "Demo order, no card
  charged". `redirect: null`.
- request: status `requested`, owner alerted. `redirect: null`.
- stripe (key present): status `pending_payment`, a Checkout Session is created and `redirect` is its
  URL. Session: `mode=payment`, one line item per design (name "Custom T-shirt: <person>", description
  "<garment>, size <size>: <quote, 80 chars>"), unit amounts from the server, a tax line when tax > 0,
  `shipping_options[0][shipping_rate_data]` fixed amount = computed shipping (display name "Standard
  shipping"), `shipping_address_collection[allowed_countries][0]=US`, `phone_number_collection[enabled]=true`,
  `allow_promotion_codes=true`, `customer_email`, `client_reference_id=<orderId>`, metadata order id,
  `payment_intent_data[description]` with the order id and item summary,
  `payment_intent_data[receipt_email]`, `expires_at` 1 hour from now,
  `success_url=<origin>/ordered?ref=<id>&t=<token>`, `cancel_url=<origin>/cart`, where origin is
  `returnOrigin` when allowed, else `APP_URL`. If Stripe fails, the order stays `pending_payment` and
  the response is 502 "We could not start the payment. Please try again."
- stripe mode without a key behaves like request mode.

### GET /api/orders/:id?t=<token> -> PublicOrder
404 unless the token matches (constant-time compare). Reconciles a `pending_payment` order with Stripe
first: paid -> `paid` (copy shipping name and address, phone and email from the session, amount and
discounts from `amount_total`/`total_details`), expired -> `cancelled` with an event.

### POST /api/orders/lookup { orderId, email } -> { order: PublicOrder, token }
Case-insensitive email match. Same 404 for unknown id and wrong email.

## Admin endpoints (cookie session)

Cookie `jv_admin` = `<expiry>.<hmac>`; HttpOnly, Secure, SameSite=Strict, Path=/api/admin, 12 hours.
All admin routes except login return 401 `{ "error": "Please sign in." }` without a valid cookie.
State-changing admin requests must come from the Worker origin (`Origin` header check).

- `POST /api/admin/login { password }` -> `{ signedIn, role, name }` and sets the cookie. The password
  decides the role: `owner` or `production` (constant-time compare against both).
- `POST /api/admin/logout`, `GET /api/admin/session -> { signedIn, role?, name? }`.
- Cookie `jv_admin=<role>.<expiry>.<hmac>`; the HMAC covers the role, expiry and a hash of that role's
  password, so changing one password signs out only that person.
- Admin changes to an order (status, tracking, notes) record `actorName` on the event. Customers never
  see it.
- `GET /api/admin/stats -> AdminStats`.
- `GET /api/admin/orders?status=open|all|<OrderStatus>&q=<text>` -> `{ orders: AdminOrderSummary[] }`,
  newest first, up to 200. `open` = everything except delivered and cancelled. `q` matches id, name,
  email, person names. Before listing, reconcile recent `pending_payment` orders with Stripe.
- `GET /api/admin/orders/:id -> AdminOrder`.
- `PATCH /api/admin/orders/:id { status?, carrier?, trackingNumber?, trackingUrl? } -> AdminOrder`.
  Allowed transitions: requested -> paid | cancelled; pending_payment -> cancelled; paid ->
  in_production | cancelled; in_production -> shipped | paid | cancelled; shipped -> delivered |
  in_production; delivered -> shipped. Moving to `shipped` requires carrier and tracking number
  (tracking URL built for USPS, UPS and FedEx when not given). Every change writes an event.
  Cancelling a paid Stripe order does not refund: the response is fine, the admin UI warns.
- `POST /api/admin/orders/:id/notes { text }` -> AdminOrder (internal note event, 1 to 1000 chars).
- `GET /api/admin/orders.csv` -> CSV of orders and items (one row per item; RFC 4180 quoting).
- `GET /api/admin/settings -> StoreSettings & { stripeConfigured, emailConfigured }`.
- `PUT /api/admin/settings (StoreSettings) -> StoreSettings`, validated with `pricingError`. Owner only:
  production gets 403 "Only the owner can change store settings."

## Customer-visible timeline

PublicOrder.timeline lists only status milestones (created, paid, in_production, shipped, delivered,
cancelled) with times. Internal notes and admin actions stay in AdminOrder.events.

## Running the API locally

The Worker lives in `worker/` (TypeScript, bundled by Wrangler) and is configured by `wrangler.jsonc`.
It imports the shared modules (`src/lib/productionSpec.ts`, `src/lib/pricing.ts`, `src/data/catalog.ts`),
so the order snapshot and the prices always match the storefront.

```bash
npx vite build        # the Worker serves dist/, so build the site once first
npm run db:local      # apply db/schema.sql to the local D1 in .wrangler/state
npm run dev:api       # http://localhost:8787 (API plus the built site)
npm run dev           # optional: Vite on :5173 proxies /api to :8787
```

Local secrets go in `.dev.vars` at the project root (git ignored). When `.dev.vars` exists Wrangler
stops reading `.env` for the Worker. Example:

```
ADMIN_PASSWORD="choose-a-local-password"
SESSION_SECRET="output of: openssl rand -hex 32"
# Optional:
# STRIPE_SECRET_KEY="sk_test_..."
# RESEND_KEY="re_..."
# OWNER_EMAIL="owner@example.com"
# EMAIL_FROM="Just Vintage, Not Forgotten <orders@example.com>"
```

Tests: `npm run test:api` starts its own `wrangler dev --local` on port 8787 with a temporary config,
`.dev.vars` and D1 state (the project's own `.dev.vars` and `.wrangler/state` are not touched), points
`STRIPE_API_BASE` and `RESEND_API_BASE` at a fake Stripe and Resend, and checks the behavior in this
document. If another server already uses port 8787, run `JV_API_TEST_PORT=8797 npm run test:api`.

Implementation notes:

- `STRIPE_API_BASE` and `RESEND_API_BASE` (test only) are honored only for `localhost` or `127.0.0.1`,
  so a stray value can never send a key to another host.
- `returnOrigin` may include the site's base path, for example
  `https://ghettomediagroup.github.io/just-vintage-preview/`; the origin must be in `ALLOWED_ORIGINS`.
  Stripe then returns the shopper to `<returnOrigin>/ordered?...` and `<returnOrigin>/cart`.
- `GET /api/admin/session` answers `{ "signedIn": false }` (200) without a cookie instead of 401, and
  `POST /api/admin/logout` always succeeds.
- `GET /api/admin/orders` with no `status` lists all orders.
- The admin same-origin check accepts an `Origin` equal to the request's own origin, to `APP_URL`, or
  whose host equals the `Host` header (so the admin also works through the Vite dev proxy).
- Stats: "today" is the UTC day; revenue counts paid, non-demo, non-cancelled orders.
- The customer timeline rewinds when a status repeats (for example shipped, then back to in production),
  so customers see the current path. Tracking shows on the public order only once it is shipped.
- CSV text cells that start with `=`, `+`, `-`, `@` or a tab get a leading apostrophe so spreadsheets do
  not run them as formulas.

Deploy checklist (lead): `npx wrangler d1 create just-vintage`, put its id in `wrangler.jsonc`,
`npx wrangler d1 execute just-vintage --remote --file db/schema.sql` (a database created before
2026-12-13 also needs `db/migrations/0002_event_actor_name.sql`), set the secrets with
`npx wrangler secret put <NAME>`, then `npm run build && npx wrangler deploy`.
