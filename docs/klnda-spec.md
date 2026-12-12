# klnda — Spécification technique pour implémentation backend

**Destinataire : l'assistant IA de développement.**
**Objet : générer le schéma de base de données et implémenter toute la logique métier de la plateforme klnda.**
**Source : maquettes HTML haute-fidélité validées (15 écrans, FR/EN, desktop + mobile) présentes dans ce projet.**
Version du document : 13 août 2026 — **révision 3, alignée sur le CDC V1.1 signé**.

**Règle d'arbitrage appliquée dans cette révision : si ce n'est pas dans le CDC V1.1 signé, ce n'est pas implémenté.** Aucun point n'est laissé ouvert — les douze questions de l'ancien §18 sont tranchées, et §18 est désormais un **registre de décisions**.

Corrigé en révision 3 :
- **WhatsApp est un canal complet en V1** (§15) : OTP de connexion, confirmation, modification, refus, rappels J-1 et H-2. Routage **WhatsApp en priorité, repli SMS automatique en cas d'échec** — WhatsApp n'est plus cantonné à l'OTP et au partage de lien.
- **Rappels J-1 et H-2**, exactement comme au CDC : `appt_reminder_1h` devient **`appt_reminder_h2`**, déclenché **2 h** avant `starts_at`, clé `appt:<id>:reminder_h2`. Valeurs **fixes**, aucun réglage.
- **§18 : douze décisions arrêtées**, dont sept « non implémenté en V1 » (expiration des demandes, annulation sans compte, réservation invité, avis, signalements, export de statistiques, multi-établissements côté UI).
- **Copie produit alignée** : « avis clients » et « export de statistiques » retirés de la page « Pour les entreprises », FAQ d'annulation corrigée (**connexion obligatoire**), carte « Signalements clients » retirée de la vue d'ensemble admin.
- **Mobile Money : KPay**, fournisseur fixé au devis-contrat signé (§10.5).

Rappel des corrections de la révision 2 : KYC ramené à **2 pièces (RCCM + NIU)**, ajout de la **vérification du numéro par code OTP** (§6.3.1), ajout de la **synchronisation Google Calendar** (§8.5), ajout de l'**onboarding entreprise en 3 étapes** (§9.0).

---

## 0. Comment lire ce document

1. **§1 → §4** : produit, acteurs, vocabulaire, conventions. À lire avant tout code.
2. **§5** : schéma de base de données complet (PostgreSQL, DDL exécutable). C'est la référence.
3. **§6 → §14** : logique métier par domaine, machines à états, algorithmes exacts.
4. **§15** : matrice de notifications.
5. **§16** : surface API attendue.
6. **§17** : **subtilités et pièges** — la liste à relire avant de considérer une story terminée.
7. **§18** : **registre des décisions** — les douze points anciennement ouverts, tous tranchés. Aucune question n'y reste.
8. **§19** : hors périmètre V1.
9. **§20** : carte des écrans ↔ maquettes de référence.

**Les fichiers `*.dc.html` du projet sont des maquettes de référence** (prototypes HTML montrant l'intention visuelle et comportementale), **pas du code de production**. Ils encodent en revanche fidèlement la logique : les constantes, les tableaux de statuts, les fonctions de calcul de créneaux et les messages d'erreur qu'ils contiennent sont **normatifs**. Quand ce document et une maquette divergent, ce document gagne ; quand ce document est muet, la maquette fait foi.

---

## 1. Le produit en une page

klnda est une **place de marché de prise de rendez-vous** au Cameroun (beauté, bien-être, santé de proximité).

- Le **client final** cherche une entreprise (ville, quartier, service), voit des **créneaux réellement libres**, envoie une **demande de rendez-vous**, reçoit une réponse et des rappels par SMS. **C'est gratuit pour lui, et il ne paie rien en ligne** : il règle la prestation directement à l'entreprise.
- L'**entreprise** paie un **abonnement** (Mobile Money) pour être visible et prendre des réservations en ligne. Elle gère ses services, ses horaires, ses congés et répond aux demandes.
- La **plateforme** (back-office admin) valide les dossiers KYC des entreprises, suit les abonnements et les impayés, modère les comptes, pilote les tarifs et le mode maintenance.

**Deux conséquences structurantes :**
1. Il n'existe **aucun flux de paiement pour les rendez-vous**. Le seul encaissement de la plateforme est l'abonnement des entreprises. Pas de commission, pas de paiement d'acompte, pas de remboursement client (sauf le cas manuel du bannissement, §9.6).
2. Une réservation est une **demande**, pas une confirmation. L'entreprise arbitre. Toute l'UX repose sur cette asymétrie.

---

## 2. Acteurs et rôles

| Rôle | Accès | Créé par |
| --- | --- | --- |
| `client` | recherche, fiche entreprise, réservation, « Mes rendez-vous », favoris | auto-inscription (email/mot de passe ou Google) |
| `business_owner` | espace pro : agenda, demandes, services, planning, profil public, abonnement | auto-inscription pro, puis validation KYC par un admin |
| `admin` | back-office : entreprises/KYC, abonnements, modération, paramètres, messages contact | créé par un `superadmin` avec le code superadmin |
| `superadmin` | idem `admin` + création, renvoi d'invitation et suppression d'admins (rôle vérifié côté serveur, décision du 2026-12-11) + détention du code superadmin | amorçage (seed / variable d'environnement) |

Un `business_owner` **est** un utilisateur ; l'entreprise est une entité distincte rattachée à lui. **V1 : 1 compte = 1 entreprise.** Le schéma autorise `owner → n businesses` pour éviter une migration plus tard, mais **aucune UI multi-entreprise n'est implémentée** : pas de sélecteur d'établissement, pas de création d'un second établissement depuis l'espace pro (§18.4). Un propriétaire qui ouvre un second point de vente ouvre un second compte.

---

## 3. Vocabulaire normatif (à respecter en base, en API et dans le code)

Les maquettes utilisent des clés en français majuscules pour les statuts. **Conservez-les telles quelles** : elles circulent déjà dans l'UI, les libellés FR/EN sont mappés dessus.

### 3.1 Statuts de rendez-vous (7 — exhaustif)

| Clé | FR | EN | Sens |
| --- | --- | --- | --- |
| `EN_ATTENTE` | En attente | Pending | demande envoyée, l'entreprise n'a pas répondu |
| `CONFIRME` | Confirmé | Confirmed | l'entreprise a accepté le créneau demandé |
| `MODIFIE` | Modifié | Changed | l'entreprise a proposé un autre créneau, **en attente d'acceptation du client** |
| `REFUSE` | Refusé | Declined | l'entreprise a refusé, motif obligatoire transmis au client |
| `ANNULE` | Annulé | Cancelled | annulé par le client (ou par le système / un admin) |
| `TERMINE` | Terminé | Completed | rendez-vous honoré, passé |
| `NO_SHOW` | Non honoré | No-show | client absent, marqué par l'entreprise après l'heure |

### 3.2 Statuts KYC entreprise

`ATTENTE` (En attente / Pending) · `VALIDE` (Validé / Approved) · `REJETE` (Rejeté / Rejected) · `SUSPENDU` (Suspendu / Suspended) · `BANNI` (Banni / Banned)

### 3.3 Statuts d'abonnement

Côté espace pro : `trial` · `monthly` · `yearly` · `expired` · `cancelled`.
Côté back-office : `ESSAI` (Période d'essai) · `ACTIF` · `IMPAYE` · `COUPE`.
**Les deux vues décrivent le même objet.** Le modèle unique retenu est `subscription_status` = `ESSAI | ACTIF | IMPAYE | COUPE | RESILIE | EXPIRE`, plus `plan` = `trial | monthly | yearly` (§10.1 pour la table de correspondance).

### 3.4 Statuts de paiement

`PAYE` (Payé / Paid) · `ECHEC` (Échec / Failed) · `PENDING` (en cours d'autorisation Mobile Money).

### 3.5 Statuts de message de contact

`new` (Nouveau) · `read` (Lu) · `done` (Traité).

### 3.6 Actions de modération journalisées

`validate` · `reject` · `suspend` · `ban` · `cut_access` · `reactivate` · `settings_update` · `admin_create` · `admin_remove` · `admin_reinvite`.

---

## 4. Conventions techniques

| Sujet | Règle |
| --- | --- |
| Fuseau | **`Africa/Douala` (UTC+1, pas de DST)**. Stocker les instants en `timestamptz`. Les horaires d'ouverture, congés et grilles de créneaux sont des heures **locales entreprise** (`time` / `date`), jamais des instants. |
| Monnaie | **XAF (FCFA), entier, sans décimale**. `price_xaf INTEGER`. Affichage : séparateur de milliers = espace insécable → rendu en espace simple (`12 000 FCFA`, `120 000 FCFA`). Jamais de float. |
| Durées | minutes, entier (`45`, `90`, `120`). Affichage `45 min`. |
| Heures | format 24 h `HH:MM`. |
| Dates | affichage FR `12/08/2026` ou `12 août 2026` ; EN `12 Aug 2026`. API : ISO 8601. |
| Téléphone | stockage **E.164** (`+237699412008`). Saisie client : indicatif choisi dans une liste (`+237 CM`, `+225 CI`, `+241 GA`, `+221 SN`, `+33 FR`) + **9 chiffres, commençant par 6** pour le Cameroun. Affichage `+237 6 99 41 20 08`. |
| Langues | **FR par défaut, EN complet**. Tout libellé produit existe dans les deux langues. Les contenus saisis par les entreprises (nom de service, description) sont **mono-langue** (saisis tels quels) ; les libellés système sont traduits par le code. Champ `locale` sur `users` (`fr` \| `en`). |
| Références lisibles | entreprise `KL-1187` ; rendez-vous `KLN-4821` ; paiement Mobile Money `MM-8841029`. Séquences dédiées, uniques, jamais réutilisées. |
| Identifiants techniques | `uuid` (`gen_random_uuid()`). Les références lisibles sont un champ à part. |
| Soft delete | jamais de `DELETE` sur `users`, `businesses`, `services`, `appointments`, `payments`. Colonnes `archived_at` / `deleted_at`. |
| Audit | toute décision admin et tout changement de statut de RDV sont journalisés (`moderation_log`, `appointment_events`). Non négociable : l'UI affiche ces journaux. |
| Idempotence | webhooks Mobile Money et envois de notifications : clé d'idempotence unique en base. |

---

## 5. Schéma de base de données (PostgreSQL — référence)

### 5.1 Extensions et types

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;    -- gen_random_uuid()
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
                                           'reactivate','settings_update','admin_create','admin_remove',
                                           'admin_reinvite');
CREATE TYPE notif_channel         AS ENUM ('sms','email','whatsapp');
CREATE TYPE notif_status          AS ENUM ('queued','sent','failed','cancelled');
CREATE TYPE suspension_duration   AS ENUM ('7','30','inf');
```

### 5.2 Comptes et authentification

```sql
CREATE TABLE users (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role                    user_role   NOT NULL,
  full_name               text        NOT NULL,
  email                   citext      NOT NULL,
  email_verified_at       timestamptz,
  phone_e164              text,                -- NULL autorisé en base, bloquant côté app (cf. §6.3)
                                               -- non vérifié = pas d'accès à l'espace client (cf. §6.3.1)
  phone_verified_at       timestamptz,
  password_hash           text,                -- NULL si compte Google uniquement
  google_sub              text UNIQUE,         -- identifiant OIDC Google
  locale                  text        NOT NULL DEFAULT 'fr' CHECK (locale IN ('fr','en')),
  status                  user_status NOT NULL DEFAULT 'active',
  cgu_accepted_at         timestamptz,         -- obligatoire pour les inscriptions client/pro
  cgu_version             text,
  must_change_password    boolean     NOT NULL DEFAULT false,  -- admins créés avec mot de passe temporaire
  temp_password_hash      text,
  temp_password_expires_at timestamptz,
  last_login_at           timestamptz,
  suspended_reason        text,
  suspended_until         timestamptz,
  banned_at               timestamptz,
  deleted_at              timestamptz,         -- purge effective sous 30 jours (§14.2)
  purge_due_at            timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_uniq ON users (email) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX users_phone_uniq ON users (phone_e164) WHERE phone_e164 IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX users_role_idx ON users (role) WHERE deleted_at IS NULL;

CREATE TABLE password_reset_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,        -- jamais le token en clair
  expires_at   timestamptz NOT NULL,        -- création + 30 minutes (§6.4)
  used_at      timestamptz,
  requested_ip inet,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX prt_user_idx ON password_reset_tokens (user_id, created_at DESC);

CREATE TABLE phone_verification_codes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  phone_e164    text NOT NULL,
  code_hash     text NOT NULL,               -- jamais le code en clair
  channel       otp_channel NOT NULL,        -- whatsapp d'abord, sms en repli
  attempts      smallint NOT NULL DEFAULT 0, -- 5 maximum, puis le code est brûlé
  expires_at    timestamptz NOT NULL,        -- création + 10 minutes
  resend_after  timestamptz NOT NULL,        -- création + 60 secondes
  consumed_at   timestamptz,
  created_ip    inet,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pvc_user_idx ON phone_verification_codes (user_id, created_at DESC);

CREATE TABLE sessions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_hash   text NOT NULL UNIQUE,
  user_agent     text,
  ip             inet,
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_seen_at   timestamptz,
  revoked_at     timestamptz
);

-- Rate limiting / anti-abus (login, reset, envoi SMS)
CREATE TABLE auth_throttle (
  key         text PRIMARY KEY,     -- ex: 'login:aicha@klnda.cm', 'reset:ip:1.2.3.4'
  hits        integer NOT NULL DEFAULT 0,
  window_start timestamptz NOT NULL DEFAULT now(),
  blocked_until timestamptz
);
```

### 5.3 Entreprises, KYC, catalogue

```sql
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
CREATE INDEX businesses_trgm_idx     ON businesses USING gin (unaccent(legal_name) gin_trgm_ops);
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
```

### 5.4 Disponibilité : horaires et fermetures

```sql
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
```

### 5.5 Rendez-vous

```sql
CREATE TABLE appointments (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  public_ref             text NOT NULL UNIQUE,           -- 'KLN-4821'
  business_id            uuid NOT NULL REFERENCES businesses(id),
  client_user_id         uuid NOT NULL REFERENCES users(id),
  service_id             uuid NOT NULL REFERENCES services(id),

  -- Instantané figé à la demande : une modification du service ne doit jamais
  -- réécrire un rendez-vous déjà pris (§17.8)
  service_name_snapshot  text     NOT NULL,
  duration_minutes       smallint NOT NULL,
  price_xaf              integer  NOT NULL,
  buffer_minutes         smallint NOT NULL DEFAULT 10,
  client_name_snapshot   text     NOT NULL,
  client_phone_snapshot  text     NOT NULL,

  status                 appointment_status NOT NULL DEFAULT 'EN_ATTENTE',
  starts_at              timestamptz NOT NULL,
  ends_at                timestamptz NOT NULL,           -- = starts_at + duration_minutes (maintenu par trigger)

  requested_at           timestamptz NOT NULL DEFAULT now(),
  decided_at             timestamptz,                    -- confirmation / refus / proposition
  decided_by_user_id     uuid REFERENCES users(id),
  decline_reason         text,                           -- obligatoire si REFUSE (§7.4)

  proposed_starts_at     timestamptz,                    -- créneau proposé par l'entreprise (statut MODIFIE)
  proposed_at            timestamptz,
  client_response_at     timestamptz,                    -- acceptation/refus de la proposition par le client

  reschedule_requested_at timestamptz,                   -- demande de replanification côté client
  reschedule_target_at    timestamptz,

  cancelled_at           timestamptz,
  cancelled_by           actor_type,
  cancel_reason          text,
  no_show_at             timestamptz,
  completed_at           timestamptz,

  google_event_id        text,                           -- événement poussé vers Google Calendar (§8.5)
  source                 text NOT NULL DEFAULT 'web',    -- 'web' | 'link' | 'qr' | 'admin'
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX appt_biz_time_idx    ON appointments (business_id, starts_at);
CREATE INDEX appt_client_idx      ON appointments (client_user_id, starts_at DESC);
CREATE INDEX appt_status_idx      ON appointments (status);
CREATE INDEX appt_pending_idx     ON appointments (business_id) WHERE status = 'EN_ATTENTE';

-- Anti double-réservation, tampon inclus des deux côtés.
-- Seuls les statuts « qui tiennent le créneau » sont concernés (§17.5).
ALTER TABLE appointments ADD CONSTRAINT appointments_no_overlap
  EXCLUDE USING gist (
    business_id WITH =,
    tstzrange(
      starts_at - (buffer_minutes * INTERVAL '1 minute'),
      ends_at   + (buffer_minutes * INTERVAL '1 minute'),
      '[)'
    ) WITH &&
  ) WHERE (status IN ('EN_ATTENTE','CONFIRME','MODIFIE'));

CREATE TABLE appointment_events (        -- journal d'audit + source des notifications
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  actor_type     actor_type NOT NULL,
  actor_user_id  uuid REFERENCES users(id),
  from_status    appointment_status,
  to_status      appointment_status,
  reason         text,
  payload        jsonb NOT NULL DEFAULT '{}',
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX appt_events_idx ON appointment_events (appointment_id, created_at);

CREATE TABLE favorites (                 -- onglet « Favoris » de l'espace client
  client_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_id    uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (client_user_id, business_id)
);
```

### 5.6 Abonnements et paiements Mobile Money

```sql
CREATE TABLE subscriptions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id         uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  plan                subscription_plan   NOT NULL,
  status              subscription_status NOT NULL,
  amount_xaf          integer NOT NULL DEFAULT 0,       -- gelé au moment de la souscription (§10.4)

  trial_started_at    timestamptz,                      -- = validation KYC (§10.2)
  trial_ends_at       timestamptz,
  current_period_start timestamptz,
  current_period_end   timestamptz,
  next_due_on         date,                             -- « Prochaine échéance »
  auto_renew          boolean NOT NULL DEFAULT true,

  failed_attempts     smallint NOT NULL DEFAULT 0,      -- 2 échecs ⇒ IMPAYE (§10.5)
  past_due_since      date,
  cut_off_at          timestamptz,                      -- accès coupé automatiquement
  cancel_requested_at timestamptz,
  access_ends_at      timestamptz,                      -- fin de période déjà payée
  previous_plan       subscription_plan,                -- pour la réactivation
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX sub_active_per_biz ON subscriptions (business_id)
  WHERE status IN ('ESSAI','ACTIF','IMPAYE','COUPE','RESILIE');
CREATE INDEX sub_status_idx ON subscriptions (status, next_due_on);

CREATE TABLE payments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  business_id    uuid NOT NULL REFERENCES businesses(id),
  provider       text NOT NULL DEFAULT 'kpay',          -- KPay : agrégateur Mobile Money (MTN MoMo + Orange Money), §10.5
  provider_ref   text UNIQUE,                           -- 'MM-8841029'
  msisdn         text,                                  -- numéro débité
  amount_xaf     integer NOT NULL,
  period_label   text NOT NULL,                         -- 'juil. 2026' | '2026'
  period_start   date,
  period_end     date,
  status         payment_status NOT NULL DEFAULT 'PENDING',
  attempted_at   timestamptz NOT NULL DEFAULT now(),
  paid_at        timestamptz,
  failure_code   text,
  failure_message text,
  receipt_url    text,                                  -- NULL si ECHEC (§17.15)
  retry_of       uuid REFERENCES payments(id),
  idempotency_key text UNIQUE,
  raw_callback   jsonb,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_biz_idx ON payments (business_id, attempted_at DESC);
```

### 5.7 Plateforme : paramètres, modération, messages

```sql
CREATE TABLE platform_settings (          -- singleton : une seule ligne, id = 1
  id                   smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  price_monthly_xaf    integer NOT NULL DEFAULT 12000,
  price_yearly_xaf     integer NOT NULL DEFAULT 120000,
  yearly_discount_pct  smallint GENERATED ALWAYS AS (…) STORED, -- calculé des deux prix, arrondi au supérieur (§10.4, migration 0027)
  trial_length         smallint NOT NULL DEFAULT 14,
  trial_unit           trial_unit NOT NULL DEFAULT 'days',
  contact_phone        text NOT NULL,
  contact_email        citext NOT NULL,
  contact_address      text NOT NULL,
  platform_status      platform_status NOT NULL DEFAULT 'normal',
  maintenance_message  text,
  maintenance_eta      text,                              -- texte libre : « aujourd'hui 22:00 »
  superadmin_code_hash text NOT NULL,                     -- jamais en clair (§6.5)
  updated_by           uuid REFERENCES users(id),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE platform_settings_history (
  id         bigserial PRIMARY KEY,
  changed_by uuid REFERENCES users(id),
  diff       jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE moderation_log (             -- « Journal des actions » du back-office
  id            bigserial PRIMARY KEY,
  actor_user_id uuid NOT NULL REFERENCES users(id),
  action        moderation_action NOT NULL,
  target_type   text NOT NULL,            -- 'business' | 'user' | 'subscription' | 'settings' | 'admin'
  target_id     uuid,
  target_label  text NOT NULL,            -- nom lisible figé : 'Barber House Bonamoussadi'
  reason        text,                     -- obligatoire pour reject / suspend / ban
  metadata      jsonb NOT NULL DEFAULT '{}', -- { duration: '30', docs_checked: true, ... }
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX modlog_created_idx ON moderation_log (created_at DESC);

CREATE TABLE contact_messages (           -- formulaire public « Nous écrire »
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  email       citext NOT NULL,
  body        text NOT NULL,
  status      contact_msg_status NOT NULL DEFAULT 'new',
  read_at     timestamptz,
  handled_at  timestamptz,
  handled_by  uuid REFERENCES users(id),
  source_ip   inet,
  user_agent  text,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contact_status_idx ON contact_messages (status, received_at DESC);
```

### 5.8 Notifications

```sql
CREATE TABLE notifications (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel         notif_channel NOT NULL,
  template_key    text NOT NULL,          -- cf. matrice §15
  recipient_user_id uuid REFERENCES users(id),
  to_address      text NOT NULL,          -- MSISDN ou email
  locale          text NOT NULL DEFAULT 'fr',
  appointment_id  uuid REFERENCES appointments(id) ON DELETE CASCADE,
  business_id     uuid REFERENCES businesses(id) ON DELETE CASCADE,
  payload         jsonb NOT NULL DEFAULT '{}',
  status          notif_status NOT NULL DEFAULT 'queued',
  scheduled_for   timestamptz NOT NULL DEFAULT now(),
  sent_at         timestamptz,
  provider_ref    text,
  error           text,
  fallback_of     uuid REFERENCES notifications(id),  -- repli SMS d'un envoi WhatsApp échoué (§15)
  delivered_at    timestamptz,            -- accusé de livraison WhatsApp ; toujours NULL à 120 s ⇒ repli SMS
  idempotency_key text NOT NULL UNIQUE,   -- clé logique + canal : 'appt:<id>:reminder_h2:whatsapp', repli 'appt:<id>:reminder_h2:sms'
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notif_due_idx ON notifications (status, scheduled_for);
CREATE INDEX notif_fallback_idx ON notifications (fallback_of);

CREATE TABLE notification_preferences (
  user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  sms_enabled   boolean NOT NULL DEFAULT true,   -- couvre le couple WhatsApp + SMS : aucun réglage WhatsApp distinct (§15)
  email_enabled boolean NOT NULL DEFAULT true,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
```

### 5.9 Statistiques (agrégats du back-office et de l'espace pro)

Le back-office affiche « Évolution des RDV » et « Inscriptions » sur 3 granularités (7 jours / 8 semaines / 6 mois), plus des KPI (entreprises actives, dossiers KYC en attente, RDV sur la période, encaissé Mobile Money, revenu récurrent, essais en cours). L'espace pro affiche : RDV aujourd'hui, demandes en attente, réservations de la semaine, **taux de remplissage**.

```sql
CREATE MATERIALIZED VIEW daily_metrics AS
SELECT date_trunc('day', a.starts_at AT TIME ZONE 'Africa/Douala')::date AS day,
       a.business_id,
       count(*) FILTER (WHERE a.status IN ('CONFIRME','TERMINE'))       AS booked,
       count(*) FILTER (WHERE a.status = 'NO_SHOW')                     AS no_shows,
       count(*) FILTER (WHERE a.status = 'ANNULE')                      AS cancelled,
       sum(a.duration_minutes) FILTER (WHERE a.status IN ('CONFIRME','TERMINE')) AS booked_minutes
FROM appointments a GROUP BY 1,2;
CREATE UNIQUE INDEX daily_metrics_pk ON daily_metrics (day, business_id);
```

**Taux de remplissage** = `booked_minutes / minutes ouvrables de la période` (minutes ouvrables = somme des `business_hours` du jour − pause déjeuner − congés). Les tampons ne comptent **pas** comme du temps rempli.

---

## 6. Authentification et comptes

### 6.1 Inscription client

Champs : `full_name`, `email`, `password`, `password_confirm`, case **CGU obligatoire**.
Validations exactes (messages FR issus des maquettes) :

| Règle | Message FR | Message EN |
| --- | --- | --- |
| nom vide | `Entrez votre nom complet.` | `Enter your full name.` |
| email vide | `Entrez votre email.` | `Enter your email.` |
| email invalide (`/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i`) | `Format d'email invalide — exemple : vous@exemple.cm` | `Invalid email format — e.g. you@example.cm` |
| mot de passe vide | `Entrez votre mot de passe.` | `Enter your password.` |
| < 8 caractères | `8 caractères minimum.` | `8 characters minimum.` |
| confirmation ≠ | `Les deux mots de passe ne sont pas identiques.` | `The two passwords do not match.` |
| CGU non cochées | `Vous devez accepter les CGU pour continuer.` | `You must accept the terms to continue.` |
| email déjà pris (serveur) | `Cet email est déjà utilisé. Connectez-vous ou choisissez-en un autre.` | `That email is already in use. Log in or pick another.` |
| identifiants faux (serveur) | `Identifiants incorrects. Vérifiez votre email et votre mot de passe.` | `Incorrect credentials. Check your email and your password.` |

Jauge de robustesse : 3 segments, `floor(len/4)` plafonné à 3 — indicative, **non bloquante**.
Les erreurs ne s'affichent qu'après `blur` du champ ou tentative de soumission (`touched`).

### 6.2 Google OAuth

`Continuer avec Google` → compte créé/relié via `google_sub`. Le compte Google **n'apporte pas de numéro** → il passe obligatoirement par l'étape téléphone avec le message : `Compte Google connecté. Il ne manque que votre numéro pour finaliser.`

Mise en œuvre (flux « authorization code » OAuth 2.0 + OpenID Connect, PKCE S256, `state` et `nonce` liés au navigateur par un cookie signé de 10 min) :
- Un compte est retrouvé **par `google_sub` uniquement**. Une identité Google dont l'e-mail appartient déjà à un compte klnda sans ce `google_sub` est **refusée** (`Un compte existe déjà avec cette adresse e-mail. Connectez-vous avec votre mot de passe.`) : la rattacher d'office donnerait le compte existant à quiconque contrôle l'adresse Google.
- Un e-mail que Google n'a pas vérifié (`email_verified`) est refusé. Les comptes `admin`/`superadmin` ne se connectent jamais par Google.
- Un compte créé par Google n'a pas de mot de passe ; « Mot de passe oublié » lui permet d'en définir un. Continuer avec Google vaut acceptation des CGU (mention sous le bouton), enregistrée comme à l'inscription.
- Depuis l'inscription pro (`?type=pro`), le compte créé est `business_owner` et part vers l'onboarding entreprise.

### 6.3 Étape téléphone obligatoire (subtilité majeure)

Le numéro est **exigé pour accéder à l'espace client**, à l'inscription **comme à la connexion** :

- Après inscription email : étape 2/2 « Votre numéro, pour vos rappels. » → `Compte créé. Dernière étape avant votre espace.`
- **À la connexion**, si le compte n'a pas encore de numéro : redirection forcée vers la même étape → `Votre compte n'a pas encore de numéro de téléphone. Ajoutez-le pour accéder à votre espace — c'est obligatoire.`
- Validation : indicatif + **exactement 9 chiffres** (`Numéro incomplet — 9 chiffres attendus.`), vide → `Entrez votre numéro.` Indication permanente : `Format Cameroun : 9 chiffres, commence par 6.`
- Le bouton « Continuer » est **désactivé** tant que le numéro est invalide (les autres écrans laissent soumettre et affichent les erreurs).

Implémentation : middleware `requirePhone` sur toutes les routes client authentifiées, sauf la route de complétion du profil. Justification produit affichée : c'est le numéro utilisé pour les rappels SMS et celui que l'entreprise voit en cas d'imprévu.

### 6.3.1 Vérification du numéro par code (OTP) — obligatoire

Le numéro saisi n'est **pas** acquis : il doit être prouvé. L'écran de vérification suit immédiatement l'étape 6.3, et **seul un numéro vérifié ouvre l'espace client** (`users.phone_verified_at IS NOT NULL`).

| Élément | Règle |
| --- | --- |
| Longueur du code | **6 chiffres** |
| Canal | **WhatsApp en priorité, SMS en repli** si le numéro n'a pas de compte WhatsApp. L'écran l'annonce : `Envoyé par WhatsApp — par SMS si vous n'avez pas WhatsApp.` |
| Durée de vie | **10 minutes** |
| Renvoi | « Renvoyer le code » **verrouillé 60 secondes**, compte à rebours visible (`Renvoyer dans 47 s`) ; 5 envois maximum par heure et par numéro |
| Tentatives | **5 essais** par code, puis le code est brûlé et il faut en redemander un |
| Erreur | `Code incorrect. Vérifiez et réessayez.` — les 6 cases passent en rouge, la saisie n'est pas effacée |
| Saisie | 6 cases, avance automatique, retour arrière sur case vide, **collage d'un code complet accepté** (les 6 chiffres se répartissent), `autocomplete="one-time-code"` |
| Changer de numéro | lien **Modifier** vers l'étape 6.3 ; le code en cours est invalidé |
| Stockage | **hash du code**, jamais le code en clair |

Parcours complet : inscription (ou Google, ou connexion d'un compte sans numéro) → **6.3 numéro** → **6.3.1 code** → espace client. L'en-tête affiche « Étape 3 sur 3 · Vérification » (l'étape numéro devient « Étape 2 sur 3 »).

Un numéro déjà vérifié sur un autre compte est refusé (`users_phone_uniq`).

### 6.4 Mot de passe oublié

1. Saisie email → réponse **toujours identique** (anti-énumération) : `Un lien vous a été envoyé si ce compte existe. Il reste valable 30 minutes.`
2. Bouton « Renvoyer le lien » avec **compte à rebours** (`Renvoyer dans …`).
3. Écran de réinitialisation : règles affichées en direct — **8 caractères minimum**, **au moins un chiffre**, **les deux saisies identiques**.
4. Lien expiré / déjà utilisé → erreur explicite `Ce lien a expiré…` et retour à l'étape 1.
5. Token à usage unique, haché en base, invalidé après usage ; **toutes les sessions de l'utilisateur sont révoquées** après changement.

### 6.5 Création d'admin et changement de mot de passe imposé

- Un admin **ne s'auto-inscrit jamais**. Un `superadmin` le crée avec `nom + email + code superadmin`.
- Erreurs : `Renseignez le nom et l'e-mail.` / `Code superadmin requis.` / `Code superadmin incorrect.`
- Le code superadmin est **un secret de plateforme** (hash en base ou variable d'env, jamais en clair, jamais exposé par l'API ; la maquette contient `KLNDA-2026` **à titre de démo uniquement**).
- Création → e-mail d'activation avec **mot de passe temporaire** (`Klnda-7F2K9Q` en démo). Le nouvel admin apparaît en liste avec « Dernière connexion : jamais connecté ».
- **Première connexion : changement de mot de passe obligatoire et non contournable.** `/admin` reste bloqué tant que ce n'est pas fait (`must_change_password = true`). Règles, plus strictes que côté client :
  1. **12 caractères minimum**
  2. une majuscule **et** une minuscule
  3. au moins un chiffre
  4. **différent du mot de passe temporaire**
  5. les deux saisies identiques
- Le mot de passe temporaire devient invalide immédiatement après (`Le mot de passe temporaire est désormais invalide.`).
- « Retirer » un admin **révoque son accès immédiatement** (sessions comprises). Un `superadmin` **ne peut pas être retiré** depuis l'UI.
- Le mot de passe temporaire est valable **72 heures**. Tant qu'un admin n'a pas choisi son propre mot de passe (« invitation en attente »), le **superadmin**, muni du code superadmin, peut **renvoyer l'invitation** (un admin ordinaire voit l'équipe mais ne peut ni ajouter, ni réinviter, ni retirer : décision du 2026-12-11) : nouveau mot de passe temporaire par e-mail, l'ancien et ses sessions cessent de fonctionner, une invitation encore en file est annulée. Au plus une par minute. Un admin déjà activé utilise « Mot de passe oublié ».
- Le code superadmin se verrouille **15 minutes après 5 essais faux** pour l'admin qui le saisit (création comme renvoi) : `Trop d'essais. Réessayez dans 15 minutes.`

---

## 7. Cycle de vie d'un rendez-vous

### 7.1 Machine à états

```
                      ┌──────────────► REFUSE      (entreprise, motif obligatoire)
                      │
[client réserve] ──► EN_ATTENTE ────► CONFIRME ───► TERMINE   (après l'heure de fin)
                      │   │              │    └───► NO_SHOW   (entreprise, après l'heure)
                      │   │              └───────► ANNULE     (client ≥24h, ou entreprise, ou admin)
                      │   └──────────► MODIFIE ──► CONFIRME   (client accepte la proposition)
                      │                    └─────► ANNULE / REFUSE (client refuse, ou sans réponse)
                      └──────────────► ANNULE      (client annule sa demande)
```

Transitions autorisées, par acteur :

| De | Vers | Acteur | Condition |
| --- | --- | --- | --- |
| `EN_ATTENTE` | `CONFIRME` | entreprise | créneau toujours libre |
| `EN_ATTENTE` | `MODIFIE` | entreprise | créneau alternatif choisi et valide |
| `EN_ATTENTE` | `REFUSE` | entreprise | **motif non vide obligatoire** |
| `EN_ATTENTE` | `ANNULE` | client | à tout moment (c'est sa demande) |
| `MODIFIE` | `CONFIRME` | client | accepte le créneau proposé |
| `MODIFIE` | `ANNULE` | client | refuse le créneau proposé |
| `CONFIRME` | `ANNULE` | client | **≥ 24 h avant `starts_at`** (§7.6) |
| `CONFIRME` | `ANNULE` | entreprise / admin | à tout moment (notification client) |
| `CONFIRME` | `TERMINE` | système | après `ends_at`, si pas marqué no-show |
| `CONFIRME` | `NO_SHOW` | entreprise | uniquement pour un RDV **passé** |
| tout final | — | — | `REFUSE`, `ANNULE`, `TERMINE`, `NO_SHOW` sont **terminaux** |

Chaque transition écrit une ligne dans `appointment_events` et déclenche les notifications de §15.

### 7.2 Création par le client (fiche entreprise)

Parcours en 2 étapes visibles : **1)** choisir un service, **2)** choisir un créneau. La carte « Votre demande » récapitule service / créneau / durée / entreprise / total, et le bouton **Réserver** reste désactivé jusqu'à ce que service **et** créneau soient choisis.
Mention affichée avant envoi : `Votre demande sera soumise à validation par l'entreprise.`
Après envoi (modale) : `Demande envoyée.` — `Ce n'est pas encore un rendez-vous confirmé : l'entreprise doit valider votre demande.` + `Vous recevrez un message WhatsApp dès que l'entreprise aura répondu.` (Décision du 2026-12-09 : aucun délai de réponse n'est annoncé, klnda ne le maîtrise pas ; « l'entreprise » plutôt que « le salon », klnda servant tous les métiers.)

Le serveur doit **revalider la disponibilité** au moment de l'insertion (la contrainte d'exclusion de §5.5 est le garde-fou final) et renvoyer une erreur exploitable (`SLOT_TAKEN`) si le créneau a été pris entre-temps.

### 7.3 Confirmation par l'entreprise

Un clic. Le client reçoit un SMS de confirmation **avec l'adresse**. Le RDV apparaît dans l'agenda jour/semaine.

### 7.4 Refus par l'entreprise

**Motif obligatoire** : `Le motif est obligatoire — il est envoyé au client.` Le motif part **par SMS**.
Motifs pré-remplis proposés (raccourcis, modifiables) : `Créneau déjà pris`, `Coiffeuse en congé`, `Service indisponible ce jour`.

### 7.5 Proposition d'un autre créneau

- L'entreprise choisit un jour parmi les **5 jours proposables** puis un créneau. Les jours sans aucun créneau compatible sont affichés `complet` et **non cliquables**.
- Les créneaux incompatibles sont **barrés et désactivés**, avec l'infobulle `Pas assez de temps libre d'affilée pour <durée> min`.
- Si le jour sélectionné est complet : bouton « Aller au <premier jour libre> ». Si **aucun** jour n'a de place : `Aucun jour de la semaine n'a assez de temps libre d'affilée pour cette prestation. Libérez un créneau dans le planning, puis reprenez.`
- Le calcul utilise **la durée du service demandé + 10 min de tampon** (libellé affiché : `<durée> min + 10 min de tampon`).
- Résultat : statut `MODIFIE`, notification client, note affichée à l'entreprise : `Le client doit accepter la nouvelle date. Le RDV passe en statut « Modifié » en attendant sa réponse.`
- Le créneau proposé **doit être tenu** (il bloque la disponibilité) tant que le client n'a pas répondu.

### 7.6 Actions côté client (« Mes rendez-vous »)

Onglets : **À venir** (tous les statuts non clos), **Confirmés** (filtre `CONFIRME`), **Passés** (`TERMINE`, `NO_SHOW`), **Annulés** (`ANNULE`, `REFUSE`).

- Actions disponibles **uniquement** si statut ∈ {`EN_ATTENTE`, `CONFIRME`, `MODIFIE`}.
- **Demander une replanification** : toujours possible dans ces statuts ; note : `Votre nouvelle date sera soumise à validation par l'entreprise.` Toast : « L'entreprise vous répondra par WhatsApp. » (sans délai annoncé, décision du 2026-12-09).
- **Annuler le RDV** : autorisé **si et seulement s'il reste ≥ 24 h** avant le début.
  - autorisé → aide : `Annulation possible jusqu'à 24h avant le RDV.` ; toast : `Rendez-vous annulé.` / `Le salon a été prévenu. Aucun frais ne vous sera facturé.`
  - refusé → bouton désactivé + message en rose avec icône téléphone : `Annulation en ligne fermée : il reste moins de 24h. Appelez l'entreprise au <téléphone entreprise>.`
- Statuts clos : pas d'action, mais **« Réserver à nouveau »**. Textes : `REFUSE` → `Le salon n'a pas pu prendre ce créneau. Choisissez une autre date ou un autre salon.` ; autres → `Ce rendez-vous est clos. Vous pouvez réserver le même service à nouveau.`
- Détail affiché : date/heure, service, durée, adresse, contact, **« Demandé le »**, référence `KLN-xxxx`, prix.
- **Toute action passe par le compte.** Annuler ou demander une replanification exige d'être **connecté** : aucun jeton signé, aucune route publique d'action sur un rendez-vous. Les notifications WhatsApp/SMS/e-mail pointent vers « Mes rendez-vous », qui passe par l'écran de connexion si nécessaire (§18.2). La copie FAQ dit exactement cela.

### 7.7 No-show

L'entreprise peut marquer « Absence client » **seulement sur un RDV passé** (`starts_at < now`). Statut → `NO_SHOW` (`Le rendez-vous passe en statut « Non honoré ».`). L'action est réversible dans l'UI (bascule) : prévoir `POST/DELETE` symétriques et deux lignes d'audit. Les no-shows répétés sont un **motif de suspension** côté modération (§9.4).

### 7.8 Passage automatique à TERMINE

Tâche planifiée (toutes les 30 min, décision du 2026-12-08 pour ménager le forfait gratuit de la base) : `CONFIRME` avec `ends_at < now() - 15 min` et pas de `no_show_at` → `TERMINE`, `completed_at = ends_at`.

---

## 8. Services, horaires, congés

### 8.1 Services

- Champs : **nom (obligatoire** — `Donnez un nom au service.`), durée (min), tarif (FCFA), description optionnelle.
- Un service ajouté est **visible immédiatement** sur la page publique.
- Un service modifié : `Les changements s'appliquent aux nouvelles réservations ; les rendez-vous déjà pris ne bougent pas.` → **snapshots obligatoires** sur `appointments`.
- L'UI affiche le nombre de réservations par service (`38 réservations`) → compteur agrégé.
- État vide : `Ajoutez au moins un service : c'est ce que vos clients choisissent avant de voir vos créneaux.` **Une entreprise sans service actif ne peut pas recevoir de réservation** (la page publique n'affiche pas de créneaux : « Sélectionnez d'abord un service »).

### 8.2 Suppression d'un service

« Supprimer » = **archivage** (`archived_at`). `Il n'apparaît plus sur votre page publique.` Les rendez-vous historiques restent lisibles grâce aux snapshots. Ne jamais casser la clé étrangère.

### 8.3 Horaires hebdomadaires

- 7 lignes (lundi → dimanche), chacune : bascule **Ouvert / Fermé** + heure d'ouverture + heure de fermeture.
- Réouvrir un jour fermé réinitialise à `08:00 – 19:00` par défaut.
- **Tampon de 10 minutes appliqué automatiquement entre deux rendez-vous. Non modifiable en V1.** Le stocker malgré tout par entreprise (`buffer_minutes`) pour éviter une migration en V2.
- **Pause déjeuner 12:00 – 13:00** : aucune prestation ne peut la chevaucher (règle codée dans les maquettes ; la rendre configurable par entreprise, valeurs par défaut 12:00/13:00).

### 8.4 Congés et fermetures

- Date de début **obligatoire** (`Indiquez au moins une date de début.`), date de fin et motif optionnels.
- Effet : les créneaux de la période **disparaissent de la page publique**.
- **Subtilité forte : les RDV déjà confirmés sur la période ne sont PAS annulés automatiquement** — `prévenez les clients`. Le système doit donc (a) ne pas toucher aux RDV existants, (b) **avertir l'entreprise** qu'il existe N rendez-vous confirmés dans la période qu'elle vient de bloquer.
- Suppression d'un congé : `Les créneaux de la période redeviennent réservables.`

---

### 8.5 Synchronisation Google Calendar (espace pro › Profil)

Connexion OAuth 2.0 à un compte Google, **une entreprise ↔ un agenda**. **Périmètre de l'import, tranché (§18.11) : un seul `calendar_id`, choisi par l'entreprise au moment de la connexion.** Le flux OAuth fait choisir l'agenda dans la liste renvoyée par Google et klnda ne lit **que** celui-là — jamais tous les agendas du compte, jamais l'agenda personnel par défaut. Changer d'agenda = déconnecter puis reconnecter. Trois états, tous montrés dans l'UI :

| État | Ce que voit l'entreprise | Effet |
| --- | --- | --- |
| `off` | « Aucun agenda connecté », bouton **Connecter Google Calendar**, et la raison : `Synchronisez vos rendez-vous confirmés pour éviter les doubles réservations.` | aucun |
| `on` | badge **Connecté**, e-mail du compte lié, bouton **Déconnecter** | synchronisation active dans les deux sens |
| `error` | bandeau d'alerte discret : `Synchronisation interrompue — reconnectez votre compte.` + `Vos clients peuvent toujours réserver : seule la copie vers Google est en pause.` + bouton **Reconnecter** | export en pause, **réservations inchangées** |

**Règle non négociable : une panne de synchronisation ne bloque jamais la prise de rendez-vous.** L'état `error` est un avertissement visuel, jamais un mur.

Les deux sens :
1. **klnda → Google** : tout rendez-vous qui passe en `CONFIRME` crée un événement (titre = service + nom du client, durée = `duration_minutes`, lieu = adresse de l'entreprise) ; `google_event_id` est stocké sur le rendez-vous. `ANNULE`, `REFUSE` et les replanifications mettent l'événement à jour ou le suppriment.
2. **Google → klnda** : les événements « occupé » de l'agenda lié **bloquent les créneaux** au même titre qu'un rendez-vous (§12.3), tampon compris. Rafraîchissement par webhook `watch`, plus un rattrapage complet toutes les 30 minutes.

Échec de rafraîchissement du jeton → `status = error`, `last_error`, e-mail à l'entreprise. **Aucune conséquence sur la disponibilité publique.**

Déconnexion : les événements déjà poussés **restent dans l'agenda Google** (klnda ne nettoie pas), les rendez-vous restent dans klnda — `Vos rendez-vous restent dans klnda.`

Mise en œuvre :
- **Autorisations minimales** : `calendar.calendarlist.readonly` (lister les agendas pour en choisir un) et `calendar.events.owned` (événements des seuls agendas **possédés** par le compte). Un consentement où une autorisation est décochée, ou sans jeton de rafraîchissement, est refusé. Seul un agenda que Google liste comme possédé peut être choisi ; rien n'est présélectionné.
- **Jetons chiffrés au repos** (AES-256-GCM, trousseau `TOKEN_ENCRYPTION_KEYS` rotatif, valeur liée à sa ligne et à son champ), jamais renvoyés par l'API ; révoqués chez Google à la déconnexion.
- **klnda → Google** : chaque changement de statut écrit une ligne dans `calendar_outbox` dans la même requête ; le processus `npm run calendar` (toutes les 30 min) aligne l'événement sur le statut **courant** du rendez-vous (`CONFIRME`, `TERMINE`, `NO_SHOW` → l'événement existe ; sinon il est supprimé). La prise et la confirmation de rendez-vous n'appellent jamais Google, et l'écriture dans la file ne peut pas les faire échouer. Reprises espacées (1 min, 5 min, 30 min, 2 h, puis 6 h).
- **Google → klnda** : événements « occupé » de l'agenda lié sur 120 jours (les événements « disponible », annulés ou créés par klnda sont ignorés ; un événement « toute la journée » occupe la journée dans le fuseau de l'entreprise), remplacés d'un seul tenant à chaque passage de 30 min et sur notification `watch` (si `GOOGLE_CALENDAR_WEBHOOK_URL` est configurée), authentifiée par le jeton du canal comparé en empreinte à temps constant.
- **Erreur** : un rafraîchissement refusé passe l'intégration en `error`, envoie **un seul** e-mail `gcal_sync_error`, et les blocs importés cessent de compter ; une panne passagère est simplement reprise.

---

## 9. Entreprise : profil public, lien, KYC, modération

### 9.0 Onboarding entreprise — 3 étapes

Après création du compte pro (§6), l'entreprise passe par un parcours en trois étapes : barre de progression, retour arrière libre, validation par étape.

**Étape 1 — Infos entreprise.** Nom, catégorie, téléphone, adresse, quartier, ville, e-mail, logo. Tous obligatoires **sauf le logo**. Messages : `Indiquez le nom de votre entreprise.` · `Choisissez une catégorie.` · `Indiquez un numéro de téléphone.` · `Indiquez votre adresse.` · `Indiquez votre quartier.` · `Choisissez votre ville.` · `Entrez un e-mail.` / `Format d'e-mail invalide — exemple : contact@exemple.cm`.

**Étape 2 — Justificatifs KYC : RCCM et NIU, et rien d'autre.** PDF ou JPG, 5 Mo maximum par pièce, les deux obligatoires : `Déposez le RCCM et le NIU pour continuer.` Note permanente : `Seules ces deux pièces sont demandées. Le nom porté sur les documents doit correspondre à celui de la fiche entreprise.` Chaque pièce déposée peut être remplacée ou retirée.

**Étape 3 — Récapitulatif.** Relecture de toutes les valeurs et des deux fichiers, chaque bloc doté d'un **Modifier** qui renvoie à l'étape concernée. Rappel avant envoi : `Réponse sous 48 heures ouvrées. Votre fiche reste invisible dans les recherches jusqu'à la validation.` CTA **Envoyer mon dossier** → `kyc_status = ATTENTE`, `kyc_submitted_at = now()`.

**Écran de confirmation.** `Dossier envoyé.` — réponse sous 48 h ouvrées ; l'entreprise peut déjà configurer services, horaires et profil ; sa fiche n'est ni visible ni réservable ; **les 14 jours d'essai démarrent à la validation** (§10.2).

**Espace pro pendant l'examen (`kyc_status = ATTENTE`)** — accès restreint mais utile :
- **autorisé** : profil, services, horaires, congés, lien de réservation, abonnement en lecture ;
- **bloqué** : fiche non indexée en recherche, lien public sans réservation possible ;
- **aucune bannière d'essai** — l'essai n'a pas commencé, l'afficher serait faux. À la place, un bandeau permanent : `Votre dossier est en cours d'examen. Votre fiche n'est pas encore visible dans les recherches.` avec un raccourci vers le statut de vérification.

### 9.1 Profil public

Champs éditables : nom de l'entreprise, catégorie, adresse, quartier/ville, téléphone, e-mail, **logo** (JPG/PNG carré, min 500×500, max 2 Mo) et **bannière** (JPG/PNG paysage, 1600×500 recommandé, ratio 16:5, max 4 Mo — recadrage serveur en 1600×500). Mode lecture / mode édition explicite avec Enregistrer / Annuler.

### 9.2 Lien de réservation

- URL publique : `klnda.cm/<slug>`. Actions : **Copier**, **Partager sur WhatsApp** (`https://wa.me/?text=…`), **Télécharger le QR** (PNG prêt pour l'impression).
- Le QR encode l'URL publique. La maquette dessine un faux QR : **générer un vrai QR côté serveur**.
- Le slug est unique, immuable après création (ou redirection 301 si changé).

### 9.3 Statut de vérification vu par l'entreprise

| État | Message affiché | Actions offertes |
| --- | --- | --- |
| `VALIDE` | `Votre entreprise est vérifiée. Votre fiche est visible dans les recherches et accepte les réservations.` | voir mes justificatifs |
| `ATTENTE` | `Votre dossier est en cours d'examen. Réponse sous 48 heures ouvrées. Votre fiche reste invisible jusqu'à la validation.` | voir mes justificatifs |
| `REJETE` | `Votre dossier n'a pas été validé. Corrigez le point signalé puis renvoyez-le — un nouvel examen est lancé automatiquement.` + **motif du rejet affiché** | **renvoyer mon dossier**, voir justificatifs, contacter le support |
| `SUSPENDU` | `Votre fiche a été suspendue et n'accepte plus de réservations. Contactez le support pour connaître la marche à suivre.` | contacter le support |

Le renvoi de dossier repasse **automatiquement** en `ATTENTE` (`Dossier renvoyé — examen en cours.`) et incrémente `submission_no`.

### 9.4 Revue KYC par l'admin

- File d'attente triée, filtres par statut, recherche par nom/ville/catégorie.
- Fiche : raison sociale, catégorie, adresse + ville, responsable, téléphone, e-mail, **RCCM**, **NIU**, date d'inscription, référence `KL-xxxx`.
- **Visionneuse de documents** : **2 pièces, RCCM et NIU — pas de troisième document, pas de CNI**, zoom 80 %→160 %, consigne : `Vérifiez que le nom, le numéro et la date correspondent à la fiche entreprise avant de décider.` Valider/Rejeter directement depuis la visionneuse.
- **Valider** → `VALIDE` : l'entreprise peut publier ses services et recevoir des réservations, **et l'essai gratuit démarre** (§10.2). Journal : « RCCM et NIU conformes. » ou « Pièces vérifiées dans la visionneuse. »
- **Numéros déjà vus** : la fiche liste les autres entreprises ayant déclaré le même RCCM ou NIU (comparés sans espaces, tirets, barres ni casse). **Alerte rouge** si l'une est bannie ou suspendue — cas d'une entreprise bannie revenue sous un autre compte — et repère `Numéro déjà banni` dans la file. Une correspondance avec une entreprise en règle s'affiche en simple information : un second point de vente de la même société partage ses numéros (§2). L'alerte ne bloque rien, l'admin décide.
- **Rejeter** → **seulement un dossier en attente** (`ATTENTE`) ; une entreprise déjà validée se **suspend**, elle ne se rejette pas (décision du 2026-12-11 : un rejet laissait tourner l'abonnement payé d'une entreprise devenue `REJETE`). Motif **obligatoire**, envoyé par e-mail, redépôt possible. Motifs pré-remplis : `Document illisible`, `NIU non conforme`, `Activité hors périmètre`.
- **Suspendre** → motif **obligatoire** + **durée** : `7 jours` | `30 jours` | `Jusqu'à révision`. Effet : `Le compte reste visible mais ne prend plus de réservations.`
- Motif d'erreur si vide : `Le motif est obligatoire — il est transmis au compte concerné.`

### 9.5 Modération des comptes (entreprises **et** clients)

Recherche par nom, e-mail **ou numéro de téléphone**. Actions : **Suspendre** (motif + durée) et **Bannir**. Un compte banni s'affiche grisé, actions retirées, mention `compte supprimé`.

**Suspension d'un client — conséquences exactes (§18.10, tranché) :**
1. **Les rendez-vous déjà confirmés restent valides.** Ils ne sont ni annulés ni masqués, l'entreprise les garde dans son agenda, les rappels J-1 et H-2 partent normalement.
2. **Seules les nouvelles demandes sont bloquées** pendant la suspension : `POST /api/appointments` renvoie `ACCOUNT_SUSPENDED`, et la fiche entreprise affiche le blocage au lieu du bouton **Réserver**.
3. Le client conserve la **lecture** de « Mes rendez-vous » et le droit d'**annuler** (règle des 24 h inchangée) : on ne le pousse pas au no-show.
4. Fin de suspension (`suspended_until` atteint, ou levée par un admin) : `status = active`, la réservation redevient possible sans action de sa part.
   L'accès se lit sur la date : une suspension dont `suspended_until` est passé ne suspend plus rien, même avant que la tâche `liftExpiredSuspensions` ait remis le statut à jour. Même règle pour une entreprise (`SUSPENDU` → `VALIDE`). Une suspension d'entreprise ne se pose que sur une fiche `VALIDE` : sa fin ramène à `VALIDE`, elle ne doit jamais valider un dossier que personne n'a examiné.

### 9.6 Bannissement (irréversible)

Confirmation par **saisie du mot `BANNIR`** (`BAN` en EN) — `Le mot ne correspond pas.` si erreur.
Conséquences à implémenter littéralement :
1. **Les réservations à venir sont annulées et les clients notifiés.**
2. **La page publique et le lien de réservation renvoient une 404.**
3. **Les remboursements Mobile Money en attente doivent être traités manuellement** (pas d'automatisation ; produire une tâche/notification pour l'équipe finance).
Le compte est retiré de la plateforme et **ne peut pas être restauré** ; l'événement est journalisé.

### 9.7 Effets de statut — table de vérité

| Statut entreprise | Visible en recherche | Page publique | Prend des réservations | Espace pro |
| --- | --- | --- | --- | --- |
| `ATTENTE` | non | non | non | oui (lecture/écriture, sauf publication) |
| `VALIDE` + abonnement OK | oui | oui | oui | oui |
| `VALIDE` + `IMPAYE` | oui | oui | oui (jusqu'à la coupure) | oui + bandeau de relance |
| `VALIDE` + `COUPE` | **non mise en avant** | oui, sans réservation | **non** | **lecture seule** |
| `REJETE` | non | non | non | oui, écran « renvoyer mon dossier » |
| `SUSPENDU` | oui | oui | **non** | oui, en lecture |
| `BANNI` | non | **404** | non | non |

---

## 10. Abonnement, tarifs, Mobile Money

### 10.1 Correspondance des vocabulaires

| `plan` | `subscription_status` | Espace pro | Back-office |
| --- | --- | --- | --- |
| `trial` | `ESSAI` | « Essai gratuit en cours », compteur de jours | `Période d'essai` |
| `monthly` / `yearly` | `ACTIF` | « Abonnement mensuel/annuel actif » | `Actif` |
| `monthly` / `yearly` | `IMPAYE` | bandeau de relance | `Impayé` + retard en jours |
| `monthly` / `yearly` | `COUPE` | espace en lecture seule | `Coupé` |
| `monthly` / `yearly` | `RESILIE` | « Votre abonnement prend fin le … » | résilié, renouvellement `Désactivé` |
| `trial` | `EXPIRE` | « Essai terminé », plus de réservations | à réactiver |

### 10.2 Essai gratuit

- Durée pilotée par `platform_settings` : **14 jours** par défaut, unité configurable (jours / semaines / mois).
- **L'essai démarre à la validation du dossier KYC**, pas à l'inscription : `Les nouvelles entreprises disposent de 14 jours d'essai gratuit à compter de la validation de leur dossier.`
- **Aucun moyen de paiement demandé à l'inscription.**
- Toutes les fonctionnalités sont ouvertes pendant l'essai.
- Bandeau permanent dans l'espace pro (masqué sur l'écran « Mon abonnement ») : `Version d'essai — N jours restants`. Jauge : `(durée − restants) / durée`.
- Fin d'essai sans souscription → `EXPIRE` : `Votre page publique n'accepte plus de nouvelles réservations. Activez un abonnement pour la remettre en ligne.` **Les RDV déjà pris subsistent.**

### 10.3 Formules

| Formule | Prix par défaut | Note affichée |
| --- | --- | --- |
| Mensuel | **12 000 FCFA / mois** | `Sans engagement` |
| Annuel | **120 000 FCFA / an** | `2 mois offerts`, badge `−17 %` |

Fonctionnalités incluses (identiques dans les deux formules) : réservations en ligne illimitées, agenda, **rappels WhatsApp, SMS et e-mail**, page publique et lien de réservation, **statistiques de remplissage** (consultation à l'écran). Annuel : + support prioritaire, facturation annuelle unique.
**Pas d'export de statistiques en V1** (§18.9) : ni la page « Pour les entreprises », ni l'écran « Mon abonnement » ne doivent le mentionner.
**Pas de commission sur les réservations. Le prix ne dépend pas du volume.**

### 10.4 Tarifs pilotés par l'admin

- Champs : prix mensuel, prix annuel, durée d'essai (nombre + unité).
- **Réduction annuelle (badge)** : **calculée** à partir des deux prix, jamais saisie (décision du 2026-12-09, qui remplace le champ libre d'origine : une erreur de calcul affichait « −17 % » pour une économie de 20 %). Valeur : `(12 × mensuel − annuel) / (12 × mensuel)`, en pour cent **entier arrondi à l'entier supérieur** (20,1 % → 21 %, jamais de virgule), 0 si l'annuel n'économise rien (pas de badge). Calculée par la base (colonne générée, migration 0027) ; le back-office l'affiche en lecture seule à côté de l'économie en FCFA.
- Enregistrer applique les valeurs **côté public immédiatement** (`Les nouvelles valeurs sont appliquées côté public.`) — landing, page entreprises et espace pro lisent la même source.
- Les abonnements **en cours gardent leur prix** (`subscriptions.amount_xaf` gelé) ; un changement de tarif s'applique au renouvellement suivant.

### 10.5 Paiement, impayé, coupure

> **Passage à SasPay (décision du 2026-12-12)** : SasPay remplace KPay pour les nouveaux paiements
> (MTN MoMo `mtn_cm` et Orange Money `orange_cm`, XAF). Les **frais SasPay sont retenus sur le
> prix** (`fee_charge_mode = DEDUCTED`) : l'entreprise paie exactement le prix de sa formule, la
> plateforme reçoit le prix moins les frais. L'opérateur est déduit du préfixe du numéro (pas de
> portabilité au Cameroun) ; pour Orange Money, SasPay renvoie une page de paiement que l'entreprise
> ouvre pour valider. Webhook signé `/api/webhooks/saspay` (signature sur `horodatage.corps`,
> fenêtre de 5 minutes), **puis vérification du statut et du montant auprès de SasPay** avant tout
> règlement : le contenu du webhook n'est jamais cru tel quel. `payments.provider = 'saspay'`,
> identifiant SasPay dans `provider_ref`. Les paiements KPay déjà lancés restent lisibles. Les
> mentions « KPay » ci-dessous décrivent l'intégration d'origine. Clés `sk_test_` en mode test,
> `sk_live_` en mode réel.

> **Phase de test (décision du 2026-12-05)** : avant d'encaisser de vrais paiements, le client teste
> les abonnements avec l'**environnement de test de KPay** (aucun argent réel). Réglage
> `PAYMENTS_MODE=test` : l'API n'accepte alors que des clés `kpay_test_` et des paiements marqués
> « test », et la page d'abonnement affiche un bandeau « Mode test ». Pour ouvrir les vrais
> paiements : `PAYMENTS_MODE=live`, clés `kpay_live_`, et **remise à zéro des abonnements payés
> pendant le test** (ils ont été accordés contre des paiements fictifs).

- **Mobile Money uniquement, via KPay** — fournisseur **fixé au devis-contrat signé**, point clos (§18.12). KPay agrège MTN MoMo et Orange Money : une seule API, **un** webhook signé, **un** jeu de codes d'échec. `payments.provider = 'kpay'`, référence fournisseur `MM-xxxxxxx` dans `provider_ref`.
- Nouvelle tentative : déclenchée par l'entreprise (bouton de paiement) ou par la relance admin — **jamais de retry silencieux en boucle**. Chaque tentative est une ligne `payments` (`retry_of`) avec sa propre `idempotency_key`.
- Reçu PDF téléchargeable pour chaque paiement réussi ; **un paiement en échec n'a pas de reçu** : `Aucun reçu disponible.` / `Ce règlement a échoué : aucun montant n'a été prélevé.`
- Historique visible côté pro (« Historique de paiement ») et côté admin (« Historique des paiements » par entreprise), y compris les échecs.
- **Deux prélèvements échoués ⇒ statut `IMPAYE`.** Message client : `Deux prélèvements Mobile Money ont échoué. Sans paiement sous 7 jours, l'accès est coupé automatiquement.`
- L'admin voit le **retard en jours** (`13 jours de retard`) et peut :
  - **Relancer** → SMS + e-mail avec le lien de paiement Mobile Money ;
  - **Couper l'accès** → `COUPE` : `L'espace pro est en lecture seule jusqu'au paiement.`
- **Coupure automatique** à J+7 d'impayé si aucun paiement (tâche planifiée, journalisée `cut_access` par l'acteur `system`).
- Un paiement réussi depuis `IMPAYE` ou `COUPE` restaure `ACTIF`, remet `failed_attempts = 0` et recalcule `next_due_on`.

### 10.6 Résiliation (2 étapes)

1. **Étape 1 — conséquences**, affichées telles quelles :
   - `Vous conservez l'accès complet jusqu'au <fin de période payée>, fin de la période déjà payée.`
   - `Ensuite, votre page repasse en visibilité limitée : plus de mise en avant dans la recherche ni de réservation en ligne.`
   - `Vos rendez-vous, services et historique sont conservés. Vous pouvez réactiver à tout moment.`
2. **Étape 2 — confirmation par saisie du mot `RESILIER`** (`CANCEL` en EN). CTA désactivé visuellement tant que le mot n'est pas correct ; erreur : `Saisissez exactement RESILIER pour confirmer.`

Effets : `status = RESILIE`, `auto_renew = false`, `access_ends_at` = fin de période, `previous_plan` conservé. Aucune nouvelle facturation. **Réactivation** possible à tout moment → reprend `previous_plan` et le renouvellement automatique.

---

## 11. Recherche et fiche publique

### 11.1 Recherche

- Deux champs : **quoi** (service, ex. « coiffure, tresses ») et **où** (ville / quartier).
- Filtres : **catégorie** (`Tout`, Coiffure, Beauté, Ongles, Barbier), **disponibilité** (`Toutes dispos`, `Aujourd'hui`, `Cette semaine`), **tri** (`Proximité`, `Pertinence`, `Nom A-Z`).
- Chips de filtres actifs, supprimables une par une + `Tout effacer`.
- Résultat : compteur (`N entreprises trouvées`), cartes (photo, nom, catégorie, quartier, **distance**, **prochain créneau**, liste de services, CTA Réserver).
- **Pagination : 5 résultats puis « Charger plus » par lot de 3**, jusqu'à `Fin des résultats`.
- **Carte** avec pins positionnés par lat/lng, 3 paliers de zoom, survol synchronisé liste ↔ pin. Sur mobile : onglets `Liste` / `Carte`.
- États : résultats, **vide**, **chargement** (squelettes), **erreur réseau** (`Connexion perdue.` + `Réessayer`).
- État vide → deux sorties : `Retirer les filtres` et **`Élargir à tout le Cameroun`** (la recherche passe de `Douala` à `Cameroun`).

### 11.2 Ce que le serveur doit exposer

`GET /api/search?q=&city=&area=&category=&availability=&sort=&cursor=` renvoyant, par entreprise : nom, catégorie, quartier, ville, `distance_km` (calculée depuis la position du client ou le centroïde de la ville), `next_slot` (libellé + instant ISO), 2–3 services représentatifs, photo, slug.
**Seules les entreprises `VALIDE` non bannies, avec abonnement non coupé et au moins un service actif, sont indexées.**

### 11.3 Filtre de disponibilité

`Aujourd'hui` / `Cette semaine` exigent de connaître le prochain créneau libre **sans recalculer toute la grille pour chaque résultat**. Retenir : colonne dénormalisée `businesses.next_available_at` + `next_available_service_id`, recalculée (a) à chaque changement de RDV, d'horaires, de congés ou de service, (b) par un job de nuit, (c) au franchissement de l'instant stocké. `distance` : PostGIS ou formule haversine si PostGIS est exclu.

### 11.4 Fiche entreprise publique

- Bannière + logo, nom, catégorie, badge **Ouvert / Fermé** calculé sur les horaires du jour, `Aujourd'hui 08:00 – 19:00`, bouton **Partager** (copie du lien).
- Deux onglets : **Services** (sélection à l'étape 1) et **Infos** (horaires de la semaine, à propos, équipements : Wi-Fi, Mobile Money, Parking, Enfants bienvenus).
- Colonne de droite persistante : récapitulatif « Votre demande » + total + CTA.
- **Les créneaux ne s'affichent qu'après le choix d'un service** : `Sélectionnez d'abord un service` — `Les créneaux affichés dépendent de la durée du service choisi.`
- Navigation par semaine ; légende `Libre` / `Pris` / `Votre choix` ; créneaux pris **barrés**.
- En-tête de grille : `Créneaux du <jour> <n> <mois> · <durée> + 10 min de remise en état`.

---

## 12. Algorithme de disponibilité (normatif — à réimplémenter à l'identique)

C'est le cœur du produit. Le même calcul sert (a) à la page publique, (b) aux créneaux alternatifs proposés par l'entreprise, (c) au champ `next_available_at`.

### 12.1 Constantes

| Constante | Valeur | Origine |
| --- | --- | --- |
| Grille de départs | pas de **30 min** (`08:00, 08:30, … 17:30`) | grille publique |
| `BUFFER` | **10 min** | tampon de remise en état, non éditable V1 |
| Ouverture / fermeture | par jour, `business_hours` (défaut `08:00 – 19:00`, vendredi `08:00 – 20:00`, samedi `07:30 – 20:00`, dimanche fermé) | maquettes |
| Pause déjeuner | `12:00 – 13:00` | aucune prestation ne peut la chevaucher |

### 12.2 Règle exacte

Un départ `start` est réservable pour une durée `dur` si **les cinq conditions** sont vraies :

```
from = start ; to = start + dur

(1) from >= opens_at
(2) to + BUFFER <= closes_at            -- le tampon doit tenir avant la fermeture
(3) NOT (to > lunch_start AND from < lunch_end)   -- aucun chevauchement de la pause
(4) pour chaque RDV existant b :
        to + BUFFER <= b.from   OU   from >= b.to + BUFFER
    (b.to = b.from + b.duration ; le tampon s'applique APRÈS le RDV existant
     ET APRÈS le nouveau : il est compté des deux côtés)
(5) start > maintenant, dans le fuseau de l'entreprise
    -- un départ déjà commencé n'est jamais proposé ni accepté (ajouté le 2026-11-21 : les
       quatre conditions ci-dessus le supposaient sans le dire, et un créneau passé
       d'aujourd'hui restait réservable)
```

Implémentation de référence (JS des maquettes, à transposer) :

```js
const fitsAt = (start, durMin, booked) => {
  const from = toMin(start), to = from + durMin;
  if (to + BUFFER > toMin(CLOSE) || from < toMin(OPEN)) return false;
  if (to > toMin(LUNCH[0]) && from < toMin(LUNCH[1])) return false;
  return booked.every(b => {
    const bFrom = toMin(b.at), bTo = bFrom + b.min + BUFFER;
    return to + BUFFER <= bFrom || from >= bTo;
  });
};
```

### 12.3 Conséquences comportementales attendues

- La liste des créneaux **change quand on change de service** : un service de 120 min ouvre beaucoup moins de départs qu'un de 30 min. Recalcul obligatoire à chaque changement d'étape 1 (l'UI montre un état de chargement).
- Le compteur par jour (`3 libres`, `complet`) est **le nombre de départs valides pour le service choisi**, pas le nombre d'heures vides.
- Un jour fermé (`business_hours.is_closed`) ou en congé → 0 créneau, jour **non cliquable**.
- Semaine entière sans créneau → proposer la **semaine suivante** ; jour complet mais semaine ouverte → proposer **le premier jour libre**.
- Les RDV qui « occupent » la grille sont ceux de statut `EN_ATTENTE`, `CONFIRME`, `MODIFIE` (cf. §17.5) ; `REFUSE`, `ANNULE`, `TERMINE`, `NO_SHOW` libèrent le créneau. S'y ajoutent les **blocs occupés importés de Google Calendar** (`calendar_busy_blocks`) quand la synchronisation est active (§8.5).

### 12.4 Endpoint attendu

```
GET /api/businesses/:slug/availability?service_id=…&from=2026-08-10&days=7
→ { timezone:"Africa/Douala",
    service:{ id, duration_minutes, buffer_minutes },
    days:[ { date:"2026-08-10", weekday:0, is_closed:false, closure:null,
             free_count:3, slots:[{time:"08:30", available:true}, …] } ] }
```

Le serveur renvoie **toute la grille** avec un booléen par créneau (l'UI barre les indisponibles) — pas seulement les créneaux libres.

---

## 13. Back-office : vue d'ensemble et paramètres

### 13.1 Sections

`Vue d'ensemble` · `Entreprises` (badge = dossiers en attente) · `Abonnements` (badge = impayés) · `Modération` · `Paramètres` (badge = messages non lus).

### 13.2 Vue d'ensemble

- KPI : entreprises actives, **en attente KYC** (compté en direct), RDV sur la période, encaissé Mobile Money + nombre d'impayés en cours.
- Graphique double série **RDV / Inscriptions**, granularité `Jour` (7 j) · `Semaine` (8 s) · `Mois` (6 m).
- Bloc **« Actions requises »**, trié par urgence : **deux cartes seulement** — dossiers KYC en attente (avec ancienneté du plus vieux) et impayés récents. Chaque carte est un **raccourci qui pré-filtre** la section cible.
- **La carte « Signalements clients » est retirée** (§18.8) : aucun écran de signalement, aucune table `reports` en V1. Un compteur qui ne mène nulle part est un bug, pas une fonctionnalité.

### 13.3 Paramètres

Trois onglets :
1. **Général** — tarifs, essai, infos de contact publiques (téléphone, e-mail, adresse — affichées sur la page Contact), **statut de la plateforme** (`Normal` / `Maintenance`) + message de maintenance + **aperçu de la page publique**. Boutons `Enregistrer les paramètres` / `Annuler les modifications`.
2. **Équipe Admin** — liste des admins (nom, e-mail, rôle `Superadmin`/`Admin`, dernière connexion), ajout (§6.5), retrait.
3. **Messages Contact** — liste filtrable `Tous` / `Non lus` / `Traités`, badge de non-lus, détail, `Marquer comme lu`, `Marquer comme traité`, `Répondre par e-mail` (mailto). **Ouvrir un message le passe automatiquement de `new` à `read`.** Chaque changement de statut est journalisé.

### 13.4 Mode maintenance

- `platform_status = maintenance` → **tous les visiteurs, clients comme professionnels**, voient la page de maintenance : badge `Maintenance en cours`, titre `Nous revenons très vite.`, message libre de l'admin, `Retour prévu <eta>`, e-mail de contact.
- Message par défaut : « klnda est en maintenance le temps d'une mise à jour de nos serveurs de réservation. **Vos rendez-vous déjà confirmés sont conservés — rien n'est perdu.** Retour prévu aujourd'hui à 22:00. »
- **Le back-office `/admin` doit rester accessible** (sinon impossible de désactiver le mode). Les jobs planifiés (rappels) continuent.
- Page **404** distincte : `Cette page n'existe pas.` + retours `Accueil` / `Centre d'aide` + référence technique.

---

## 14. Pages publiques, légal, données personnelles

### 14.1 Pages statiques

`Contact` (formulaire → `contact_messages`, réponse annoncée **sous 24 heures ouvrées**, mention `Vos coordonnées servent uniquement à vous répondre.`), `FAQ`, `Aide entreprises` (parcours en 4 étapes : créer le compte → faire vérifier (48 h ouvrées) → régler l'agenda → partager le lien), `CGU`, `Confidentialité`, `Cookies`. Les coordonnées affichées viennent de `platform_settings`.

### 14.2 Engagements produits pris dans la FAQ (contraintes techniques)

| Promesse publique | Contrainte d'implémentation |
| --- | --- |
| « klnda est gratuit pour les clients : aucun frais de réservation » | aucun débit client dans le système |
| « Le créneau est libéré immédiatement » après annulation | libération synchrone, pas de job différé |
| « Un créneau réservé disparaît de la liste dans la seconde » | invalidation de cache immédiate / lecture live |
| Annuler ou déplacer un rendez-vous | **connexion obligatoire** : le lien reçu par WhatsApp/SMS/e-mail pointe vers « Mes rendez-vous » et passe par la connexion. **Aucun lien signé anonyme** (§18.2). La copie FAQ a été corrigée en ce sens. |
| Vérification « en général 48 heures ouvrées » | SLA à mesurer sur `kyc_submitted_at → kyc_reviewed_at` |
| Réponse support « sous 24 heures ouvrées » | SLA sur `contact_messages` |
| « Les données de compte sont supprimées sous 30 jours ; les informations de facturation sont conservées le temps imposé par la loi comptable » | soft delete + `purge_due_at = deleted_at + 30 j`, job de purge, **conservation des `payments` et pièces comptables** |
| Rappels **la veille (J-1) et deux heures avant (H-2)**, WhatsApp avec repli SMS | §15 — intervalles **fixes**, conformes au CDC, aucun réglage exposé |

---

## 15. Matrice de notifications

> **Écart décidé le 2026-12-04 (client) : pas de SMS en production pour l'instant.** Un nom
> d'expéditeur SMS doit être enregistré auprès des opérateurs, ce qui exige un RCCM que l'entreprise
> n'a pas encore. En attendant :
>
> - **plus aucun SMS en canal propre** : tout ce que ce tableau envoie par SMS part par **WhatsApp**,
>   et les notifications destinées à l'**entreprise** partent aussi par **e-mail** (WhatsApp + e-mail
>   + badge in-app) ;
> - le **repli SMS** reste dans le code mais est **coupé** par le réglage `SMS_ENABLED=false` :
>   un échec WhatsApp n'a donc pas de repli, et le point 3 ci-dessous (« jamais zéro ») ne tient plus ;
> - le **code de vérification du téléphone** part par WhatsApp seulement. Un numéro **sans WhatsApp
>   ne peut pas être vérifié** : l'inscription s'arrête avec le message « Vérifiez que ce numéro a
>   WhatsApp ». Choix délibéré du client, plutôt que de laisser passer un numéro non vérifié.
>
> Pour revenir au comportement ci-dessous une fois un nom d'expéditeur approuvé : `SMS_ENABLED=true`,
> `MBOASMS_SENDER_ID` réglé, aucun changement de code.

Canaux actifs en V1, conformément au CDC : **SMS, e-mail et WhatsApp Business API**. WhatsApp couvre **l'OTP de connexion, la confirmation, la modification, le refus et les rappels J-1 et H-2** — c'est un canal complet, pas un supplément réservé à l'OTP et au partage de lien.

**Règle de routage, valable pour toute notification de rendez-vous destinée au client : WhatsApp d'abord, repli SMS automatique en cas d'échec.**

1. La notification est mise en file sous sa **clé logique** (colonne de gauche du tableau, ex. `appt:<id>:reminder_h2`) et part d'abord en **WhatsApp** — `idempotency_key = '<clé logique>:whatsapp'`.
2. Le **repli SMS** (`'<clé logique>:sms'`, `fallback_of` renseigné) est déclenché **automatiquement** dans l'un de ces cas : erreur d'API WhatsApp, statut `failed` / `undelivered` reçu du webhook, numéro sans compte WhatsApp, ou **absence d'accusé de livraison au bout de 120 secondes**.
3. Le client reçoit donc **un** message dans le cas normal et **jamais zéro** dans le cas dégradé. Un échec WhatsApp ne produit **aucune erreur visible**, ni côté client ni côté entreprise.
4. **Aucun réglage WhatsApp séparé** : `notification_preferences.sms_enabled` gouverne le couple WhatsApp + SMS ; le désactiver éteint les deux.
5. **Templates WhatsApp** : un template Meta approuvé **par `template_key` et par langue** (fr/en) est un prérequis de mise en production — à lancer tôt (§21). La fenêtre de service de 24 h ne s'applique pas : ce sont des templates, pas des messages libres.
6. Les notifications destinées à l'**entreprise** (nouvelle demande, annulation client, relance) restent **SMS + e-mail + in-app** ; les sujets **compte, KYC et abonnement** restent **e-mail**.

| `template_key` | Déclencheur | Destinataire | Canal | Contenu clé |
| --- | --- | --- | --- | --- |
| `appt_requested_business` | création d'une demande | entreprise | SMS + e-mail + badge in-app | client, service, créneau demandé |
| `appt_requested_client` | création d'une demande | client | **WhatsApp → repli SMS** | « demande envoyée, vous serez prévenu dès la réponse » |
| `appt_confirmed_client` | `→ CONFIRME` | client | **WhatsApp → repli SMS** | **avec l'adresse de l'entreprise** |
| `appt_proposed_client` | `→ MODIFIE` | client | **WhatsApp → repli SMS** | nouveau créneau proposé + demande d'acceptation |
| `appt_declined_client` | `→ REFUSE` | client | **WhatsApp → repli SMS** | **le motif saisi par l'entreprise** |
| `appt_cancelled_business` | annulation par le client | entreprise | SMS + in-app | créneau libéré |
| `appt_cancelled_client` | annulation par l'entreprise/admin | client | **WhatsApp → repli SMS** | motif si fourni |
| `appt_reschedule_requested` | demande de replanification client | entreprise | SMS + in-app | ancien/nouveau créneau souhaité |
| `appt_reminder_24h` | **24 h avant `starts_at`** (statut `CONFIRME`) | client | **WhatsApp → repli SMS** | rappel + renvoi vers « Mes rendez-vous » (connexion requise) |
| `appt_reminder_h2` | **2 h avant `starts_at`** (statut `CONFIRME`) — clé `appt:<id>:reminder_h2` | client | **WhatsApp → repli SMS** | rappel court : heure, service, entreprise |
| `phone_otp` | demande de vérification du numéro (inscription, Google, connexion sans numéro, renvoi) | client | **WhatsApp, SMS en repli** | code à 6 chiffres, valable 10 min |
| `gcal_sync_error` | échec de rafraîchissement du jeton Google | entreprise | e-mail | reconnecter l'agenda ; les réservations continuent |
| `kyc_submitted` | dossier envoyé depuis l'onboarding | entreprise | e-mail | accusé de réception, réponse sous 48 h ouvrées |
| `kyc_approved` | validation KYC | entreprise | e-mail | essai démarré, page publiable |
| `kyc_rejected` | rejet KYC | entreprise | e-mail | **motif** + invitation à redéposer |
| `biz_suspended` | suspension | entreprise | e-mail | motif + durée |
| `biz_banned` | bannissement | entreprise | e-mail | suppression définitive |
| `sub_trial_ending` | J-3 et J-1 de fin d'essai | entreprise | SMS + e-mail | activer un abonnement |
| `sub_payment_failed` | paiement en échec | entreprise | SMS + e-mail | nouvelle tentative / lien de paiement |
| `sub_past_due_reminder` | relance admin ou automatique | entreprise | **SMS + e-mail avec lien de paiement Mobile Money** | délai avant coupure |
| `sub_access_cut` | coupure | entreprise | SMS + e-mail | lecture seule jusqu'au paiement |
| `sub_receipt` | paiement réussi | entreprise | e-mail | reçu PDF |
| `admin_invite` | création d'un admin | admin | e-mail | **mot de passe temporaire** + lien |
| `password_reset` | demande de réinitialisation | utilisateur | e-mail | lien valable **30 min** |

Règles : file d'attente persistée (`notifications`), **idempotence par clé** (clé logique `appt:<id>:reminder_24h`, `appt:<id>:reminder_h2`, suffixée par canal à l'envoi), annulation des rappels programmés si le rendez-vous change de statut, rappels **non envoyés** pour un rendez-vous `ANNULE` / `REFUSE` / `TERMINE` / `NO_SHOW`, reprogrammation si `starts_at` change, respect de `notification_preferences`, jamais deux envois pour le même `idempotency_key`.

**Intervalles de rappel : J-1 et H-2, fixes.** Ce sont les valeurs du CDC. **Aucun réglage n'est exposé** — ni à l'entreprise, ni à l'admin — et aucune colonne d'intervalle n'est ajoutée (§18.5).

---

## 16. Surface API attendue (indicative mais complète)

```
# Public
GET    /api/settings/public                 -- prix, essai, contacts, statut plateforme
GET    /api/search
GET    /api/businesses/:slug
GET    /api/businesses/:slug/availability
POST   /api/contact-messages

# Auth
POST   /api/auth/signup                     -- client ou pro (role dans le corps)
POST   /api/auth/login
GET    /api/auth/providers                  -- { google: boolean }
GET    /api/auth/google/start               -- ?intent=client|pro&from=/chemin → 302 vers Google
GET    /api/auth/google/callback            -- vérifie state, PKCE, id_token ; ouvre la session ; 302 vers /connexion?google=<issue>
POST   /api/auth/complete-profile           -- numéro de téléphone (obligatoire)
POST   /api/auth/phone/send-code            -- WhatsApp d'abord, SMS en repli ; 60 s entre deux envois
POST   /api/auth/phone/verify-code          -- 6 chiffres, 5 essais, 10 min
POST   /api/auth/forgot-password
POST   /api/auth/reset-password
POST   /api/auth/change-password            -- inclut le cas « changement imposé »
POST   /api/auth/logout

# Client
GET    /api/me/appointments?tab=upcoming|confirmed|past|cancelled
POST   /api/appointments                    -- créer une demande
POST   /api/appointments/:id/accept-proposal
POST   /api/appointments/:id/cancel         -- 403 si < 24 h
POST   /api/appointments/:id/reschedule
GET/PUT/DELETE /api/me/favorites/:businessId
GET/PUT /api/me/notification-preferences
DELETE /api/me                              -- suppression de compte (purge à 30 j)

# Pro
GET    /api/pro/overview                    -- KPI + agenda du jour
GET    /api/pro/agenda?view=day|week&date=
GET    /api/pro/requests?tab=pending|history
POST   /api/pro/appointments/:id/confirm
POST   /api/pro/appointments/:id/decline    -- reason obligatoire
POST   /api/pro/appointments/:id/propose    -- proposed_starts_at, revalidé serveur
POST   /api/pro/appointments/:id/no-show    -- + DELETE pour annuler la marque
GET/POST/PUT/DELETE /api/pro/services
GET/PUT /api/pro/hours
GET/POST/DELETE /api/pro/closures
GET/PUT /api/pro/profile                    -- + upload logo / bannière
GET    /api/pro/booking-link                -- url, QR PNG, texte WhatsApp
POST   /api/pro/onboarding                  -- brouillon des étapes 1 et 2
POST   /api/pro/onboarding/submit           -- passe le dossier en ATTENTE
GET    /api/pro/calendar                    -- état de la synchro Google
GET    /api/pro/calendar/connect            -- { authorizationUrl } : démarre l'OAuth Google
GET    /api/pro/calendar/callback           -- retour Google : jetons chiffrés, puis /pro/profil?calendar=choose
GET    /api/pro/calendar/calendars          -- agendas possédés par le compte lié
PUT    /api/pro/calendar                    -- { calendarId } : lie cet agenda et active la synchro
DELETE /api/pro/calendar                    -- déconnexion
GET    /api/pro/verification                -- statut KYC + motif + documents
POST   /api/pro/verification/resubmit
GET    /api/pro/subscription
POST   /api/pro/subscription/activate       -- plan monthly|yearly → init Mobile Money
POST   /api/pro/subscription/cancel         -- confirmation « RESILIER »
POST   /api/pro/subscription/reactivate
GET    /api/pro/payments                    -- + /:id/receipt (404 si ECHEC)

# Admin
GET    /api/admin/overview?period=day|week|month
GET    /api/admin/businesses?status=&q=
GET    /api/admin/businesses/:id            -- fiche + documents + journal
POST   /api/admin/businesses/:id/validate
POST   /api/admin/businesses/:id/reject     -- reason obligatoire
POST   /api/admin/businesses/:id/suspend    -- reason + duration 7|30|inf ; seulement VALIDE ou déjà SUSPENDU (409 sinon)
POST   /api/admin/businesses/:id/reactivate -- lève une suspension : SUSPENDU → VALIDE (409 sinon)
POST   /api/admin/accounts/clients/:id/suspend    -- reason + duration ; jamais sur un compte banni (409)
POST   /api/admin/accounts/clients/:id/reactivate -- lève une suspension : suspended → active (409 sinon)
POST   /api/admin/accounts/:id/ban          -- confirmation « BANNIR » ; met fin à toutes les sessions du client
GET    /api/admin/subscriptions?status=
POST   /api/admin/subscriptions/:id/remind
POST   /api/admin/subscriptions/:id/cut-access
GET    /api/admin/accounts?q=
GET    /api/admin/moderation-log
GET/PUT /api/admin/settings
GET    /api/admin/admins
POST   /api/admin/admins                    -- exige le code superadmin
POST   /api/admin/admins/:id/reinvite       -- exige le code superadmin ; admin jamais activé uniquement
DELETE /api/admin/admins/:id
GET    /api/admin/contact-messages?status=
PATCH  /api/admin/contact-messages/:id      -- read | done

# Webhooks
POST   /api/webhooks/mobile-money           -- KPay : idempotent, signature vérifiée
POST   /api/webhooks/whatsapp               -- statuts de livraison WhatsApp ; arme le repli SMS (§15)
POST   /api/webhooks/google-calendar        -- notifications « watch », re-synchronise les blocs occupés
```

Toutes les routes `/api/pro/*` vérifient : utilisateur `business_owner`, propriétaire de l'entreprise, entreprise non bannie, et **écriture refusée si `subscription.status = 'COUPE'`** (lecture seule, §9.7).

---

## 17. Subtilités et pièges (à relire avant de livrer)

1. **Une réservation est une demande.** Aucun écran client ne parle de RDV confirmé avant la réponse de l'entreprise. Ne jamais auto-confirmer.
2. **Le tampon de 10 min compte des deux côtés** d'un rendez-vous, et **doit aussi tenir avant l'heure de fermeture**. Un service de 45 min ne peut pas démarrer à 18:15 si la fermeture est à 19:00 (45+10 = 18:15→19:10 ✗).
3. **La pause déjeuner ne peut pas être chevauchée**, même partiellement : un service de 90 min ne peut pas démarrer à 11:00 (finirait à 12:30).
4. **La disponibilité dépend du service choisi.** Toute API de créneaux doit prendre `service_id` en paramètre obligatoire.
5. **Qui bloque un créneau ?** Retenu : `EN_ATTENTE`, `CONFIRME` et `MODIFIE` tiennent le créneau (cohérent avec « le créneau est bloqué immédiatement » et avec l'impossibilité d'accepter deux demandes sur le même créneau). **Aucune expiration automatique n'est implémentée** (§18.1) : une demande sans réponse reste `EN_ATTENTE` jusqu'à ce que l'entreprise tranche ou que le client annule. Aucun job `system` ne touche `EN_ATTENTE`.
6. **Annulation client : seuil strict de 24 h.** En dessous, l'action est fermée en ligne et l'UI renvoie vers **le téléphone de l'entreprise**. L'entreprise, elle, n'a pas de seuil.
7. **Congés ≠ annulation.** Poser un congé ne touche pas aux RDV confirmés ; il faut prévenir l'entreprise du conflit.
8. **Snapshots obligatoires** sur `appointments` (nom du service, durée, prix, nom/téléphone client) : modifier ou supprimer un service ne doit **jamais** réécrire l'historique.
9. **Suppression de service = archivage.** Idem pour les comptes.
10. **Rejet KYC : le redépôt repasse automatiquement en attente**, sans action admin.
11. **L'essai démarre à la validation KYC**, pas à l'inscription. Une entreprise qui attend 5 jours son KYC ne perd pas 5 jours d'essai.
12. **Fin d'essai / abonnement coupé : la page reste en ligne mais ne prend plus de réservations.** Les RDV déjà pris restent valides et notifiés.
13. **Résilier ≠ couper.** Résilié = accès complet jusqu'à la fin de la période payée, puis visibilité limitée, données conservées, réactivation possible.
14. **Le badge de réduction annuelle est déclaratif**, jamais recalculé depuis les prix (l'admin peut afficher 17 % alors que l'écart réel est 16,7 %).
15. **Un paiement en échec n'a pas de reçu** : le bouton de téléchargement doit renvoyer un message explicite, pas un 500.
16. **2 échecs ⇒ impayé ; +7 jours ⇒ coupure automatique.** Journaliser la coupure au nom du système.
17. **Toute décision de modération exige un motif** (sauf validation), et ce motif est **transmis au compte concerné**. Il est stocké et réaffiché dans la fiche (`Motif enregistré — …`).
18. **Bannissement : confirmation par saisie du mot, irréversible, remboursements Mobile Money manuels.**
19. **Création d'admin protégée par un code superadmin** + **changement de mot de passe imposé** à la première connexion, avec règles plus strictes (12 caractères) que côté client (8).
20. **Le numéro de téléphone du client est un péage** : pas d'accès à l'espace client sans lui, même via Google, même à la connexion d'un ancien compte.
21. **Mode maintenance = tout le monde dehors sauf `/admin`.** Les rendez-vous confirmés sont préservés, et le message le dit explicitement.
22. **Argent en entier XAF**, affiché avec des espaces (`12 000 FCFA`). Aucune décimale, aucun arrondi flottant.
23. **Tout est bilingue FR/EN** côté libellés système ; le contenu saisi par l'entreprise ne l'est pas. Prévoir `locale` utilisateur et des templates de notification par langue.
24. **`Africa/Douala`, UTC+1, pas d'heure d'été** : les grilles d'horaires sont locales, les instants sont en UTC. Ne jamais stocker « 14:00 » comme instant.
25. **Le filtre « Aujourd'hui / Cette semaine » de la recherche est coûteux** : dénormaliser `next_available_at` (§11.3).
26. **Ouvrir un message de contact le marque lu** automatiquement ; « Traité » reste une action explicite.
27. **Les compteurs de navigation sont dérivés en direct** (dossiers KYC en attente, impayés, messages non lus, demandes en attente) : ce sont des `COUNT` filtrés, pas des colonnes.
28. **Les journaux sont affichés à l'écran** (journal de modération admin, historique des demandes pro) : ils font partie du produit, pas de l'observabilité.
29. **Références lisibles séquentielles** (`KL-`, `KLN-`) attendues par les utilisateurs pour le support : séquence dédiée, jamais un UUID tronqué.
30. **Les états vides, de chargement et d'erreur sont spécifiés** dans les maquettes avec des textes précis (recherche, créneaux, demandes, services, congés, paiements, messages, comptes). Les reprendre : ce sont des exigences, pas de la décoration.
31. **Une entreprise, une ressource, un compte.** L'espace pro V1 ne gère qu'une seule ressource, et **1 compte = 1 entreprise** : pas de sélecteur d'établissement, pas de table `staff`, pas de création d'un second établissement (§18.4). Le schéma reste **prêt** (`owner → n businesses` déjà possible, `resource_id` nullable prévu sur `appointments` en V2) pour éviter une migration douloureuse — mais rien n'est exposé.
32. **Aucun paiement en ligne pour les rendez-vous.** Ne jamais introduire un flux de paiement client, même « optionnel ».
33. **Le KYC ne comporte que deux pièces : RCCM et NIU.** Pas de CNI, pas de troisième document — ni à l'upload, ni dans la visionneuse admin, ni dans l'enum `kyc_doc_kind`.
34. **Un numéro non vérifié ne vaut rien** : l'espace client exige `phone_verified_at`. Code à 6 chiffres, WhatsApp puis SMS en repli, 10 minutes, 5 essais, renvoi verrouillé 60 secondes.
35. **Une panne Google Calendar n'empêche jamais une réservation.** L'état `error` est un avertissement visuel ; disponibilité et prise de RDV continuent.
36. **Les événements « occupé » de l'agenda Google bloquent les créneaux** exactement comme un rendez-vous klnda, tampon compris.
37. **WhatsApp d'abord, SMS en repli — automatiquement.** Toute notification de rendez-vous destinée au client part en WhatsApp ; l'échec (erreur d'API, `undelivered`, pas d'accusé sous 120 s) déclenche le SMS sans intervention et sans erreur visible. WhatsApp n'a **pas** de réglage séparé : `sms_enabled` gouverne les deux. Toute **nouvelle** copie qui nomme le canal dit « WhatsApp ou SMS » ; les libellés existants qui disent « par SMS » restent vrais, le SMS étant le repli garanti.
38. **Pendant l'examen KYC, pas de bannière d'essai** : l'essai n'a pas démarré. Le bandeau à afficher est celui du dossier en cours d'examen, et la fiche reste hors des recherches.
39. **Rappels J-1 et H-2, jamais configurables.** `appt_reminder_24h` et `appt_reminder_h2` (2 h avant `starts_at`, clé `appt:<id>:reminder_h2`). Aucun écran de réglage, aucune colonne d'intervalle, aucune promesse de personnalisation dans le produit.
40. **Aucune action de rendez-vous sans connexion.** Pas de lien signé anonyme dans les notifications, pas de réservation invité : réserver, annuler et replanifier exigent un compte connecté au numéro vérifié.
41. **Suspendre un client ne casse pas ses rendez-vous confirmés** : ils restent valides et rappelés ; seules les nouvelles demandes sont refusées (`ACCOUNT_SUSPENDED`).
42. **Google Calendar : un seul agenda, choisi à la connexion.** Ne jamais aspirer tous les agendas du compte ni l'agenda personnel par défaut.
43. **KPay est le seul intégrateur de paiement** : un webhook, un jeu de codes d'échec, une nouvelle tentative déclenchée par l'utilisateur ou l'admin — jamais de retry silencieux.
44. **Sept fonctionnalités sont explicitement absentes de la V1** (§19) et **aucune trace ne doit en subsister dans le code, l'UI ou la copie** : expiration automatique des demandes, annulation sans compte, réservation invité, avis/notes, signalements clients, export de statistiques, multi-établissements.

---

## 18. Registre des décisions (les douze points anciennement ouverts)

**Règle appliquée : si ce n'est pas dans le CDC V1.1 signé, ce n'est pas implémenté.** Aucun de ces points ne demande d'arbitrage supplémentaire. Les décisions « non implémenté » n'ont ni table, ni route, ni écran, ni copie : voir §19.

| # | Point | Décision V1 | Conséquence dans le code |
| --- | --- | --- | --- |
| 18.1 | Expiration automatique d'une demande `EN_ATTENTE` sans réponse | **Non implémenté.** La demande **reste en attente jusqu'à action de l'entreprise** (confirmer / proposer / refuser) ou annulation par le client. | Aucun job d'expiration, aucun `ANNULE` par `system`. La demande tient son créneau (§17.5) ; un créneau passé n'étant jamais proposé, il n'y a pas d'effet sur la disponibilité future. Elle reste dans la file « en attente » de l'espace pro, sans limite de temps. |
| 18.2 | Annulation / modification via lien SMS, WhatsApp ou e-mail, sans compte | **Non implémenté — connexion obligatoire.** | Pas de jeton signé, pas de route publique d'action sur un rendez-vous. Les notifications pointent vers « Mes rendez-vous », protégé par l'authentification et le numéro vérifié. **Copie FAQ corrigée** : la réponse « Comment annuler ou déplacer un rendez-vous ? » décrit le passage par le compte et la règle des 24 h. |
| 18.3 | Réservation invité (sans compte) | **Confirmé non implémenté.** | `appointments.client_user_id` reste `NOT NULL`. Réserver exige un compte connecté et un numéro vérifié (§6.3.1). Aucun écran de réservation anonyme. |
| 18.4 | Multi-établissements par propriétaire | **1 compte = 1 entreprise en V1.** Schéma prêt pour le futur, **aucune UI multi-entreprise**. | `owner → n businesses` reste possible en base ; API et UI supposent une entreprise par propriétaire (pas de sélecteur d'établissement, pas de création d'un second établissement). Une demande de second point de vente se traite au support, par un second compte. |
| 18.5 | Rappels : intervalles configurables ? | **Non — J-1 et H-2, fixes**, conformes au CDC. | `appt_reminder_24h` et `appt_reminder_h2`. Aucun réglage exposé, aucune colonne d'intervalle. La formule marketing « aux intervalles que vous choisissez » n'est pas reprise dans le produit. |
| 18.6 | WhatsApp | **Canal complet en V1** : OTP, confirmation, modification, refus, rappels J-1 et H-2. **WhatsApp d'abord, repli SMS automatique.** | §15 : routage, clés d'idempotence suffixées par canal, `fallback_of`, webhook de livraison. Prérequis de mise en production : un template Meta approuvé par `template_key` et par langue — tâche de projet, pas une question ouverte. |
| 18.7 | Avis et notation clients | **Non implémenté** (Phase 2 au CDC). | Aucune table `reviews`, aucune note, aucune étoile, aucun tri par note. **Copie corrigée** : « avis » retiré de la page « Pour les entreprises » et de partout ailleurs. |
| 18.8 | Signalements clients (carte back-office) | **Non implémenté.** | Aucune table `reports`, aucun écran de signalement. **La carte « Signalements clients » est retirée de la vue d'ensemble admin** (§13.2). La modération reste : recherche de compte, suspension, bannissement. |
| 18.9 | Export des statistiques | **Non implémenté.** | Statistiques **à l'écran** uniquement (espace pro et back-office) : aucune route d'export, aucun bouton, aucun CSV ni PDF. **« Export » retiré de la liste des fonctionnalités de l'abonnement** (§10.3). |
| 18.10 | Suspension d'un client — conséquences sur ses rendez-vous | **Les rendez-vous déjà confirmés restent valides ; seules les nouvelles demandes sont bloquées** pendant la suspension. | §9.5 : `POST /api/appointments` → `ACCOUNT_SUSPENDED` ; lecture et annulation conservées ; rappels J-1 et H-2 maintenus ; retour à `active` à `suspended_until`. |
| 18.11 | Google Calendar — périmètre de l'import | **Un seul `calendar_id`, choisi par l'entreprise à la connexion** — pas l'agenda personnel complet. | §8.5 : choix de l'agenda dans le flux OAuth, lecture limitée à ce `calendar_id`, changement d'agenda = déconnexion puis reconnexion. |
| 18.12 | Fournisseur Mobile Money | **KPay**, fixé au devis-contrat signé — **point clos**. | §10.5 : une API, un webhook signé (`/api/webhooks/mobile-money`), les codes d'échec KPay, `payments.provider = 'kpay'`. |

**Rien n'est laissé à l'appréciation de l'implémentation.** Une fonctionnalité absente de ce document et du CDC V1.1 signé se traite par un avenant, pas par du code.

### 18.13 Ajout au périmètre : guidage de première utilisation (2026-11-21)

**Hors CDC V1.1, ajouté sur décision de NassiTech le 2026-11-21** (à couvrir par un avenant si le
contrat l'exige). Comportement normatif :

- **Visite guidée** à la première visite de trois écrans : vue d'ensemble de l'espace pro, vue
  d'ensemble du back-office, « Mes rendez-vous » du client. La page s'assombrit sauf l'élément
  expliqué ; une bulle donne le titre, le texte, « Étape n sur N », et les actions **Passer**,
  **Précédent**, **Suivant** / **Terminer**. Échap = Passer ; flèches gauche et droite = étape
  précédente et suivante. Une étape dont l'élément n'est pas affiché (menu latéral sur téléphone) est
  omise. Un bouton **« Visite guidée »** sur chaque écran la relance.
- **« Bien démarrer »** sur la vue d'ensemble de l'espace pro : six étapes — dossier vérifié
  (`kyc_status = VALIDE`), logo **et** bannière, au moins un service, horaires vérifiés, lien de
  réservation partagé, abonnement `ACTIF`. Une étape est terminée d'après les données du compte ;
  « horaires vérifiés » est enregistré quand l'entreprise enregistre ses horaires ou clique
  « Ils me conviennent », « lien partagé » quand elle copie le lien, le partage sur WhatsApp ou
  télécharge le QR. La carte disparaît quand tout est fait ou quand elle est masquée.
- **Persistance côté serveur** : table `user_guides` (`user_id`, `guide_key`, `status` ∈
  `done` | `dismissed`) ; `GET /api/me/guides` et `PUT /api/me/guides/:key`, limités à
  l'utilisateur de la session. Les clés sont une liste fermée, chacune réservée à un rôle (client,
  entreprise, admin) ; toute autre clé répond 404 sans rien écrire.
- Si les statuts ne peuvent pas être lus, aucune visite ne se lance d'elle-même ; un échec de la
  carte « Bien démarrer » n'empêche jamais l'affichage de la page.
- Textes en français et en anglais (clés `guides.*`).

---

## 19. Hors périmètre V1

**Rien de ce qui suit n'est implémenté, et rien ne doit en apparaître dans le code, l'UI ou la copie :**

Multi-praticiens (table `staff`, `resource_id`) · **avis et notation clients** (Phase 2 au CDC) · **signalements clients** (table et écran) · **export de statistiques** · **expiration automatique des demandes `EN_ATTENTE`** · **annulation / modification sans compte** (liens signés anonymes) · réservation invité · **intervalles de rappel configurables** · paiement en ligne des prestations · commission sur les réservations · **multi-établissements côté UI** · tampon configurable · programme de fidélité · application mobile native (les maquettes mobiles sont du web responsive) · tout fournisseur de paiement autre que **KPay**.

### 19.1 Retirés du périmètre V1 le 13 octobre 2026

Trois ressources listées dans la surface API du §16 **ne sont pas implémentées en V1** :
`GET/PUT/DELETE /api/me/favorites/:businessId`, `GET/PUT /api/me/notification-preferences`,
et `DELETE /api/me` (suppression de compte et purge à 30 jours).

**Motif de la décision.** Aucune de ces trois ressources n'a d'écran. Elles n'apparaissent dans
aucune des seize maquettes de référence du §20 et aucune section de ce document ne décrit leur
comportement, leurs états ni leur copie. Le §16 est qualifié d'« indicatif mais complet » : ici
il liste des endpoints sans interface, donc les livrer aurait demandé de concevoir du produit
plutôt que d'implémenter une spécification. La règle d'arbitrage de la révision 3 — « si ce n'est
pas dans le CDC V1.1 signé, ce n'est pas implémenté » — tranche dans le même sens.

**Conséquences à tenir.** Comme pour le reste du §19, rien ne doit en apparaître dans le code,
l'UI ou la copie. En particulier : la table `notification_preferences` du §5.8 reste créée par les
migrations et lue par la file de notifications, qui respecte ses valeurs par défaut, mais aucune
interface ne permet de les modifier en V1. Le libellé `navFav` présent dans les dictionnaires de
la maquette `Dashboard - Tech.dc.html` n'est référencé par aucun balisage de cette maquette et ne
doit pas être porté. La suppression de compte restant non implémentée, la promesse « les données
de compte sont supprimées sous 30 jours » du §14.2 ne peut pas être tenue par un parcours en
libre-service : elle devra être honorée par une procédure d'administration, ou la copie publique
devra être corrigée avant la mise en ligne.


---

## 20. Carte des écrans ↔ maquettes de référence

| Domaine | Fichier de maquette | Ce qu'il encode |
| --- | --- | --- |
| Landing publique | `Landing - Tech.dc.html` | promesse client, recherche d'entrée, catégories, parcours 3 étapes, entreprises populaires |
| Marketing entreprises | `Entreprises - Tech.dc.html` | arguments, **tarifs, essai, réduction**, features par formule (canaux annoncés : WhatsApp, SMS, e-mail ; **ni avis, ni export** — copie corrigée en rév. 3) |
| Pages statiques | `Pages Footer - Tech.dc.html` | Contact (→ `contact_messages`), FAQ (engagements — **annulation : connexion requise**, corrigé en rév. 3), Aide entreprises, CGU, Confidentialité, Cookies |
| Conteneur public | `Public - Tech.dc.html` | navigation entre écrans publics (outil de revue) |
| Auth | `Auth - Tech.dc.html` | connexion, inscription, **étape téléphone obligatoire**, **vérification du code à 6 chiffres (WhatsApp/SMS)**, Google, validations |
| Onboarding entreprise | `Onboarding Entreprise - Tech.dc.html` | 3 étapes (infos → RCCM + NIU → récapitulatif), envoi du dossier, écran « dossier en cours d'examen » |
| Mot de passe | `Mot de passe oublié - Tech.dc.html` | 3 étapes, lien 30 min, règles, lien expiré |
| Mot de passe admin | `Changement mot de passe - Tech.dc.html` | changement imposé à la première connexion, 5 règles |
| Conteneur auth | `Authentification - Tech.dc.html` | navigation entre écrans d'auth |
| Recherche | `Search - Tech.dc.html` | filtres, tri, pagination 5+3, carte/pins, états vide/chargement/erreur |
| Fiche entreprise | `Business - Tech.dc.html` | parcours de réservation 2 étapes, **algorithme `fitsAt`**, récap, modale de demande envoyée |
| Espace client | `Dashboard - Tech.dc.html` | 4 onglets, **7 statuts**, règle des 24 h, replanification, détail RDV |
| Conteneur client | `Client - Tech.dc.html` | navigation + états de démonstration |
| Espace pro | `Pro - Tech.dc.html` | agenda jour/semaine, demandes (confirmer/proposer/refuser), services, horaires, congés, profil, lien+QR, **abonnement complet**, statut de vérification, **synchronisation Google Calendar**, bandeau « dossier en examen » |
| Back-office | `Admin - Tech.dc.html` | vue d'ensemble, KYC + visionneuse, abonnements/impayés, modération/ban, paramètres, équipe admin, messages (**« Actions requises » : deux cartes, KYC et impayés**) |
| Système | `Système - Tech.dc.html` | page de maintenance, page 404 |

Les maquettes sont bilingues et pilotées par des jeux de données de démonstration (`BIZ`, `SUBS`, `TX`, `REQS`, `SVCS`, `HOLS`, `DATA`, `ACCOUNTS`, `MESSAGES0`, `LOG0`) : **utilisez-les comme seed de développement**, les valeurs sont cohérentes entre écrans (mêmes entreprises, mêmes clients, mêmes montants).

---

## 21. Ordre d'implémentation recommandé

1. Schéma + migrations + seed (§5, données de démo des maquettes).
2. Auth complète : péage téléphone, **vérification OTP WhatsApp/SMS**, changement de mot de passe imposé (§6).
3. Entreprises + services + horaires + congés (§8, §9.1-9.2).
4. **Moteur de disponibilité** avec tests unitaires exhaustifs sur `fitsAt` (§12) — bord de fermeture, pause, tampon des deux côtés, jour fermé, congé.
5. Cycle de vie des rendez-vous + contrainte d'exclusion + `appointment_events` (§7).
6. Notifications : file, **idempotence par canal**, **routage WhatsApp → repli SMS**, rappels **J-1 et H-2** (§15). Prérequis externe à lancer dès le début du chantier : **approbation des templates WhatsApp par Meta**.
7. **Onboarding entreprise 3 étapes** + état « en attente d'examen » dans l'espace pro (§9.0).
8. **Synchronisation Google Calendar** : OAuth, export des RDV confirmés, import des blocs occupés, état d'erreur non bloquant (§8.5).
9. KYC + modération + journal (§9).
10. Abonnements + Mobile Money + jobs (impayé, coupure, fin d'essai) (§10).
11. Recherche + `next_available_at` (§11).
12. Back-office : vue d'ensemble, paramètres, messages, équipe (§13).
13. Maintenance, 404, pages légales (§13.4, §14).

**Tests non négociables** : les 44 subtilités de §17 doivent chacune correspondre à au moins un test automatisé. S'y ajoutent, en non-régression, les absences de §19 : aucune route, aucun bouton, aucune copie ne doit les rétablir.
