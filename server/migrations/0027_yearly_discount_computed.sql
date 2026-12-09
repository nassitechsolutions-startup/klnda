-- The yearly discount badge is computed from the two prices, never typed (decision of 2026-12-09,
-- replacing spec §10.4's free field: an admin's arithmetic slip showed "−17 %" for a 20 % saving).
--
-- Saving over twelve monthly payments, as a whole percentage rounded UP (20.1 % shows 21 %, never
-- a decimal), and 0 when the yearly price saves nothing. A generated column: the database itself
-- keeps it equal to the prices, whatever writes them. Integer arithmetic in bigint, so no float
-- rounding and no overflow at the largest prices the API accepts. The site's preview applies the
-- same rule (server lib/pricing.ts, src/features/admin/lib/pricingPreview.ts).
ALTER TABLE platform_settings DROP COLUMN yearly_discount_pct;
ALTER TABLE platform_settings ADD COLUMN yearly_discount_pct smallint GENERATED ALWAYS AS (
  CASE
    WHEN price_monthly_xaf > 0 AND price_yearly_xaf < price_monthly_xaf::bigint * 12
      THEN (((price_monthly_xaf::bigint * 12 - price_yearly_xaf) * 100 + price_monthly_xaf::bigint * 12 - 1)
            / (price_monthly_xaf::bigint * 12))::smallint
    ELSE 0::smallint
  END
) STORED;
