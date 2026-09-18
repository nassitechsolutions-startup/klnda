-- klnda-spec.md §5.7. Platform: settings, moderation, contact messages.
CREATE TABLE platform_settings (          -- singleton : une seule ligne, id = 1
  id                   smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  price_monthly_xaf    integer NOT NULL DEFAULT 12000,
  price_yearly_xaf     integer NOT NULL DEFAULT 120000,
  yearly_discount_pct  smallint NOT NULL DEFAULT 17,     -- affiché en badge, non calculé (§10.4)
  trial_length         smallint NOT NULL DEFAULT 14,
  trial_unit           trial_unit NOT NULL DEFAULT 'days',
  contact_phone        text NOT NULL,
  contact_email        citext NOT NULL,
  contact_address      text NOT NULL,
  platform_status      platform_status NOT NULL DEFAULT 'normal',
  maintenance_message  text,
  maintenance_eta      text,                              -- texte libre : « aujourd'hui 22:00 »
  superadmin_code_hash text NOT NULL,                     -- jamais en clair (§6.5)
  updated_by           uuid REFERENCES users(id),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE platform_settings_history (
  id         bigserial PRIMARY KEY,
  changed_by uuid REFERENCES users(id),
  diff       jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE moderation_log (             -- « Journal des actions » du back-office
  id            bigserial PRIMARY KEY,
  actor_user_id uuid NOT NULL REFERENCES users(id),
  action        moderation_action NOT NULL,
  target_type   text NOT NULL,            -- 'business' | 'user' | 'subscription' | 'settings' | 'admin'
  target_id     uuid,
  target_label  text NOT NULL,            -- nom lisible figé : 'Barber House Bonamoussadi'
  reason        text,                     -- obligatoire pour reject / suspend / ban
  metadata      jsonb NOT NULL DEFAULT '{}', -- { duration: '30', docs_checked: true, ... }
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX modlog_created_idx ON moderation_log (created_at DESC);

CREATE TABLE contact_messages (           -- formulaire public « Nous écrire »
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  email       citext NOT NULL,
  body        text NOT NULL,
  status      contact_msg_status NOT NULL DEFAULT 'new',
  read_at     timestamptz,
  handled_at  timestamptz,
  handled_by  uuid REFERENCES users(id),
  source_ip   inet,
  user_agent  text,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contact_status_idx ON contact_messages (status, received_at DESC);
