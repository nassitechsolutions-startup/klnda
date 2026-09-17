-- klnda-spec.md §5.8. Notifications.
CREATE TABLE notifications (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel         notif_channel NOT NULL,
  template_key    text NOT NULL,          -- cf. matrice §15
  recipient_user_id uuid REFERENCES users(id),
  to_address      text NOT NULL,          -- MSISDN ou email
  locale          text NOT NULL DEFAULT 'fr',
  appointment_id  uuid REFERENCES appointments(id) ON DELETE CASCADE,
  business_id     uuid REFERENCES businesses(id) ON DELETE CASCADE,
  payload         jsonb NOT NULL DEFAULT '{}',
  status          notif_status NOT NULL DEFAULT 'queued',
  scheduled_for   timestamptz NOT NULL DEFAULT now(),
  sent_at         timestamptz,
  provider_ref    text,
  error           text,
  fallback_of     uuid REFERENCES notifications(id),  -- repli SMS d'un envoi WhatsApp échoué (§15)
  delivered_at    timestamptz,            -- accusé de livraison WhatsApp ; toujours NULL à 120 s ⇒ repli SMS
  idempotency_key text NOT NULL UNIQUE,   -- clé logique + canal : 'appt:<id>:reminder_h2:whatsapp', repli 'appt:<id>:reminder_h2:sms'
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notif_due_idx ON notifications (status, scheduled_for);
CREATE INDEX notif_fallback_idx ON notifications (fallback_of);

CREATE TABLE notification_preferences (
  user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  sms_enabled   boolean NOT NULL DEFAULT true,   -- couvre le couple WhatsApp + SMS : aucun réglage WhatsApp distinct (§15)
  email_enabled boolean NOT NULL DEFAULT true,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
