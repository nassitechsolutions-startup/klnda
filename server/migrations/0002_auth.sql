-- klnda-spec.md §5.2. Accounts and authentication.
CREATE TABLE users (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role                    user_role   NOT NULL,
  full_name               text        NOT NULL,
  email                   citext      NOT NULL,
  email_verified_at       timestamptz,
  phone_e164              text,                -- NULL autorisé en base, bloquant côté app (cf. §6.3)
                                               -- non vérifié = pas d'accès à l'espace client (cf. §6.3.1)
  phone_verified_at       timestamptz,
  password_hash           text,                -- NULL si compte Google uniquement
  google_sub              text UNIQUE,         -- identifiant OIDC Google
  locale                  text        NOT NULL DEFAULT 'fr' CHECK (locale IN ('fr','en')),
  status                  user_status NOT NULL DEFAULT 'active',
  cgu_accepted_at         timestamptz,         -- obligatoire pour les inscriptions client/pro
  cgu_version             text,
  must_change_password    boolean     NOT NULL DEFAULT false,  -- admins créés avec mot de passe temporaire
  temp_password_hash      text,
  temp_password_expires_at timestamptz,
  last_login_at           timestamptz,
  suspended_reason        text,
  suspended_until         timestamptz,
  banned_at               timestamptz,
  deleted_at              timestamptz,         -- purge effective sous 30 jours (§14.2)
  purge_due_at            timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_uniq ON users (email) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX users_phone_uniq ON users (phone_e164) WHERE phone_e164 IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX users_role_idx ON users (role) WHERE deleted_at IS NULL;

CREATE TABLE password_reset_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,        -- jamais le token en clair
  expires_at   timestamptz NOT NULL,        -- création + 30 minutes (§6.4)
  used_at      timestamptz,
  requested_ip inet,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX prt_user_idx ON password_reset_tokens (user_id, created_at DESC);

CREATE TABLE phone_verification_codes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  phone_e164    text NOT NULL,
  code_hash     text NOT NULL,               -- jamais le code en clair
  channel       otp_channel NOT NULL,        -- whatsapp d'abord, sms en repli
  attempts      smallint NOT NULL DEFAULT 0, -- 5 maximum, puis le code est brûlé
  expires_at    timestamptz NOT NULL,        -- création + 10 minutes
  resend_after  timestamptz NOT NULL,        -- création + 60 secondes
  consumed_at   timestamptz,
  created_ip    inet,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pvc_user_idx ON phone_verification_codes (user_id, created_at DESC);

CREATE TABLE sessions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_hash   text NOT NULL UNIQUE,
  user_agent     text,
  ip             inet,
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_seen_at   timestamptz,
  revoked_at     timestamptz
);

-- Rate limiting / anti-abus (login, reset, envoi SMS)
CREATE TABLE auth_throttle (
  key         text PRIMARY KEY,     -- ex: 'login:aicha@klnda.cm', 'reset:ip:1.2.3.4'
  hits        integer NOT NULL DEFAULT 0,
  window_start timestamptz NOT NULL DEFAULT now(),
  blocked_until timestamptz
);
