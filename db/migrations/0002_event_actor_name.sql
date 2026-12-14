-- 2026-12-13: record who made each admin change (owner or production partner).
-- Run once on databases created before this column was added to db/schema.sql:
--   npx wrangler d1 execute just-vintage --remote --file db/migrations/0002_event_actor_name.sql
ALTER TABLE order_events ADD COLUMN actor_name TEXT;
