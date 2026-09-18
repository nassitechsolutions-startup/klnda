-- klnda-spec.md §8.3: lunch break defaults to 12:00-13:00 and always applies (configurable per
-- business, never absent) — 0003 left lunch_start/lunch_end nullable with no SQL default despite
-- its own comment saying so, which the availability engine (§12) needs to not be true.
UPDATE businesses SET lunch_start = '12:00', lunch_end = '13:00' WHERE lunch_start IS NULL OR lunch_end IS NULL;
ALTER TABLE businesses
  ALTER COLUMN lunch_start SET DEFAULT '12:00',
  ALTER COLUMN lunch_end SET DEFAULT '13:00',
  ALTER COLUMN lunch_start SET NOT NULL,
  ALTER COLUMN lunch_end SET NOT NULL;
