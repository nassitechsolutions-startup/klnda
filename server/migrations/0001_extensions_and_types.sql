-- klnda-spec.md §5.1. citext is used throughout (users.email, businesses.email, …) but wasn't
-- listed in the spec's own extensions block — added here so the schema it defines actually works.
CREATE EXTENSION IF NOT EXISTS pgcrypto;    -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS citext;      -- case-insensitive email columns
CREATE EXTENSION IF NOT EXISTS btree_gist;  -- contrainte d'exclusion anti-chevauchement
CREATE EXTENSION IF NOT EXISTS pg_trgm;     -- recherche floue nom / service / quartier
CREATE EXTENSION IF NOT EXISTS unaccent;    -- recherche insensible aux accents (Yaoundé…)

CREATE TYPE user_role             AS ENUM ('client','business_owner','admin','superadmin');
CREATE TYPE user_status           AS ENUM ('active','suspended','banned','deleted');
CREATE TYPE kyc_status            AS ENUM ('ATTENTE','VALIDE','REJETE','SUSPENDU','BANNI');
CREATE TYPE kyc_doc_kind          AS ENUM ('RCCM','NIU');   -- deux pièces, pas de CNI (§9.0)
CREATE TYPE otp_channel           AS ENUM ('whatsapp','sms');
CREATE TYPE calendar_sync_status  AS ENUM ('off','on','error');
CREATE TYPE appointment_status    AS ENUM ('EN_ATTENTE','CONFIRME','MODIFIE','REFUSE','ANNULE','TERMINE','NO_SHOW');
CREATE TYPE actor_type            AS ENUM ('client','business','admin','system');
CREATE TYPE subscription_plan     AS ENUM ('trial','monthly','yearly');
CREATE TYPE subscription_status   AS ENUM ('ESSAI','ACTIF','IMPAYE','COUPE','RESILIE','EXPIRE');
CREATE TYPE payment_status        AS ENUM ('PENDING','PAYE','ECHEC');
CREATE TYPE trial_unit            AS ENUM ('days','weeks','months');
CREATE TYPE platform_status       AS ENUM ('normal','maintenance');
CREATE TYPE contact_msg_status    AS ENUM ('new','read','done');
CREATE TYPE moderation_action     AS ENUM ('validate','reject','suspend','ban','cut_access',
                                           'reactivate','settings_update','admin_create','admin_remove');
CREATE TYPE notif_channel         AS ENUM ('sms','email','whatsapp');
CREATE TYPE notif_status          AS ENUM ('queued','sent','failed','cancelled');
CREATE TYPE suspension_duration   AS ENUM ('7','30','inf');
