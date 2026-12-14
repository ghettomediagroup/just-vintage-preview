-- Just Vintage, Not Forgotten: orders database (Cloudflare D1).
-- Money is integer cents. Order items store a full print snapshot (JSON) copied at the time of sale,
-- so an order still reads correctly after the catalog changes.
-- No BEGIN/COMMIT in this file (D1 rejects them).

CREATE TABLE IF NOT EXISTS orders (
  id                 TEXT PRIMARY KEY,                -- JV-XXXXXX
  token              TEXT NOT NULL,                   -- secret for the customer's order link
  status             TEXT NOT NULL CHECK (status IN
                       ('pending_payment','requested','paid','in_production','shipped','delivered','cancelled')),
  mode               TEXT NOT NULL CHECK (mode IN ('demo','request','stripe')),
  is_demo            INTEGER NOT NULL DEFAULT 0,

  customer_name      TEXT NOT NULL,
  customer_email     TEXT NOT NULL,
  customer_phone     TEXT,
  shipping_json      TEXT,                            -- ShippingAddress
  notes              TEXT,

  subtotal_cents     INTEGER NOT NULL DEFAULT 0,
  shipping_cents     INTEGER NOT NULL DEFAULT 0,
  tax_cents          INTEGER NOT NULL DEFAULT 0,
  discount_cents     INTEGER NOT NULL DEFAULT 0,
  total_cents        INTEGER NOT NULL DEFAULT 0,
  production_text    TEXT NOT NULL DEFAULT '',

  stripe_session_id  TEXT UNIQUE,
  carrier            TEXT,
  tracking_number    TEXT,
  tracking_url       TEXT,
  notified_at        TEXT,

  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  paid_at            TEXT,
  shipped_at         TEXT,
  delivered_at       TEXT,
  cancelled_at       TEXT
);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_email ON orders (customer_email);

CREATE TABLE IF NOT EXISTS order_items (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id       TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  position       INTEGER NOT NULL,
  qty            INTEGER NOT NULL CHECK (qty > 0 AND qty <= 20),
  unit_price_cents INTEGER NOT NULL,
  snapshot_json  TEXT NOT NULL                        -- OrderItemSnapshot
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items (order_id, position);

CREATE TABLE IF NOT EXISTS order_events (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id  TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  type      TEXT NOT NULL CHECK (type IN ('created','status','note','tracking','payment','system')),
  status    TEXT,
  message   TEXT NOT NULL,
  actor     TEXT NOT NULL CHECK (actor IN ('customer','admin','system')),
  actor_name TEXT                                      -- admin events: who was signed in (owner or production)
);
CREATE INDEX IF NOT EXISTS idx_order_events_order ON order_events (order_id, at);

-- Owner-editable store settings (StoreSettings as JSON under key 'store').
CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

-- Simple fixed-window rate limiting (checkout, lookup, admin sign-in).
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket       TEXT PRIMARY KEY,                       -- e.g. 'checkout:<ip>:<window>'
  count        INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL                        -- unix seconds
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_expires ON rate_limits (expires_at);
