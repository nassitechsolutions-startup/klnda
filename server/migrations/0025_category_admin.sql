-- Categories managed in the back-office (routes/adminCategories.ts): an optional photo shown on
-- the landing page's category cards, and the actions written to the moderation journal.
ALTER TABLE business_categories
  ADD COLUMN image_url  text,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

-- A name must not be blank, and two categories must not read the same to a visitor.
ALTER TABLE business_categories
  ADD CONSTRAINT business_categories_name_fr_not_blank CHECK (btrim(name_fr) <> ''),
  ADD CONSTRAINT business_categories_name_en_not_blank CHECK (btrim(name_en) <> '');
CREATE UNIQUE INDEX business_categories_name_fr_key ON business_categories (lower(btrim(name_fr)));

ALTER TYPE moderation_action ADD VALUE IF NOT EXISTS 'category_create';
ALTER TYPE moderation_action ADD VALUE IF NOT EXISTS 'category_update';
ALTER TYPE moderation_action ADD VALUE IF NOT EXISTS 'category_delete';
