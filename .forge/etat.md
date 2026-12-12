# klnda : état

Phase actuelle : 6 — Mise en ligne et exploitation (V1 terminée et en ligne sur klnda.cm)
Prochaine étape : paiements SasPay (PR en cours) puis livraison au client.
En attente de :
- SasPay — mise en ligne de la route `/api/webhooks/saspay`, déclaration du webhook dans le
  tableau de bord SasPay, puis paiement test de bout en bout ;
- Meta — validation des deux nouveaux modèles WhatsApp (via Zindua) ;
- utilisateur — liste des jetons Cloudflare avec leur date d'expiration (voir « Comptes »).

> Ce fichier n'est jamais livré au client (`.forge/` est en `export-ignore`). Aucun secret ici :
> les secrets sont dans des fichiers ignorés par Git (`server/.env*`, `.env.*`) puis dans Secret
> Manager en production.

## Cadrage
- Client : **klnda** (nom à utiliser comme propriétaire du code et dans la licence).
- Produit : place de marché de prise de rendez-vous pour la beauté, le bien-être et les soins au
  Cameroun. Les clients réservent gratuitement ; les entreprises paient un abonnement (Mobile Money).
- Livraison du code : **uniquement après le paiement de la dernière tranche**. Pas de date imposée.

## Spécification
- `docs/klnda-spec.md` : normative. Hors périmètre V1 (§19) : favoris, préférences de
  notification, suppression de compte (§19.1, décidé le 2026-10-13).
- V2 (décision du client) : vérification Google de l'application (Calendar sans limite de 100
  utilisateurs), compte à la fois client et entreprise.

## Architecture (validée le 2026-11-18, en place depuis le 2026-12-03)
- **Gratuit d'abord**, dans les comptes du client : Cloudflare (DNS, Pages, R2, Workers), Google
  Cloud Run (europe-west3), Neon Free, Sentry Developer, Better Stack Free. Seul coût fixe : le
  domaine. Passer Neon en payant si le quota gêne (décision de l'utilisateur, 2026-12-06).
- Site `klnda.cm` (Pages) ; API `api.klnda.cm` = Worker `klnda-api-proxy` → Cloud Run
  `klnda-api` ; images `media.klnda.cm` (R2 public) ; KYC dans R2 privé (liens signés courts).
- Tâches planifiées : Worker `klnda-scheduler`, cron `5,20,35,50 * * * *`, qui appelle l'adresse
  run.app ; les tâches s'exécutent avant la réponse (`TASKS_RUN_BEFORE_REPLY=true`).
- Déploiement automatique : `.github/workflows/deploy.yml` après une CI verte sur `main` (image,
  migrations, Cloud Run, site Pages, contrôle final), sans clé Google (Workload Identity Federation).

## Comptes
| Service | Propriétaire | État | Remarque |
|---|---|---|---|
| Domaine `klnda.cm` | à passer au nom de klnda | actif jusqu'au 2027-11-18, chez CleanDev (registrar ANTIC) | contact actuel « Loïc Naoussi » ; activer le renouvellement automatique ; ne jamais prendre l'option « Gestion DNS Avancée » |
| Cloudflare | client | actif | Full (Strict), HTTPS forcé, TLS 1.2 min, HSTS ; `www` redirigé (Worker `klnda-www-redirect`) ; SPF `-all` et DMARC `reject` (aucun e-mail n'est envoyé depuis @klnda.cm : à revoir si un jour c'est le cas). **Jeton de mise en ligne utilisé par l'assistant : expire le 2026-12-09** (voulu) ; le jeton du déploiement du site (secret GitHub `CLOUDFLARE_API_TOKEN`, créé le 2026-12-04) : vérifier qu'il n'expire pas |
| Cloudflare R2 | client | 3 buckets | `klnda-media` public, `klnda-kyc` privé, `klnda-backups` (juridiction UE, sauvegardes chiffrées, 30 jours) |
| Neon | client | **production : projet `klnda-2026`** (Frankfurt, Free) depuis le 2026-12-06 | l'API utilise le rôle `klnda_app` (droits minimaux) ; ancien projet `round-poetry-64581199` : sert encore au développement local et à la CI (secret GitHub `DATABASE_URL` → branche `ci`), à supprimer à la livraison |
| Google Cloud | client (`kalendamail237@gmail.com`) | actif, payant, 300 $ de crédit jusqu'au 2027-02-20 | projet `klnda-prod` ; accès **Admin** de `nassitechsolutions@gmail.com` à retirer à la livraison ; écran OAuth en « test » (100 utilisateurs Calendar, V2) |
| Sentry | client (organisation `klnda`, stockage UE) | actif | projets `klnda-api` et `klnda-web` ; aucune donnée personnelle envoyée |
| Better Stack | client | actif | site, API, deux signaux (tâches, sauvegarde) ; alertes par e-mail |
| Render | NassiTech | supprimé le 2026-12-03 | clé révoquée, application GitHub désinstallée |
| GitHub | NassiTech (`nassitechsolutions-startup/klnda`) | — | livré sans historique dans un dépôt neuf du client |
| Zindua | client | actif | WhatsApp et e-mail (expéditeur Gmail, limite d'envoi quotidienne de Gmail) |
| MboaSMS | client | **non utilisé** | pas de SMS (décision du client, faute de RCCM pour le nom d'expéditeur) |
| SasPay | client | en **mode test** (`sk_test_`) | frais retenus sur le prix (DEDUCTED) ; passer en `sk_live_` avant d'encaisser |

## Décisions
- 2026-12-12 — **SasPay** remplace KPay (KPay retiré du code) ; frais retenus sur le prix (DEDUCTED) — utilisateur.
- 2026-11-04 — Node 26 (LTS active) partout, CI comprise — utilisateur.
- 2026-11-18 — Hébergement gratuit d'abord, pile ci-dessus — utilisateur.
- 2026-11-18 — Domaine `klnda.cm` acheté chez CleanDev (7 000 FCFA/an) — utilisateur.
- 2026-11-18 — Documents KYC conservés **1 an** après qu'ils ne servent plus ; orphelins nettoyés
  après 24 h — utilisateur.
- 2026-11-18 — Code livré **sans historique** (un seul commit, auteur neutre, licence « © klnda ») ;
  `CLAUDE.md`, `.claude/`, `.forge/`, `.gitattributes` exclus — utilisateur.
- 2026-11-18 — Option A : tout dans les comptes du client avant le paiement final — utilisateur.
- 2026-11-18 — Relecture des PR de sécurité confiée à l'assistant ; l'utilisateur en porte la
  responsabilité — utilisateur.
- 2026-11-21 — **Ajout hors périmètre** : visites guidées et liste « Bien démarrer » (§18.13). À
  couvrir par un avenant si le contrat l'exige — utilisateur.
- 2026-11-22 — Suppression de compte sur demande via Contact, sous 30 jours (manuel) — utilisateur.
- 2026-11-22 — Connexion Google et synchronisation Calendar en V1 ; pas de rattachement
  automatique d'un compte Google à un compte existant de même e-mail — utilisateur / assistant.
- 2026-12-03 — Passage de Render à **Google Cloud Run** (compte du client), Worker Cloudflare
  devant Cloud Run, mise en veille 0 à 3 instances — utilisateur.
- 2026-12-04 — Surveillance (Sentry, Better Stack), sauvegarde quotidienne chiffrée vers R2 avec
  test de restauration, SPF/DMARC, `www`, HSTS, déploiement automatique — utilisateur.
- 2026-12-05 — **Pas de SMS** : WhatsApp et e-mail uniquement ; un numéro sans WhatsApp ne peut
  pas s'inscrire — client.
- 2026-12-05 — **KPay en mode test** pour que les clients testent sans argent réel ; les
  abonnements accordés en test se terminent dès le passage en mode réel — utilisateur.
- 2026-12-05 — Mot de passe de la base de développement, affiché par erreur par l'assistant, **non
  changé** (choix de l'utilisateur) : à changer à la livraison. Celui de la production est neuf
  (nouveau projet Neon).
- 2026-12-06 — Quota Neon presque épuisé (tâches chaque minute, calcul 1 ↔ 2 CU) : production
  déplacée vers le projet `klnda-2026`, tâches toutes les 15 min, test Neon de nuit supprimé.
  Pas d'alerte de consommation : passage en payant si besoin — utilisateur.
- 2026-12-06 — **Un compte = un rôle** : un compte client ne devient pas entreprise ; message clair
  pour utiliser une autre adresse. Double rôle éventuel en V2 — client.
- 2026-12-07 — Tâches décalées à 5 minutes après chaque quart d'heure : à l'heure pile, la base
  gratuite restait injoignable plus de 35 s (cause chez Neon non établie) — utilisateur.

## Construction
- V1 terminée côté fonctionnalités (PR jusqu'à #74), durcissement et audits (#75 à #100).
- Mise en ligne et exploitation (#113 à #131) : réinvitation des admins, icône, envoi des codes,
  performances, Google Cloud, surveillance, sauvegardes, KPay test, pas de SMS, cadence 15 min.
- Retours de l'utilisateur testant sur mobile (2026-12-06/07) :
  - [x] #132 expérience mobile sur tous les écrans (menu des espaces pro/admin absent sur
        téléphone, zoom iOS, écrans blancs, une requête perdue déconnectait) ; un compte = un rôle
  - [x] #133 et #135 tâches planifiées : nouvel essai si la base est injoignable, puis décalage
  - [x] #134 photos : recadrage (logo, bannière), compression des photos de documents, erreurs
        visibles ; l'inscription des entreprises n'arrivait jamais au serveur
  - [x] #136 le code Google n'apparaît plus dans les journaux du serveur
  - [x] #137 connexion : chaque compte vers son espace, entreprise sans dossier vers l'inscription,
        entreprise bannie, admin à mot de passe provisoire, déconnexion confirmée

## Mise en ligne
- [x] Domaine, Cloudflare, R2, Neon, Google Cloud, Cloud Run, Worker API, site Pages
- [x] Déploiement automatique depuis GitHub (Workload Identity Federation)
- [x] Google OAuth (connexion + Calendar) — écran de consentement en test (V2 pour la validation)
- [x] Surveillance (Sentry, Better Stack, signaux des tâches et de la sauvegarde)
- [x] Sauvegarde quotidienne chiffrée (clé `age` du client) vers R2, restauration testée
- [x] SPF/DMARC, redirection `www`, HSTS
- [x] Modèles WhatsApp Zindua (24) ; deux en attente de validation Meta
- [ ] Webhook SasPay puis paiement test de bout en bout
- [ ] Photos de la page d'accueil (Pexels) : garder ou remplacer par celles du client — décision de
      contenu

## Livraison
- Dernière tranche payée : non.
- À faire le jour J (procédure `/nouveau-projet`, phase 7) :
  - (décision du 2026-12-09 : NassiTech garde ses accès et les secrets pour la maintenance ;
    un contrat de maintenance écrit doit le couvrir) ;
  - client : ajouter NassiTech comme collaborateur de son dépôt (maintenance dans son dépôt) ;
  - reporter la Workload Identity Federation sur le dépôt du client, recréer
    `CLOUDFLARE_API_TOKEN` et `DATABASE_URL`, mise en ligne de test ;
  - passer SasPay en réel (clé `sk_live_`, `PAYMENTS_MODE=live`) quand le client le décide ;
  - remettre la clé de déchiffrement des sauvegardes au client ;
  - supprimer l'ancien projet Neon `round-poetry-64581199` ;
  - transférer le titulaire du domaine ;
  - livrer le code sans historique (`git -c core.autocrlf=false archive`), dossier d'exploitation,
    procès-verbal signé.
