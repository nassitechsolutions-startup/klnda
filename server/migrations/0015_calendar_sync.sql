-- Google Calendar synchronisation (spec §8.5): what the tables of migration 0003 lacked to run it.
--
-- calendar_integrations gains:
--   calendar_name        the linked calendar's name, shown in the espace pro (one business, one
--                        calendar, §18.11), so the owner sees which one klnda reads;
--   channel_token_hash   SHA-256 of the secret Google echoes on every "watch" notification. Only the
--                        hash is kept: the webhook compares hashes, and a database dump cannot be
--                        used to forge notifications;
--   channel_expires_at   when Google stops sending notifications for the channel, so it is renewed;
--   error_notified_at    when the owner was told the sync broke (§15 gcal_sync_error), so a broken
--                        sync sends one e-mail, not one per attempt.
ALTER TABLE calendar_integrations
  ADD COLUMN calendar_name      text,
  ADD COLUMN channel_token_hash text,
  ADD COLUMN channel_expires_at timestamptz,
  ADD COLUMN error_notified_at  timestamptz;

CREATE UNIQUE INDEX calint_channel_uniq ON calendar_integrations (channel_id) WHERE channel_id IS NOT NULL;

-- One row per appointment whose Google event must be brought in line with the appointment.
--
-- The row says "sync this appointment", not "create" or "delete": the worker reads the appointment
-- when it runs and does what its status calls for at that moment (CONFIRME -> event exists at the
-- right time; anything else -> no event). Two changes in a row therefore collapse into one row and
-- can never be applied in the wrong order.
--
-- Written in the same request as the status change and read by a separate process: the booking path
-- never waits on Google, which is §8.5's non-negotiable rule.
CREATE TABLE calendar_outbox (
  appointment_id  uuid        PRIMARY KEY REFERENCES appointments(id) ON DELETE CASCADE,
  business_id     uuid        NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  attempts        integer     NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error      text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX calendar_outbox_due_idx ON calendar_outbox (next_attempt_at);
