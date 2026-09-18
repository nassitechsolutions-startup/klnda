-- klnda-spec.md §5.3. Businesses, KYC, catalog.
CREATE TABLE business_categories (
  id        smallserial PRIMARY KEY,
  slug      text NOT NULL UNIQUE,          -- 'coiffure','beaute','ongles','barbier','sante','bien-etre',...
  name_fr   text NOT NULL,
  name_en   text NOT NULL,
  icon      text NOT NULL,                 -- nom d'icône Lucide: 'scissors','sparkles','hand',...
  position  smallint NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE businesses (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  public_ref        text NOT NULL UNIQUE,          -- 'KL-1187'
  slug              text NOT NULL UNIQUE,          -- klnda.cm/<slug>  ex: 'salon-eclat'
  owner_user_id     uuid NOT NULL REFERENCES users(id),
  legal_name        text NOT NULL,                 -- raison sociale = nom affiché
  category_id       smallint NOT NULL REFERENCES business_categories(id),
  about             text,                          -- « À propos » de la fiche publique
  address           text NOT NULL,                 -- 'Rue Njo-Njo'
  area              text NOT NULL,                 -- quartier 'Bonapriso'
  city              text NOT NULL,                 -- 'Douala'
  lat               numeric(9,6),                  -- pin carte de recherche
  lng               numeric(9,6),
  phone_e164        text NOT NULL,
  email             citext NOT NULL,
  logo_url          text,                          -- carré, min 500x500, max 2 Mo
  banner_url        text,                          -- paysage 1600x500 (16:5), max 4 Mo
  rccm              text,                          -- registre du commerce
  niu               text,                          -- numéro identifiant unique (fiscal)
  owner_full_name   text NOT NULL,                 -- responsable déclaré
  kyc_status        kyc_status NOT NULL DEFAULT 'ATTENTE',
  kyc_submitted_at  timestamptz,
  kyc_reviewed_at   timestamptz,
  kyc_reviewed_by   uuid REFERENCES users(id),
  kyc_reason        text,                          -- motif de rejet/suspension, transmis à l'entreprise
  suspended_until   timestamptz,                   -- NULL + SUSPENDU = « jusqu'à révision »
  banned_at         timestamptz,
  timezone          text NOT NULL DEFAULT 'Africa/Douala',
  buffer_minutes    smallint NOT NULL DEFAULT 10,  -- non éditable en V1 (§8.3)
  lunch_start       time,                          -- 12:00 par défaut
  lunch_end         time,                          -- 13:00 par défaut
  next_available_at timestamptz,                   -- dénormalisé pour les filtres de recherche (§11.3)
  amenities         text[] NOT NULL DEFAULT '{}',  -- 'wifi','mobile_money','parking','kids'
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  deleted_at        timestamptz
);
CREATE INDEX businesses_kyc_idx      ON businesses (kyc_status);
CREATE INDEX businesses_city_idx     ON businesses (city, area);
CREATE INDEX businesses_cat_idx      ON businesses (category_id);
CREATE INDEX businesses_geo_idx      ON businesses (lat, lng);

-- unaccent() is STABLE, not IMMUTABLE (it can depend on search_path), so Postgres refuses it
-- directly in an index expression. Standard workaround: pin it to the 'unaccent' dictionary and
-- wrap it as IMMUTABLE — safe here since that dictionary is static. Must be LANGUAGE plpgsql,
-- not sql: a `sql` function this simple gets inlined into the calling query, and the
-- regdictionary literal then fails to resolve at CREATE INDEX time (a known Postgres gotcha);
-- plpgsql is never inlined, so the cast resolves once, correctly, inside its own execution.
CREATE OR REPLACE FUNCTION immutable_unaccent(text) RETURNS text AS $$
BEGIN
  RETURN unaccent('unaccent'::regdictionary, $1);
END;
$$ LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE;

CREATE INDEX businesses_trgm_idx     ON businesses USING gin (immutable_unaccent(legal_name) gin_trgm_ops);
CREATE INDEX businesses_next_avail   ON businesses (next_available_at);

CREATE TABLE kyc_documents (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id   uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  kind          kyc_doc_kind NOT NULL,
  file_url      text NOT NULL,
  mime_type     text NOT NULL,             -- application/pdf, image/jpeg
  size_bytes    integer NOT NULL,
  submission_no smallint NOT NULL DEFAULT 1, -- incrémenté à chaque redépôt après rejet
  uploaded_at   timestamptz NOT NULL DEFAULT now(),
  superseded_at timestamptz
);
CREATE INDEX kyc_docs_biz_idx ON kyc_documents (business_id, kind, submission_no DESC);

CREATE TABLE services (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id      uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name             text NOT NULL,
  description      text,                      -- 'Avec ou sans rajouts'
  duration_minutes smallint NOT NULL CHECK (duration_minutes BETWEEN 5 AND 600),
  price_xaf        integer  NOT NULL CHECK (price_xaf >= 0),
  color_dot        text,                      -- pastille de couleur du service (optionnel)
  position         smallint NOT NULL DEFAULT 0,
  is_active        boolean  NOT NULL DEFAULT true,
  archived_at      timestamptz,               -- « supprimer » = archiver (§8.2)
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX services_biz_idx ON services (business_id) WHERE archived_at IS NULL;

CREATE TABLE calendar_integrations (          -- Google Calendar, une entreprise ↔ un agenda (§8.5)
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id          uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  provider             text NOT NULL DEFAULT 'google',
  status               calendar_sync_status NOT NULL DEFAULT 'off',
  google_account_email citext,                -- affiché dans l'espace pro
  calendar_id          text,
  access_token_enc     text,                  -- chiffré au repos, jamais renvoyé par l'API
  refresh_token_enc    text,
  token_expires_at     timestamptz,
  scopes               text[],
  channel_id           text,                  -- canal « watch » Google
  resource_id          text,
  sync_token           text,
  last_sync_at         timestamptz,
  last_error           text,
  last_error_at        timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX calint_biz_uniq ON calendar_integrations (business_id, provider);

CREATE TABLE calendar_busy_blocks (           -- occupations importées de Google : bloquent les créneaux
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  integration_id    uuid NOT NULL REFERENCES calendar_integrations(id) ON DELETE CASCADE,
  business_id       uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  external_event_id text NOT NULL,
  starts_at         timestamptz NOT NULL,
  ends_at           timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (integration_id, external_event_id)
);
CREATE INDEX cbb_biz_time_idx ON calendar_busy_blocks (business_id, starts_at);
