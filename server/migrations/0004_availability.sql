-- klnda-spec.md §5.4. Availability: hours and closures.
CREATE TABLE business_hours (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  weekday     smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6), -- 0 = lundi … 6 = dimanche
  is_closed   boolean  NOT NULL DEFAULT false,
  opens_at    time,      -- NULL si is_closed
  closes_at   time,
  CONSTRAINT hours_unique UNIQUE (business_id, weekday),
  CONSTRAINT hours_order  CHECK (is_closed OR (opens_at IS NOT NULL AND closes_at > opens_at))
);

CREATE TABLE business_closures (          -- « Congés et fermetures »
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  starts_on   date NOT NULL,
  ends_on     date NOT NULL,              -- = starts_on si un seul jour
  reason      text,                       -- optionnel : 'Congés annuels'
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT closure_order CHECK (ends_on >= starts_on)
);
CREATE INDEX closures_biz_idx ON business_closures (business_id, starts_on, ends_on);
