-- klnda-spec.md §5.5. Appointments.
CREATE TABLE appointments (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  public_ref             text NOT NULL UNIQUE,           -- 'KLN-4821'
  business_id            uuid NOT NULL REFERENCES businesses(id),
  client_user_id         uuid NOT NULL REFERENCES users(id),
  service_id             uuid NOT NULL REFERENCES services(id),

  -- Instantané figé à la demande : une modification du service ne doit jamais
  -- réécrire un rendez-vous déjà pris (§17.8)
  service_name_snapshot  text     NOT NULL,
  duration_minutes       smallint NOT NULL,
  price_xaf              integer  NOT NULL,
  buffer_minutes         smallint NOT NULL DEFAULT 10,
  client_name_snapshot   text     NOT NULL,
  client_phone_snapshot  text     NOT NULL,

  status                 appointment_status NOT NULL DEFAULT 'EN_ATTENTE',
  starts_at              timestamptz NOT NULL,
  ends_at                timestamptz NOT NULL,           -- = starts_at + duration_minutes (maintenu par trigger)

  requested_at           timestamptz NOT NULL DEFAULT now(),
  decided_at             timestamptz,                    -- confirmation / refus / proposition
  decided_by_user_id     uuid REFERENCES users(id),
  decline_reason         text,                           -- obligatoire si REFUSE (§7.4)

  proposed_starts_at     timestamptz,                    -- créneau proposé par l'entreprise (statut MODIFIE)
  proposed_at            timestamptz,
  client_response_at     timestamptz,                    -- acceptation/refus de la proposition par le client

  reschedule_requested_at timestamptz,                   -- demande de replanification côté client
  reschedule_target_at    timestamptz,

  cancelled_at           timestamptz,
  cancelled_by           actor_type,
  cancel_reason          text,
  no_show_at             timestamptz,
  completed_at           timestamptz,

  google_event_id        text,                           -- événement poussé vers Google Calendar (§8.5)
  source                 text NOT NULL DEFAULT 'web',    -- 'web' | 'link' | 'qr' | 'admin'
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX appt_biz_time_idx    ON appointments (business_id, starts_at);
CREATE INDEX appt_client_idx      ON appointments (client_user_id, starts_at DESC);
CREATE INDEX appt_status_idx      ON appointments (status);
CREATE INDEX appt_pending_idx     ON appointments (business_id) WHERE status = 'EN_ATTENTE';

-- Anti double-réservation, tampon inclus des deux côtés.
-- Seuls les statuts « qui tiennent le créneau » sont concernés (§17.5).
ALTER TABLE appointments ADD CONSTRAINT appointments_no_overlap
  EXCLUDE USING gist (
    business_id WITH =,
    tstzrange(
      starts_at - (buffer_minutes * INTERVAL '1 minute'),
      ends_at   + (buffer_minutes * INTERVAL '1 minute'),
      '[)'
    ) WITH &&
  ) WHERE (status IN ('EN_ATTENTE','CONFIRME','MODIFIE'));

CREATE TABLE appointment_events (        -- journal d'audit + source des notifications
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  actor_type     actor_type NOT NULL,
  actor_user_id  uuid REFERENCES users(id),
  from_status    appointment_status,
  to_status      appointment_status,
  reason         text,
  payload        jsonb NOT NULL DEFAULT '{}',
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX appt_events_idx ON appointment_events (appointment_id, created_at);

CREATE TABLE favorites (                 -- onglet « Favoris » de l'espace client
  client_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_id    uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (client_user_id, business_id)
);
