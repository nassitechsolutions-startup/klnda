-- First-use guidance: which guided tours and "getting started" steps each user has finished or
-- dismissed.
--
-- Kept on the server rather than in the browser so a tour seen on a phone does not play again on a
-- laptop, and so the checklist steps nothing else records ("I checked my opening hours", "I shared
-- my booking link") survive a change of device.
--
-- One row per user and guide. `guide_key` is checked against an allowlist in the API
-- (server/src/lib/guides.ts) rather than a database enum, so adding a tour is a code change only.
-- The row carries no personal data beyond the user it belongs to, and goes with the user.
CREATE TABLE user_guides (
  user_id     uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  guide_key   text        NOT NULL CHECK (guide_key ~ '^[a-z][a-z0-9-]{1,63}$'),
  status      text        NOT NULL CHECK (status IN ('done', 'dismissed')),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, guide_key)
);
