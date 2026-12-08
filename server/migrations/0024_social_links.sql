-- Social links of the platform, shown in the site's footer and edited in the back-office's
-- Général tab (routes/settings.ts). Empty means the network is not shown. Only https:// links are
-- stored: the API also checks each one points at its own network (lib/socialLinks.ts), and the
-- constraint keeps a javascript: or http: link out even if a write ever bypassed the API.
ALTER TABLE platform_settings
  ADD COLUMN social_facebook  text CHECK (social_facebook  IS NULL OR social_facebook  ~ '^https://'),
  ADD COLUMN social_instagram text CHECK (social_instagram IS NULL OR social_instagram ~ '^https://'),
  ADD COLUMN social_tiktok    text CHECK (social_tiktok    IS NULL OR social_tiktok    ~ '^https://'),
  ADD COLUMN social_linkedin  text CHECK (social_linkedin  IS NULL OR social_linkedin  ~ '^https://'),
  ADD COLUMN social_youtube   text CHECK (social_youtube   IS NULL OR social_youtube   ~ '^https://'),
  ADD COLUMN social_x         text CHECK (social_x         IS NULL OR social_x         ~ '^https://'),
  ADD COLUMN social_whatsapp  text CHECK (social_whatsapp  IS NULL OR social_whatsapp  ~ '^https://');
