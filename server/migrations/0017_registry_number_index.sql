-- Indexes for comparing registry numbers across businesses (admin review, spec §9.4).
--
-- The admin's file view lists the other businesses that declared the same RCCM or NIU, so that a
-- business banned under one account and registered again under another is spotted at review time.
-- Numbers are compared normalised (upper case, letters and digits only): "RC/DLA/2024/B/1187" and
-- "rc dla 2024 b 1187" are the same registration. The expressions here must stay identical to
-- lib/registryNumbers.ts so the planner uses these indexes.
CREATE INDEX businesses_rccm_norm_idx ON businesses ((upper(regexp_replace(rccm, '[^A-Za-z0-9]', '', 'g')))) WHERE deleted_at IS NULL;
CREATE INDEX businesses_niu_norm_idx ON businesses ((upper(regexp_replace(niu, '[^A-Za-z0-9]', '', 'g')))) WHERE deleted_at IS NULL;
