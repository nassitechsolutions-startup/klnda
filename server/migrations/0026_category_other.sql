-- A business in the "Autre" category names its own kind of business (routes/proOnboarding.ts,
-- routes/proProfile.ts): shown to visitors in place of "Autre", and to admins as a hint of a
-- category worth creating. Null for every other category.
ALTER TABLE businesses
  ADD COLUMN category_other text CHECK (category_other IS NULL OR char_length(btrim(category_other)) BETWEEN 2 AND 60);
