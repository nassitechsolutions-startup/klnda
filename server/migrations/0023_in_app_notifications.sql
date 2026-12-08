-- In-site notifications: the bell in each space (client, espace pro, back-office). One row per
-- event and person, written next to the WhatsApp/e-mail messages for the same event
-- (lib/notifications/inApp.ts). The payload is the few fields the text needs (names, a date, a
-- reference) — never a phone number, an address or a secret.
CREATE TABLE in_app_notifications (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         text NOT NULL,
  payload      jsonb NOT NULL DEFAULT '{}',
  -- The event's logical key (lib/notifications/queue.ts): one notification per event and person,
  -- however many channels and retries the messages took.
  logical_key  text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  read_at      timestamptz,
  UNIQUE (user_id, logical_key)
);

CREATE INDEX in_app_notifications_user_recent_idx ON in_app_notifications (user_id, created_at DESC);
CREATE INDEX in_app_notifications_unread_idx ON in_app_notifications (user_id) WHERE read_at IS NULL;
-- The daily retention sweep (lib/jobs/runJobs.ts) filters on the date alone.
CREATE INDEX in_app_notifications_created_idx ON in_app_notifications (created_at);
