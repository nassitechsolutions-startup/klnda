# Templates Zindua à créer

> **À quoi sert ce document.** La matrice §15 du `klnda-spec.md` définit 24 notifications. Celles
> qui partent en **WhatsApp** ou en **e-mail** sont rendues par un template hébergé dans le
> dashboard Zindua : le serveur n'envoie qu'un slug et des variables, jamais de texte. Ce document
> donne, pour chaque slug, les variables que le code transmet réellement et une proposition de
> contenu `fr` et `en` à coller dans le dashboard.
>
> Les **SMS** ne sont pas concernés : MboaSMS n'a pas de templates, et leur texte est composé côté
> serveur dans `server/src/lib/notifications/smsCopy.ts`.

> **Mise à jour du 2026-12-04 : pas de SMS pour l'instant.** Le client a choisi WhatsApp et e-mail
> uniquement, faute de nom d'expéditeur SMS (il faut un RCCM). Conséquence pour ce document : les
> notifications **destinées aux entreprises** qui partaient par SMS partent maintenant **par WhatsApp
> et par e-mail**. Il faut donc, pour chacune, un template **WhatsApp** en plus de l'e-mail :
> `appt-requested-business`, `appt-cancelled-business`, `appt-reschedule-requested`,
> `sub-trial-ending`, `sub-payment-failed`, `sub-past-due-reminder`, `sub-access-cut`.
> Les textes ci-dessous servent aux deux canaux. Si Zindua exige un template distinct par canal pour
> un même nom, dites-le : le serveur devra alors utiliser un nom différent par canal.

## Pourquoi c'est bloquant

Un slug absent du dashboard fait répondre Zindua `TEMPLATE_NOT_FOUND`, que le client traite comme
une **erreur permanente** : pas de nouvelle tentative. La notification n'arrive jamais, et rien ne
le signale côté client. Concrètement, sans ces templates : un client réserve, l'entreprise
confirme, et personne n'est averti.

## Nommer les templates : tirets, pas underscores

Le dashboard Zindua enregistre les noms de template avec des **tirets** : taper
`appt_requested_client` dans « Template name (reference) » sauvegarde `appt-requested-client`.
C'est la convention du fournisseur, et c'est pourquoi vos deux templates existants s'appellent
`otp-verification` et `password-reset`.

Le serveur, lui, nomme ses notifications avec des **underscores**, parce que c'est le vocabulaire
du §15 et la valeur stockée en base. `server/src/lib/providers/zindua.ts` fait donc la traduction
au moment de l'envoi (`toTemplateSlug`), ce qui garde le vocabulaire du spec intact dans la base,
la matrice et les clés d'idempotence, et confine la convention du fournisseur à son propre client.

**Concrètement : créez les templates avec des tirets**, c'est-à-dire exactement le nom que le
dashboard vous propose quand vous tapez le slug. Les titres ci-dessous sont donnés dans les deux
formes — `template_key` côté serveur, `template-slug` côté Zindua.

## Règles communes

- **Chaque template a une version `fr` et une version `en`**, avec le **français en langue
  primaire** : une locale inattendue retombe alors sur le français plutôt que sur l'anglais.
- Les variables s'insèrent avec la syntaxe de templates Zindua. **N'utilisez que les variables
  listées** pour un slug donné : une variable non transmise s'affiche vide.
- `appName` est injecté automatiquement par le client (`server/src/lib/providers/zindua.ts`), vous
  pouvez y faire référence sans que le serveur l'envoie.
- Les créneaux (`slot`, `proposedSlot`, `currentSlot`) arrivent **déjà formatés** dans le fuseau de
  l'entreprise, par exemple `lundi 1 mars à 10:00`. Ne les reformatez pas.
- Les montants (`amountXaf`) arrivent en nombre entier de francs, sans unité. Ajoutez « FCFA »
  dans le template.
- Les variables listées pour un slug sont celles **disponibles** : les propositions ci-dessous n'en
  utilisent pas toujours toutes, et c'est volontaire. Les deux rappels omettent la référence
  `publicRef` parce que §15 les veut courts, et `sub_payment_failed` n'affiche pas `failureCode`
  parce que c'est un code technique (`INSUFFICIENT_FUNDS`, `PAYER_LIMIT_REACHED`) qui ne dit rien
  d'actionnable à un commerçant. Vous pouvez les ajouter si vous le souhaitez.

## Déjà créés

`otp-verification` et `password-reset` existent déjà dans le dashboard. Rien à faire.

## Jamais appelés, ne pas créer

- `phone_otp` — l'OTP ne passe pas par la file : il part directement par `otpProvider`, qui utilise
  le template `otp-verification` déjà en place.
- `gcal_sync_error` — dépend de la synchronisation Google Calendar, hors périmètre actuel.
- (Les anciens « SMS uniquement » `appt_cancelled_business` et `appt_reschedule_requested` ont
  désormais leurs templates : voir 8 bis et 8 ter.)

---

# Les 21 templates à créer

## Rendez-vous — WhatsApp (repli SMS automatique)

### 1. `appt_requested_client` → slug Zindua : `appt-requested-client`
Accusé de réception d'une demande, envoyé au client.

**Variables** : `clientName`, `businessName`, `serviceName`, `slot`, `publicRef`

**fr**
> Bonjour {{clientName}}, votre demande de rendez-vous chez **{{businessName}}** pour
> {{serviceName}} le {{slot}} a bien été envoyée.
> L'entreprise répond en général sous 2 heures ouvrées. Référence : {{publicRef}}.

**en**
> Hello {{clientName}}, your appointment request at **{{businessName}}** for {{serviceName}} on
> {{slot}} has been sent.
> The business usually replies within 2 working hours. Reference: {{publicRef}}.

### 2. `appt_confirmed_client` → slug Zindua : `appt-confirmed-client`
Confirmation. §15 impose que **l'adresse** y figure : le client va s'y rendre.

**Variables** : `clientName`, `businessName`, `businessAddress`, `businessPhone`, `serviceName`,
`slot`, `publicRef`

**fr**
> Bonjour {{clientName}}, votre rendez-vous est confirmé.
> **{{businessName}}** — {{serviceName}}
> {{slot}}
> Adresse : {{businessAddress}}
> Téléphone : {{businessPhone}}
> Référence : {{publicRef}}

**en**
> Hello {{clientName}}, your appointment is confirmed.
> **{{businessName}}** — {{serviceName}}
> {{slot}}
> Address: {{businessAddress}}
> Phone: {{businessPhone}}
> Reference: {{publicRef}}

### 3. `appt_proposed_client` → slug Zindua : `appt-proposed-client`
L'entreprise propose un autre créneau ; le client doit accepter ou refuser.

**Variables** : `clientName`, `businessName`, `serviceName`, `proposedSlot`, `publicRef`

**fr**
> Bonjour {{clientName}}, **{{businessName}}** ne peut pas vous recevoir au créneau demandé et
> vous propose : **{{proposedSlot}}** pour {{serviceName}}.
> Acceptez ou refusez depuis « Mes rendez-vous ». Référence : {{publicRef}}.

**en**
> Hello {{clientName}}, **{{businessName}}** cannot take the slot you asked for and suggests:
> **{{proposedSlot}}** for {{serviceName}}.
> Accept or decline from "My appointments". Reference: {{publicRef}}.

### 4. `appt_declined_client` → slug Zindua : `appt-declined-client`
Refus. §7.4 rend le motif obligatoire — il doit apparaître.

**Variables** : `clientName`, `businessName`, `serviceName`, `slot`, `declineReason`, `publicRef`

**fr**
> Bonjour {{clientName}}, **{{businessName}}** n'a pas pu retenir votre demande pour
> {{serviceName}} le {{slot}}.
> Motif : {{declineReason}}
> Vous pouvez choisir un autre créneau sur klnda. Référence : {{publicRef}}.

**en**
> Hello {{clientName}}, **{{businessName}}** could not accept your request for {{serviceName}} on
> {{slot}}.
> Reason: {{declineReason}}
> You can pick another slot on klnda. Reference: {{publicRef}}.

### 5. `appt_cancelled_client` → slug Zindua : `appt-cancelled-client`
Annulation par l'entreprise ou un administrateur (par exemple un bannissement, §9.6).

**Variables** : `clientName`, `businessName`, `serviceName`, `slot`, `reason`, `publicRef`

**fr**
> Bonjour {{clientName}}, votre rendez-vous chez **{{businessName}}** ({{serviceName}}) prévu le
> {{slot}} a été annulé.
> {{reason}}
> Vous pouvez réserver ailleurs sur klnda. Référence : {{publicRef}}.

**en**
> Hello {{clientName}}, your appointment at **{{businessName}}** ({{serviceName}}) on {{slot}} has
> been cancelled.
> {{reason}}
> You can book elsewhere on klnda. Reference: {{publicRef}}.

### 6. `appt_reminder_24h` → slug Zindua : `appt-reminder-24h`
Rappel la veille.

**Variables** : `clientName`, `businessName`, `businessAddress`, `serviceName`, `slot`, `publicRef`

**fr**
> Bonjour {{clientName}}, rappel de votre rendez-vous demain.
> **{{businessName}}** — {{serviceName}}
> {{slot}}
> Adresse : {{businessAddress}}
> Pour annuler ou déplacer, rendez-vous dans « Mes rendez-vous ».

**en**
> Hello {{clientName}}, a reminder about your appointment tomorrow.
> **{{businessName}}** — {{serviceName}}
> {{slot}}
> Address: {{businessAddress}}
> To cancel or move it, go to "My appointments".

### 7. `appt_reminder_h2` → slug Zindua : `appt-reminder-h2`
Rappel deux heures avant. §15 le veut **court** : heure, service, entreprise.

**Variables** : `clientName`, `businessName`, `businessAddress`, `serviceName`, `slot`, `publicRef`

**fr**
> Dans 2 heures : {{serviceName}} chez **{{businessName}}**, {{slot}}.
> {{businessAddress}}

**en**
> In 2 hours: {{serviceName}} at **{{businessName}}**, {{slot}}.
> {{businessAddress}}

## Rendez-vous — e-mail à l'entreprise

### 8. `appt_requested_business` → slug Zindua : `appt-requested-business`
Nouvelle demande. L'entreprise a une décision à prendre : tout ce qu'il lui faut doit y être.

**Variables** : `clientName`, `clientPhone`, `serviceName`, `slot`, `publicRef`

**fr**
> Nouvelle demande de rendez-vous.
> Client : {{clientName}} — {{clientPhone}}
> Prestation : {{serviceName}}
> Créneau demandé : {{slot}}
> Référence : {{publicRef}}
> Confirmez, proposez un autre créneau ou refusez depuis votre espace pro.

**en**
> New appointment request.
> Client: {{clientName}} — {{clientPhone}}
> Service: {{serviceName}}
> Requested slot: {{slot}}
> Reference: {{publicRef}}
> Confirm, suggest another slot or decline from your pro workspace.

### 8 bis. `appt_cancelled_business` → slug Zindua : `appt-cancelled-business`
WhatsApp + e-mail. Le client a annulé : l'entreprise doit savoir que le créneau est libre.

**Variables** : `clientName`, `serviceName`, `slot`, `publicRef`

**fr**
> {{clientName}} a annulé son rendez-vous du {{slot}} ({{serviceName}}).
> Référence : {{publicRef}}
> Le créneau est de nouveau disponible à la réservation.

**en**
> {{clientName}} cancelled the appointment on {{slot}} ({{serviceName}}).
> Reference: {{publicRef}}
> The slot is open for booking again.

### 8 ter. `appt_reschedule_requested` → slug Zindua : `appt-reschedule-requested`
WhatsApp + e-mail. Le client demande à déplacer son rendez-vous.

**Variables** : `clientName`, `serviceName`, `currentSlot`, `publicRef`

**fr**
> {{clientName}} souhaite déplacer son rendez-vous du {{currentSlot}} ({{serviceName}}).
> Référence : {{publicRef}}
> Proposez un nouveau créneau depuis votre espace pro.

**en**
> {{clientName}} would like to move the appointment on {{currentSlot}} ({{serviceName}}).
> Reference: {{publicRef}}
> Suggest a new slot from your pro workspace.

## KYC — e-mail à l'entreprise

### 9. `kyc_submitted` → slug Zindua : `kyc-submitted`
Accusé de réception du dossier. §9.0 promet une réponse sous 48 h ouvrées.

**Variables** : `businessName`, `publicRef`

**fr**
> Dossier reçu pour **{{businessName}}**.
> Nos équipes l'examinent et vous répondent sous 48 heures ouvrées.
> En attendant, vous pouvez déjà configurer vos prestations, vos horaires et votre profil. Votre
> fiche n'est pas encore visible dans les recherches.
> Référence : {{publicRef}}

**en**
> Dossier received for **{{businessName}}**.
> Our team is reviewing it and will reply within 48 working hours.
> In the meantime you can already set up your services, opening hours and profile. Your page is
> not yet visible in search.
> Reference: {{publicRef}}

### 10. `kyc_approved` → slug Zindua : `kyc-approved`
Validation : l'essai démarre et la fiche devient publiable.

**Variables** : `businessName`, `publicRef`, `bookingSlug`

**fr**
> **{{businessName}}** est vérifiée.
> Votre fiche est désormais visible dans les recherches et accepte les réservations. Vos 14 jours
> d'essai gratuit commencent aujourd'hui.
> Votre lien de réservation : klnda.cm/{{bookingSlug}}
> Référence : {{publicRef}}

**en**
> **{{businessName}}** is verified.
> Your page is now visible in search and accepts bookings. Your 14-day free trial starts today.
> Your booking link: klnda.cm/{{bookingSlug}}
> Reference: {{publicRef}}

### 11. `kyc_rejected` → slug Zindua : `kyc-rejected`
Rejet. §9.4 rend le motif obligatoire : il doit être lisible et actionnable.

**Variables** : `businessName`, `reason`, `publicRef`

**fr**
> Le dossier de **{{businessName}}** n'a pas été validé.
> Motif : {{reason}}
> Corrigez le point signalé puis renvoyez votre dossier depuis votre espace pro — un nouvel examen
> est lancé automatiquement.
> Référence : {{publicRef}}

**en**
> The dossier for **{{businessName}}** was not approved.
> Reason: {{reason}}
> Fix the point above and resubmit from your pro workspace — a new review starts automatically.
> Reference: {{publicRef}}

## Modération — e-mail à l'entreprise

### 12. `biz_suspended` → slug Zindua : `biz-suspended`
Suspension, avec motif **et** durée. `until` est **vide** quand la suspension court « jusqu'à
révision » : prévoyez les deux cas.

**Variables** : `businessName`, `reason`, `until`

**fr**
> La fiche de **{{businessName}}** a été suspendue et n'accepte plus de réservations.
> Motif : {{reason}}
> Jusqu'au : {{until}}
> Contactez le support pour connaître la marche à suivre.

**en**
> The page for **{{businessName}}** has been suspended and no longer accepts bookings.
> Reason: {{reason}}
> Until: {{until}}
> Contact support to find out what to do next.

### 13. `biz_banned` → slug Zindua : `biz-banned`
Bannissement : définitif.

**Variables** : `businessName`, `reason`

**fr**
> Le compte de **{{businessName}}** a été fermé définitivement.
> Motif : {{reason}}
> Les rendez-vous à venir ont été annulés et les clients concernés prévenus. Pour toute
> contestation, contactez le support.

**en**
> The account for **{{businessName}}** has been permanently closed.
> Reason: {{reason}}
> Upcoming appointments have been cancelled and the affected clients notified. To contest this,
> contact support.

## Abonnement — e-mail à l'entreprise

> Quatre de ces notices partent aussi **par WhatsApp** (`sub_trial_ending`, `sub_payment_failed`,
> `sub_past_due_reminder`, `sub_access_cut`) : créez pour elles la version WhatsApp en plus de
> l'e-mail, avec le même texte. (Elles partaient par SMS avant la décision du 2026-12-04.)

### 14. `sub_trial_ending` → slug Zindua : `sub-trial-ending`
Rappel à J-3 puis J-1 de la fin d'essai.

**Variables** : `daysBefore`

**fr**
> Votre essai gratuit klnda se termine dans {{daysBefore}} jour(s).
> Pour continuer à recevoir des réservations, activez un abonnement depuis votre espace pro.
> Paiement par Mobile Money, sans engagement, résiliable à tout moment.

**en**
> Your klnda free trial ends in {{daysBefore}} day(s).
> To keep receiving bookings, activate a subscription from your pro workspace.
> Paid by Mobile Money, no commitment, cancel any time.

### 15. `sub_payment_failed` → slug Zindua : `sub-payment-failed`
Prélèvement en échec.

**Variables** : `businessName`, `amountXaf`, `failureCode`

**fr**
> Le prélèvement Mobile Money de {{amountXaf}} FCFA pour **{{businessName}}** a échoué.
> Aucun montant n'a été débité.
> Relancez le paiement depuis votre espace pro. Après deux échecs, votre abonnement passe en
> impayé.

**en**
> The Mobile Money charge of {{amountXaf}} FCFA for **{{businessName}}** failed.
> No amount was debited.
> Retry the payment from your pro workspace. After two failures your subscription becomes overdue.

### 16. `sub_past_due_reminder` → slug Zindua : `sub-past-due-reminder`
Relance d'un impayé, avec le délai avant coupure.

**Variables** : `amountXaf`, `pastDueSince`

**fr**
> Votre abonnement klnda est impayé depuis le {{pastDueSince}}.
> Montant dû : {{amountXaf}} FCFA
> Sans paiement sous 7 jours, l'accès à votre espace pro passe en lecture seule et votre fiche
> n'accepte plus de réservations. Réglez par Mobile Money depuis votre espace pro.

**en**
> Your klnda subscription has been unpaid since {{pastDueSince}}.
> Amount due: {{amountXaf}} FCFA
> Without payment within 7 days, your pro workspace becomes read-only and your page stops
> accepting bookings. Pay by Mobile Money from your pro workspace.

### 17. `sub_access_cut` → slug Zindua : `sub-access-cut`
Coupure effective.

**Variables** : `amountXaf`

**fr**
> L'accès à votre espace pro klnda est coupé pour impayé.
> Montant dû : {{amountXaf}} FCFA
> Votre espace reste consultable en lecture seule et vos données sont conservées. Le paiement
> rétablit immédiatement votre fiche et vos réservations.

**en**
> Access to your klnda pro workspace has been cut for non-payment.
> Amount due: {{amountXaf}} FCFA
> Your workspace stays readable and your data is kept. Paying restores your page and bookings
> immediately.

### 18. `sub_receipt` → slug Zindua : `sub-receipt`
Reçu d'un paiement réussi. Le reçu PDF n'est **pas** joint : `receiptPath` est un chemin derrière
authentification, pour qu'un document nominatif ne transite pas par le fournisseur d'e-mail.

**Variables** : `businessName`, `amountXaf`, `periodLabel`, `receiptPath`

**fr**
> Paiement reçu pour **{{businessName}}**.
> Montant : {{amountXaf}} FCFA
> Période : {{periodLabel}}
> Téléchargez votre reçu PDF depuis votre espace pro : klnda.cm{{receiptPath}}

**en**
> Payment received for **{{businessName}}**.
> Amount: {{amountXaf}} FCFA
> Period: {{periodLabel}}
> Download your PDF receipt from your pro workspace: klnda.cm{{receiptPath}}

## Back-office

### 19. `admin_invite` → slug Zindua : `admin-invite`
Création d'un compte administrateur, avec son mot de passe temporaire.

**Variables** : `fullName`, `temporaryPassword`, `expiresInHours`

> **Attention.** Ce message contient un identifiant de back-office fonctionnel. Le serveur efface
> le mot de passe de la file dès l'envoi (`markSent` vide le payload), mais la copie restée chez
> Zindua et dans la boîte du destinataire, elle, subsiste. Ne l'ajoutez pas à un canal partagé et
> ne le recopiez pas ailleurs.

**fr**
> Bonjour {{fullName}}, un compte administrateur klnda a été créé pour vous.
> Mot de passe temporaire : **{{temporaryPassword}}**
> Il expire dans {{expiresInHours}} heures. À votre première connexion, vous devrez le remplacer
> par un mot de passe personnel.

**en**
> Hello {{fullName}}, a klnda administrator account has been created for you.
> Temporary password: **{{temporaryPassword}}**
> It expires in {{expiresInHours}} hours. On your first sign-in you will have to replace it with a
> password of your own.

---

## Après la création

1. Vérifiez que chaque nom dans le dashboard correspond à la forme **en tirets** indiquée dans
   chaque titre (`appt-requested-client`, pas `appt_requested_client`). Le serveur convertit
   automatiquement, donc c'est la version en tirets qui doit exister chez Zindua.
2. Vérifiez que chacun a bien ses deux langues, `fr` en primaire.
3. Pour tester de bout en bout sans attendre un vrai événement : `npm run worker` dans `server/`
   draine la file et envoie réellement. Il refuse de démarrer si `MESSAGING_DELIVERY=console`,
   précisément pour ne pas marquer des notifications envoyées sans rien envoyer.
