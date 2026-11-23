# klnda : état

Phase actuelle : 6 — Mise en ligne et exploitation (la construction de la V1 est terminée)
Prochaine étape : créer le projet Google Cloud `klnda-prod`, puis déployer l'API (Cloud Run) et le
site (Cloudflare Pages).
En attente de : client — payer le prépaiement Google Cloud de 30 $ (compte de facturation
`019356-64CC87-A036BB`), puis relier le projet `klnda-prod` (n° 569823467157), alerte de budget à
1 $, et accès Propriétaire pour l'adresse Google de NassiTech.

> Ce fichier n'est jamais livré au client (`.forge/` est en `export-ignore`). Aucun secret ici :
> les secrets sont dans `server/.env` et `server/.env.ci` (ignorés par Git) puis dans Secret
> Manager en production.

## Cadrage
- Client : **klnda** (nom à utiliser comme propriétaire du code et dans la licence).
- Produit : place de marché de prise de rendez-vous pour la beauté, le bien-être et les soins au
  Cameroun. Les clients réservent gratuitement ; les entreprises paient un abonnement (Mobile Money).
- Livraison du code : **uniquement après le paiement de la dernière tranche**. Pas de date imposée.

## Spécification
- `docs/klnda-spec.md` : normative. Hors périmètre V1 (§19) : favoris, préférences de
  notification, suppression de compte (§19.1, décidé le 2026-10-13).
- À régler avant la mise en ligne : la FAQ (`src/features/staticPages/data.ts`) promet une
  suppression des données sous 30 jours, alors que la suppression de compte n'est pas en V1.
  Corriger le texte ou prévoir une procédure admin (décision de l'utilisateur).

## Architecture (validée le 2026-11-18)
- **Gratuit d'abord** : Cloudflare (DNS, Pages, R2), Google Cloud Run + Cloud Scheduler
  (europe-west3), Neon Free, Sentry Developer, Better Stack Free. Seul coût fixe : le domaine.
- Passer Neon en payant quand le client a ses premiers abonnés payants.
- **Option A** : tout hébergé dans les comptes du client avant le paiement final, image de l'API
  comprise (le client peut lire le code compilé ; choix assumé).
- Adresses : site `klnda.cm`, API `api.klnda.cm`, images `media.klnda.cm`.

## Comptes
| Service | Propriétaire | État | Remarque |
|---|---|---|---|
| Domaine `klnda.cm` | à passer au nom de klnda | actif jusqu'au 2027-11-18, chez CleanDev (registrar ANTIC) | contact actuel « Loïc Naoussi » ; activer le renouvellement automatique ; ne jamais prendre l'option « Gestion DNS Avancée » |
| Cloudflare | client | `klnda.cm` actif (NS bryce / molly) | Full (Strict), Always Use HTTPS, TLS 1.2 min, TLS 1.3, HTTPS Rewrites, CT Monitoring ; HSTS à activer après la mise en ligne |
| Cloudflare R2 | client | 2 buckets, Western Europe | `klnda-media` public via `media.klnda.cm` (r2.dev désactivé) ; `klnda-kyc` privé (aucun accès public, vérifié) ; jeton limité aux 2 buckets, l'ancien (exposé) révoqué |
| Neon | client (transféré depuis NassiTech) | projet `klnda`, Frankfurt, Free | mot de passe réinitialisé après transfert ; calcul 0,25 ↔ 1 CU conseillé ; branche `ci` pour la CI ; branche `production` contient des données de test |
| Google Cloud | client | **en attente de la carte** | projet `klnda-prod`, compte de facturation du client (type Entreprise), alerte de budget à 1 $ |
| GitHub | NassiTech (`nassitechsolutions-startup/klnda`) | — | secret `DATABASE_URL` → branche Neon `ci` (mis à jour le 2026-11-18) |
| Zindua, MboaSMS | client | — | clés dans `server/.env` |
| KPay | **NassiTech** | — | tant que c'est le compte NassiTech, les abonnements sont encaissés par NassiTech ; basculer vers le compte du client quand il fournira ses accès |

## Décisions
- 2026-11-04 — Node 26 (LTS active) partout, CI comprise — utilisateur.
- 2026-11-18 — Hébergement gratuit d'abord, pile ci-dessus — utilisateur.
- 2026-11-18 — Domaine `klnda.cm` acheté chez CleanDev (7 000 FCFA/an) — utilisateur.
- 2026-11-18 — Documents KYC conservés **1 an** après qu'ils ne servent plus (refus non renvoyé,
  remplacement, fermeture) ; nettoyage des orphelins après 24 h — utilisateur (réponse « 1 ans »,
  comprise comme valable dans tous les cas).
- 2026-11-18 — Code livré **sans historique** : dépôt neuf chez le client, un seul commit, auteur
  neutre ; `CLAUDE.md`, `.claude/`, `.forge/`, `.gitattributes` exclus ; licence « © klnda » —
  utilisateur.
- 2026-11-18 — `CLAUDE.md` remplacé par `CONTRIBUTING.md` (neutre) pour le client — utilisateur.
- 2026-11-18 — Option A : tout dans les comptes du client avant le paiement final — utilisateur.
- 2026-11-18 — Relecture des PR de sécurité confiée à l'assistant (outil de revue de code) ;
  l'utilisateur en porte la responsabilité — utilisateur.
- 2026-11-21 — **Ajout hors périmètre signé** : visites guidées (pro, admin, client) et liste
  « Bien démarrer » de l'espace pro, construites tout de suite (spec §18.13) — utilisateur. À
  couvrir par un avenant si le contrat l'exige.
- 2026-11-21 — Google Cloud : le client doit faire un **prépaiement unique de 30 $** pour activer son
  compte de facturation (règle Google selon le pays). Crédit, non perdu. Imprévu dans l'estimation
  initiale — utilisateur informé.
- 2026-11-22 — FAQ et politique de confidentialité : la suppression d'un compte se demande via la
  page Contact, traitée sous 30 jours (opération manuelle, à mettre dans le runbook) ; la
  conservation d'un an des RCCM/NIU y est indiquée. Texte juridique à faire relire par le client — utilisateur.
- 2026-11-22 — Connexion Google et synchronisation Google Calendar construites maintenant —
  utilisateur. Choix de sécurité de l'assistant, signalés : pas de rattachement automatique d'un
  compte Google à un compte existant de même e-mail ; autorisations Calendar minimales
  (`calendarlist.readonly` + `events.owned`).

## Construction
- V1 terminée côté fonctionnalités (PR jusqu'à #74).
- Durcissement avant mise en ligne :
  - [x] #75 Node 26 LTS
  - [x] #76 adresse client par proxies de confiance + verrou d'origine, arrêt propre, image Docker
  - [x] #78 stockage R2 (images publiques, KYC privés par liens signés), contrôle du contenu des fichiers,
        inscription en une seule instruction
  - [x] #79 conservation des KYC (1 an) et nettoyage des orphelins
  - [x] #80 dépendances : zod 4, fast-uri ; production sans vulnérabilité connue
  - [x] #81 test Neon lançable à la main (989 tests OK sur la branche `ci` le 2026-11-18)
  - [x] #82 `CONTRIBUTING.md`, README à jour, `CLAUDE.md` en export-ignore
- Audit complet avant livraison (2026-11-21/22) : parcours réels dans Edge (client, pro + KYC,
  admin, mot de passe oublié, modération) tous OK. Corrigé :
  - [x] #85 créneaux passés · #86 pool Postgres résilient · #87 courses OTP / lien de réinitialisation
  - [x] #88 calendrier, fuseau, accès payé · #89 identifiants mal formés (404 au lieu de 500)
  - [x] #90 un client banni gardait ses sessions · #91 suspensions (fin à date, levée, bannissement
        jamais annulé, recherche admin) · #92 FAQ/confidentialité · #94 TLS base non contournable
  - [x] #93 connexion Google (+ temps de réponse égal pour les comptes sans mot de passe)
  - [x] #95 synchronisation Google Calendar (deux sens, jetons chiffrés, file d'envoi)
- Second audit (2026-11-23), sur la version de production servie avec ses en-têtes réels ; toutes
  les pages et 19/19 étapes des parcours OK, 0 violation de CSP. Corrigé :
  - [x] #97 une seule entreprise par compte, imposée en base : le propriétaire d'une entreprise
        bannie pouvait en recréer une ; deux envois simultanés en créaient deux
  - [x] #98 `COOKIE_SECRET` réservé à l'API ; webhook Google Calendar soumis à la limite de débit
  - [x] #99 en-têtes de sécurité du site (`public/_headers` : CSP, anti-clickjacking…), polices
        servies par le site (plus Google Fonts), `lang="fr"`, vitest corrigé
  - [x] #100 chargement par page : premier chargement 372 Ko → 114 Ko compressés
  - Données de démo : les 7 entreprises de `contact@saloneclat.cm` ont chacune leur compte
    `pro.<slug>@klnda.cm` (même mot de passe de démo)

## Mise en ligne
- [x] Domaine délégué à Cloudflare — vérifié le 2026-11-18 (`check-domain.sh`)
- [x] R2 : 2 buckets, domaine `media.klnda.cm`, TLS 1.2 min, HTTP → HTTPS — vérifié le 2026-11-18
      (`check-r2.mts` : 10/10)
- [x] Neon chez le client, mot de passe changé, branche `ci` — vérifié le 2026-11-18 (`check-db.cjs`)
- [ ] Google Cloud : projet, facturation, alerte budget, Artifact Registry, Cloud Run, Cloud Run Jobs
      + Scheduler (jobs, worker, reconcile, **calendar toutes les 15 min** : 4ᵉ tâche, prix au-delà
      des tâches gratuites à vérifier), Secret Manager, Workload Identity Federation
- [ ] Google OAuth dans `klnda-prod` : écran de consentement publié, client « Application Web »,
      URI de retour `…/api/auth/google/callback` et `…/api/pro/calendar/callback`, API Google
      Calendar activée ; `GOOGLE_*` et `TOKEN_ENCRYPTION_KEYS` dans Secret Manager
- [ ] **Vérification Google** de l'application pour les autorisations Calendar (sinon écran « appli
      non validée » et 100 utilisateurs max) : décision et démarches avec le client
- [ ] Variables de production : `TRUSTED_PROXY_HOPS=2`, `ORIGIN_AUTH_SECRET` + règle Cloudflare
      qui ajoute l'en-tête `x-klnda-origin-auth`, `CORS_ORIGIN`, `APP_URL`, `COOKIE_SECRET`, `R2_*`,
      fournisseurs, jeton R2 dédié à la production
- [ ] Branche Neon de production propre (sans données de test)
- [ ] Site sur Cloudflare Pages (`klnda.cm`, `www`), en-têtes de sécurité dont la CSP (API, `media.`,
      hôte des liens signés R2)
- [ ] Webhook KPay en HTTPS sur l'API ; DNS des e-mails (SPF/DKIM) pour l'expéditeur Zindua
- [ ] Surveillance (Sentry, Better Stack + signaux des 3 tâches), sauvegarde quotidienne de la base
      vers R2 avec test de restauration
- [ ] HSTS une fois tout vérifié
- [ ] Photos de la page d'accueil chargées depuis Pexels : garder ou remplacer par celles du client
      (si remplacées, retirer `images.pexels.com` de la CSP) — décision de contenu

## Livraison
- Dernière tranche payée : non.
- Préparé : export sans historique vérifié (397 fichiers, aucune mention de NassiTech, des
  développeurs ou de l'IA).
- À faire le jour J : voir la procédure de livraison (`/nouveau-projet`, phase 7), dont la
  rotation de tous les secrets et le transfert du titulaire du domaine.
