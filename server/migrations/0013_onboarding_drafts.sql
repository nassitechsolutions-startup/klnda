-- klnda-spec.md §9.0/§16: "POST /api/pro/onboarding -- brouillon des étapes 1 et 2".
--
-- The three-step wizard allows free backward navigation, so an owner who closes the tab between
-- step 1 and step 3 must find their work again. Step 2 is the two KYC uploads, so the draft has
-- to carry the files themselves: keeping only their metadata would mean re-uploading a 5 MB PDF,
-- which is not a draft.
--
-- One row per owner (owner_user_id is the primary key), not an append-only log: a draft is a
-- resumable position, not history. It is deleted by /submit, and purged after
-- ONBOARDING_DRAFT_TTL_DAYS of inactivity by the scheduled jobs — both matter, because the data
-- URLs make a row large and an abandoned signup would otherwise keep ~14 MB forever.
CREATE TABLE onboarding_drafts (
  owner_user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,

  -- Step 1's text fields, as sent. Deliberately not split into columns: a draft is explicitly
  -- allowed to be incomplete and invalid (that is what distinguishes it from a submission), so
  -- per-column NOT NULL/CHECK constraints would be wrong here. The real validation happens at
  -- /submit, against the same schema as before.
  step1            jsonb NOT NULL DEFAULT '{}'::jsonb,

  -- Step 2. Stored as the same data URLs /submit writes to kyc_documents.file_url, so moving to
  -- real object storage later changes both places the same way.
  rccm_data_url    text,
  rccm_mime_type   text,
  rccm_size_bytes  integer,
  niu_data_url     text,
  niu_mime_type    text,
  niu_size_bytes   integer,
  -- Step 1's optional logo (§9.1: JPG/PNG, max 2 MB).
  logo_data_url    text,

  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),

  -- Defence in depth for the one thing a draft must still not be allowed to do: grow without
  -- bound. §9.0 caps each KYC document at 5 MB; base64 inflates that by about a third. The route
  -- rejects an oversized file first with a field error — this is the backstop if a future caller
  -- ever reaches the table without going through it (ASVS L3 V2: enforce server-side).
  CONSTRAINT onboarding_drafts_rccm_size CHECK (rccm_size_bytes IS NULL OR rccm_size_bytes <= 5 * 1024 * 1024),
  CONSTRAINT onboarding_drafts_niu_size CHECK (niu_size_bytes IS NULL OR niu_size_bytes <= 5 * 1024 * 1024)
);

-- The purge job's only access path.
CREATE INDEX onboarding_drafts_updated_at_idx ON onboarding_drafts (updated_at);
