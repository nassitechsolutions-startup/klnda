import { type IconName } from '@/components/Icon'

export type StaticPageKey = 'contact' | 'faq' | 'help' | 'cgu' | 'privacy' | 'cookies'
export type LegalPageKey = 'cgu' | 'privacy' | 'cookies'

type Locale = 'fr' | 'en'

// Public contact details come from platform_settings (Admin › Paramètres) once the backend
// exists — hardcoded to the mockup's own defaults until then.
export interface FaqItem {
  question: string
  answer: string
}

const faq: Record<Locale, FaqItem[]> = {
  fr: [
    {
      question: 'La réservation est-elle payante pour moi, client ?',
      answer:
        'Non. klnda est gratuit pour les clients : aucun frais de réservation, aucun abonnement. Vous réglez uniquement la prestation, auprès de l’entreprise.',
    },
    {
      question: 'Comment annuler ou déplacer un rendez-vous ?',
      answer:
        'Connectez-vous à votre compte klnda, ouvrez « Mes rendez-vous » et choisissez « Annuler » ou « Demander une replanification ». La connexion est obligatoire : les liens reçus par WhatsApp renvoient vers votre espace. Le créneau est libéré immédiatement et l’entreprise est notifiée. L’annulation en ligne reste possible jusqu’à 24h avant le rendez-vous ; en dessous, appelez l’entreprise.',
    },
    {
      question: 'Les créneaux affichés sont-ils réels ?',
      answer:
        'Oui. Les disponibilités viennent de l’agenda de l’entreprise, mis à jour en temps réel. Un créneau réservé disparaît de la liste dans la seconde.',
    },
    {
      question: 'Je n’ai pas reçu ma confirmation.',
      answer:
        'Vérifiez les indésirables, puis l’adresse et le numéro saisis. Si rien n’arrive dans les dix minutes, écrivez-nous depuis la page Contact avec la date et l’entreprise concernées.',
    },
    {
      question: 'Comment inscrire mon entreprise ?',
      answer:
        'Créez un compte professionnel, remplissez le profil de l’entreprise et envoyez vos justificatifs. La vérification prend en général 48 heures ouvrées. L’essai gratuit démarre dès la validation.',
    },
    {
      question: 'Comment se passe le paiement de l’abonnement ?',
      answer:
        'Le règlement se fait par Mobile Money depuis l’espace pro, en mensuel ou en annuel. Les reçus sont téléchargeables dans « Mon abonnement ».',
    },
    {
      question: 'Comment supprimer mon compte et mes données ?',
      answer:
        'Écrivez-nous depuis la page Contact avec l’adresse e-mail de votre compte. La demande est traitée sous 30 jours : vos données de compte sont alors supprimées. Les informations liées à la facturation sont conservées le temps imposé par la loi comptable.',
    },
  ],
  en: [
    {
      question: 'Is booking free for me as a client?',
      answer: 'Yes. klnda is free for clients: no booking fee, no subscription. You only pay the business for the service itself.',
    },
    {
      question: 'How do I cancel or move an appointment?',
      answer:
        'Log in to your klnda account, open "My appointments" and choose "Cancel" or "Request a new time". Logging in is required: the links sent by WhatsApp point to your account. The slot is freed straight away and the business is notified. Online cancellation stays open until 24h before the appointment; after that, call the business.',
    },
    {
      question: 'Are the slots shown real?',
      answer: 'Yes. Availability comes from the business calendar, updated live. A booked slot leaves the list within the second.',
    },
    {
      question: 'I did not get my confirmation.',
      answer:
        'Check your spam folder, then the address and number you entered. If nothing arrives within ten minutes, write to us from the Contact page with the date and the business.',
    },
    {
      question: 'How do I list my business?',
      answer:
        'Create a professional account, fill in the business profile and send your documents. Verification usually takes 48 working hours. The free trial starts on approval.',
    },
    {
      question: 'How is the subscription paid?',
      answer: 'Payment is by Mobile Money from the pro workspace, monthly or yearly. Receipts are downloadable under "My subscription".',
    },
    {
      question: 'How do I delete my account and my data?',
      answer:
        'Write to us from the Contact page with the email address of your account. The request is handled within 30 days, and your account data is then deleted. Billing information is kept for the period accounting law requires.',
    },
  ],
}

export interface HelpStep {
  n: string
  icon: IconName
  title: string
  body: string
}

const helpSteps: Record<Locale, HelpStep[]> = {
  fr: [
    { n: '01', icon: 'user-plus', title: 'Créez le compte', body: 'Nom de l’entreprise, ville et personne responsable. Deux minutes.' },
    { n: '02', icon: 'file-search', title: 'Faites vérifier', body: 'Deux pièces seulement : RCCM et NIU. Réponse sous 48 h ouvrées.' },
    { n: '03', icon: 'calendar-days', title: 'Réglez l’agenda', body: 'Services, durées, tarifs, horaires et jours de fermeture.' },
    { n: '04', icon: 'arrow-up-right', title: 'Partagez le lien', body: 'Votre page publique et votre lien de réservation sont prêts.' },
  ],
  en: [
    { n: '01', icon: 'user-plus', title: 'Create the account', body: 'Business name, city and the person in charge. Two minutes.' },
    { n: '02', icon: 'file-search', title: 'Get verified', body: 'Two documents only: RCCM and NIU. Answer within 48 working hours.' },
    { n: '03', icon: 'calendar-days', title: 'Set the calendar', body: 'Services, durations, prices, hours and closing days.' },
    { n: '04', icon: 'arrow-up-right', title: 'Share the link', body: 'Your public page and booking link are ready to go.' },
  ],
}

/**
 * A short, real answer, opened in place (HelpView). These used to be cards that looked like links to
 * articles that did not exist, with invented reading times. Each answer states only what the
 * product does (checked against the code on 2026-12-09).
 */
export interface HelpTopic {
  title: string
  /** The section of the espace pro it concerns. */
  area: string
  answer: string
}

const helpTopics: Record<Locale, HelpTopic[]> = {
  fr: [
    {
      title: 'Connecter Google Agenda',
      area: 'Profil',
      answer:
        "Espace pro › Profil › Google Agenda : connectez votre compte Google. Vos rendez-vous klnda apparaissent dans votre agenda Google, et les événements « occupé » de votre agenda bloquent les créneaux correspondants sur klnda.",
    },
    {
      title: 'Comprendre les rappels J-1 et H-2',
      area: 'Rappels',
      answer:
        "Pour chaque rendez-vous confirmé, votre client reçoit automatiquement un rappel WhatsApp la veille et un autre 2 h avant. Vous n'avez rien à faire. Si le rendez-vous est déplacé, les rappels suivent la nouvelle heure ; s'il est annulé, ils ne partent pas.",
    },
    {
      title: 'Bloquer un jour de congé',
      area: 'Planning',
      answer:
        "Espace pro › Planning : ajoutez une fermeture exceptionnelle, pour un jour ou une période. Ces jours ne sont plus proposés à la réservation.",
    },
    {
      title: 'Modifier un service ou un prix',
      area: 'Services',
      answer:
        "Espace pro › Services : changez le nom, la durée ou le prix d'un service. Les rendez-vous déjà pris gardent le service, la durée et le prix du moment où ils ont été réservés.",
    },
    {
      title: 'Comprendre le taux de remplissage',
      area: "Vue d'ensemble",
      answer:
        "C'est la part de vos heures d'ouverture de la semaine (pause déjeuner déduite) occupée par des rendez-vous en attente ou confirmés. Exemple : 30 h de rendez-vous pour 40 h d'ouverture donnent 75 %.",
    },
    {
      title: 'Choisir sa formule d’abonnement',
      area: 'Abonnement',
      answer:
        "Espace pro › Mon abonnement : choisissez la formule mensuelle ou annuelle au moment de payer, par Mobile Money. Vos paiements et reçus sont listés sur la même page.",
    },
  ],
  en: [
    {
      title: 'Connect Google Calendar',
      area: 'Profile',
      answer:
        'Pro space › Profile › Google Calendar: connect your Google account. Your klnda appointments show in your Google Calendar, and the "busy" events of your calendar block the matching slots on klnda.',
    },
    {
      title: 'How the day-before and 2h reminders work',
      area: 'Reminders',
      answer:
        'For every confirmed appointment, your client automatically gets a WhatsApp reminder the day before and another one 2h ahead. You have nothing to do. If the appointment is moved, the reminders follow the new time; if it is cancelled, they are not sent.',
    },
    {
      title: 'Block a day off',
      area: 'Schedule',
      answer: 'Pro space › Schedule: add a one-off closure, for a day or a period. Those days are no longer offered for booking.',
    },
    {
      title: 'Edit a service or a price',
      area: 'Services',
      answer:
        'Pro space › Services: change the name, duration or price of a service. Appointments already booked keep the service, duration and price they were booked with.',
    },
    {
      title: 'Read the fill rate',
      area: 'Overview',
      answer:
        'It is the share of your opening hours this week (lunch break excluded) taken by pending or confirmed appointments. For example, 30h of appointments for 40h open gives 75%.',
    },
    {
      title: 'Choose your plan',
      area: 'Subscription',
      answer:
        'Pro space › My subscription: pick the monthly or yearly plan when you pay, by Mobile Money. Your payments and receipts are listed on the same page.',
    },
  ],
}

export interface LegalSection {
  title: string
  paragraphs: string[]
  list?: string[]
}

export interface LegalDoc {
  title: string
  readTime: string
  intro: string
  sections: LegalSection[]
}

// Same template for CGU/Privacy/Cookies — sample text, per the mockup's own note, until legal
// counsel signs off the final wording before launch.
const legal: Record<LegalPageKey, Record<Locale, LegalDoc>> = {
  cgu: {
    fr: {
      title: 'Conditions générales d’utilisation',
      readTime: '12 min de lecture',
      intro:
        'Ces conditions encadrent l’utilisation de klnda par les personnes qui réservent un rendez-vous et par les entreprises qui proposent leurs créneaux. En utilisant le service, vous les acceptez.',
      sections: [
        {
          title: 'Objet du service',
          paragraphs: [
            'klnda est une plateforme de mise en relation : elle affiche les disponibilités publiées par les entreprises et enregistre les rendez-vous pris par les clients.',
            'klnda n’exécute pas la prestation réservée et n’intervient pas dans la relation commerciale entre le client et l’entreprise.',
          ],
        },
        {
          title: 'Compte utilisateur',
          paragraphs: [
            'La création d’un compte requiert une adresse e-mail valide et un numéro de téléphone joignable.',
            'Vous êtes responsable de la confidentialité de vos identifiants et des actions effectuées depuis votre compte.',
          ],
          list: [
            'Une seule personne physique par compte client.',
            'Un compte entreprise est rattaché à une entreprise identifiable.',
            'Les informations fournies doivent être exactes et tenues à jour.',
          ],
        },
        {
          title: 'Réservations et annulations',
          paragraphs: [
            'Une réservation confirmée engage le client à se présenter au créneau retenu ou à l’annuler dans le délai fixé par l’entreprise.',
            'Les annulations répétées sans préavis peuvent entraîner une restriction temporaire de l’accès à la réservation en ligne.',
          ],
        },
        {
          title: 'Obligations des entreprises',
          paragraphs: [
            'L’entreprise s’engage à publier des disponibilités réelles, à honorer les rendez-vous confirmés et à tenir ses tarifs à jour.',
          ],
          list: [
            'Fournir des informations exactes sur les services et leurs durées.',
            'Prévenir les clients en cas d’empêchement, dès que possible.',
            'Respecter la réglementation applicable à son activité.',
          ],
        },
        {
          title: 'Abonnement et paiement',
          paragraphs: [
            'L’accès à l’espace professionnel est soumis à un abonnement mensuel ou annuel, précédé d’une période d’essai gratuite.',
            'Le paiement s’effectue par Mobile Money. À défaut de règlement à l’échéance, l’accès passe en lecture seule après relance.',
          ],
        },
        {
          title: 'Responsabilité',
          paragraphs: [
            'klnda met en œuvre les moyens raisonnables pour assurer la disponibilité du service, sans garantie d’absence totale d’interruption.',
            'La responsabilité de klnda ne peut être engagée au titre de la qualité des prestations réalisées par les entreprises.',
          ],
        },
        {
          title: 'Suspension et résiliation',
          paragraphs: [
            'Un compte peut être suspendu en cas de manquement à ces conditions, de rendez-vous non honorés à répétition ou de soupçon de fraude.',
            'Vous pouvez fermer votre compte à tout moment depuis les réglages ; les rendez-vous à venir sont alors annulés et les clients notifiés.',
          ],
        },
        {
          title: 'Droit applicable',
          paragraphs: [
            'Ces conditions sont régies par le droit camerounais. À défaut d’accord amiable, le litige relève des juridictions compétentes de Douala.',
          ],
        },
      ],
    },
    en: {
      title: 'Terms of use',
      readTime: '12 min read',
      intro:
        'These terms govern the use of klnda by people booking an appointment and by the businesses publishing their availability. By using the service, you accept them.',
      sections: [
        {
          title: 'Purpose of the service',
          paragraphs: [
            'klnda is a matching platform: it displays availability published by businesses and records the appointments clients book.',
            'klnda does not perform the booked service and is not a party to the commercial relationship between client and business.',
          ],
        },
        {
          title: 'User account',
          paragraphs: [
            'Creating an account requires a valid email address and a reachable phone number.',
            'You are responsible for keeping your credentials confidential and for actions taken from your account.',
          ],
          list: [
            'One natural person per client account.',
            'A business account is tied to an identifiable business.',
            'Information provided must be accurate and kept up to date.',
          ],
        },
        {
          title: 'Bookings and cancellations',
          paragraphs: [
            'A confirmed booking commits the client to attend the chosen slot or to cancel within the notice the business sets.',
            'Repeated no-notice cancellations may lead to a temporary restriction on online booking.',
          ],
        },
        {
          title: 'Business obligations',
          paragraphs: ['The business undertakes to publish real availability, honour confirmed appointments and keep its prices current.'],
          list: [
            'Provide accurate service and duration information.',
            'Warn clients as early as possible if something prevents the appointment.',
            'Comply with the regulations applying to its activity.',
          ],
        },
        {
          title: 'Subscription and payment',
          paragraphs: [
            'Access to the professional workspace requires a monthly or yearly subscription, preceded by a free trial period.',
            'Payment is made by Mobile Money. If payment is missed, access becomes read-only after a reminder.',
          ],
        },
        {
          title: 'Liability',
          paragraphs: [
            'klnda takes reasonable measures to keep the service available, without guaranteeing uninterrupted operation.',
            'klnda cannot be held liable for the quality of services performed by businesses.',
          ],
        },
        {
          title: 'Suspension and termination',
          paragraphs: [
            'An account may be suspended for breach of these terms, repeated no-shows or suspected fraud.',
            'You may close your account at any time from settings; upcoming appointments are then cancelled and clients notified.',
          ],
        },
        {
          title: 'Governing law',
          paragraphs: ['These terms are governed by Cameroonian law. Failing an amicable settlement, disputes fall to the competent courts of Douala.'],
        },
      ],
    },
  },
  privacy: {
    fr: {
      title: 'Politique de confidentialité',
      readTime: '9 min de lecture',
      intro:
        'Ce document explique quelles données klnda collecte, pourquoi elles sont collectées, combien de temps elles sont conservées et quels droits vous pouvez exercer.',
      sections: [
        {
          title: 'Données collectées',
          paragraphs: ['Les données sont fournies par vous à l’inscription et à la réservation, ou générées par votre usage du service.'],
          list: [
            'Identité et contact : nom, e-mail, numéro de téléphone.',
            'Réservations : entreprise, service, date et heure, historique.',
            'Données techniques : appareil, navigateur, adresse IP, pages consultées.',
          ],
        },
        {
          title: 'Finalités',
          paragraphs: [
            'Les données servent à créer et sécuriser votre compte, enregistrer et confirmer vos rendez-vous, envoyer les rappels et améliorer le service.',
            'Aucune donnée n’est vendue à des tiers.',
          ],
        },
        {
          title: 'Base légale',
          paragraphs: [
            'Le traitement repose sur l’exécution du service demandé, sur votre consentement pour les cookies de mesure, et sur nos obligations légales en matière de facturation.',
          ],
        },
        {
          title: 'Partage',
          paragraphs: [
            'Les informations nécessaires à la réalisation du rendez-vous sont transmises à l’entreprise concernée.',
            'Des prestataires techniques interviennent pour l’hébergement, l’envoi des messages WhatsApp et des e-mails et le traitement des paiements, sous contrat et pour ces seules finalités.',
          ],
        },
        {
          title: 'Durée de conservation',
          paragraphs: [
            'Les données de compte sont conservées tant que le compte existe. Sur demande de suppression, elles sont supprimées sous 30 jours.',
            'Les justificatifs d’entreprise (RCCM, NIU) sont supprimés un an après qu’ils ont cessé de servir : dossier refusé et non renvoyé, pièce remplacée ou entreprise fermée.',
            'Les pièces liées à la facturation sont conservées pendant la durée légale applicable.',
          ],
        },
        {
          title: 'Vos droits',
          paragraphs: [
            'Vous pouvez demander l’accès, la rectification, la suppression ou la portabilité de vos données, et vous opposer à certains traitements.',
          ],
          list: [
            'Par écrit via la page Contact, avec l’adresse e-mail de votre compte.',
            'Une réponse vous est apportée sous 30 jours.',
          ],
        },
        {
          title: 'Sécurité',
          paragraphs: ['Les échanges sont chiffrés en transit, les accès internes sont limités aux personnes qui en ont besoin et journalisés.'],
        },
        {
          title: 'Contact',
          paragraphs: ['Pour toute question relative à vos données, écrivez-nous depuis la page Contact en précisant l’adresse e-mail de votre compte.'],
        },
      ],
    },
    en: {
      title: 'Privacy policy',
      readTime: '9 min read',
      intro:
        'This document explains what data klnda collects, why it is collected, how long it is kept and which rights you can exercise.',
      sections: [
        {
          title: 'Data collected',
          paragraphs: ['Data is provided by you at sign-up and booking, or generated by your use of the service.'],
          list: [
            'Identity and contact: name, email, phone number.',
            'Bookings: business, service, date and time, history.',
            'Technical data: device, browser, IP address, pages viewed.',
          ],
        },
        {
          title: 'Purposes',
          paragraphs: [
            'Data is used to create and secure your account, record and confirm your appointments, send reminders and improve the service.',
            'No data is sold to third parties.',
          ],
        },
        {
          title: 'Legal basis',
          paragraphs: [
            'Processing rests on performing the service you asked for, on your consent for measurement cookies, and on our legal billing obligations.',
          ],
        },
        {
          title: 'Sharing',
          paragraphs: [
            'Information needed to carry out the appointment is passed to the business concerned.',
            'Technical providers handle hosting, WhatsApp and email delivery and payment processing, under contract and for those purposes only.',
          ],
        },
        {
          title: 'Retention',
          paragraphs: [
            'Account data is kept while the account exists. When you ask for deletion, it is deleted within 30 days.',
            'Business documents (RCCM, NIU) are deleted one year after they stop being needed: a rejected file not sent again, a replaced document, or a closed business.',
            'Billing records are kept for the applicable legal period.',
          ],
        },
        {
          title: 'Your rights',
          paragraphs: ['You may request access, correction, deletion or portability of your data, and object to certain processing.'],
          list: ['In writing via the Contact page, with the email address of your account.', 'You get an answer within 30 days.'],
        },
        {
          title: 'Security',
          paragraphs: ['Exchanges are encrypted in transit; internal access is limited to those who need it and is logged.'],
        },
        {
          title: 'Contact',
          paragraphs: ['For any question about your data, write to us from the Contact page, quoting your account email address.'],
        },
      ],
    },
  },
  cookies: {
    fr: {
      title: 'Politique cookies',
      readTime: '6 min de lecture',
      intro: 'klnda utilise un nombre limité de cookies. Ce document indique lesquels, à quoi ils servent et comment modifier votre choix à tout moment.',
      sections: [
        {
          title: 'Ce qu’est un cookie',
          paragraphs: ['Un cookie est un petit fichier déposé sur votre appareil lors de la visite d’un site. Il permet de reconnaître votre navigateur d’une page à l’autre.'],
        },
        {
          title: 'Cookies strictement nécessaires',
          paragraphs: [
            'Ils assurent le fonctionnement du site : maintien de la session, sécurité du formulaire de réservation, mémorisation de la langue choisie.',
            'Ils ne peuvent pas être désactivés depuis la bannière car le service ne fonctionnerait plus.',
          ],
        },
        {
          title: 'Cookies de mesure d’audience',
          paragraphs: [
            'Ils comptent les visites et mesurent les pages consultées, de façon agrégée, pour améliorer le parcours de réservation.',
            'Ils ne sont déposés qu’après votre acceptation dans la bannière.',
          ],
        },
        {
          title: 'Cookies tiers',
          paragraphs: ['Aucun cookie publicitaire n’est déposé. Les prestataires de paiement peuvent déposer un cookie technique pendant la transaction.'],
        },
        {
          title: 'Durée de conservation',
          paragraphs: ['Les cookies de session expirent à la fermeture du navigateur. Les cookies de mesure sont conservés treize mois au maximum.'],
        },
        {
          title: 'Modifier votre choix',
          paragraphs: [
            'Vous pouvez revenir sur votre décision à tout moment depuis le lien « Cookies » en bas de page, ou en supprimant les cookies dans les réglages de votre navigateur.',
          ],
          list: ['Accepter : mesure d’audience activée.', 'Refuser : seuls les cookies nécessaires restent actifs.', 'Effacer : votre choix vous sera redemandé à la visite suivante.'],
        },
        {
          title: 'Contact',
          paragraphs: ['Une question sur ce document ? Écrivez-nous depuis la page Contact.'],
        },
      ],
    },
    en: {
      title: 'Cookie policy',
      readTime: '6 min read',
      intro: 'klnda uses a limited number of cookies. This document says which ones, what they do and how to change your choice at any time.',
      sections: [
        {
          title: 'What a cookie is',
          paragraphs: ['A cookie is a small file placed on your device when you visit a site. It lets your browser be recognised from one page to the next.'],
        },
        {
          title: 'Strictly necessary cookies',
          paragraphs: [
            'They keep the site working: session, booking form security, remembering the language you chose.',
            'They cannot be switched off from the banner, as the service would stop working.',
          ],
        },
        {
          title: 'Audience measurement cookies',
          paragraphs: [
            'They count visits and measure pages viewed, in aggregate, to improve the booking journey.',
            'They are only set after you accept in the banner.',
          ],
        },
        {
          title: 'Third-party cookies',
          paragraphs: ['No advertising cookie is set. Payment providers may set a technical cookie during the transaction.'],
        },
        {
          title: 'Retention',
          paragraphs: ['Session cookies expire when the browser closes. Measurement cookies are kept for thirteen months at most.'],
        },
        {
          title: 'Changing your choice',
          paragraphs: [
            'You can change your mind at any time from the "Cookies" link in the footer, or by clearing cookies in your browser settings.',
          ],
          list: ['Accept: audience measurement enabled.', 'Decline: only necessary cookies stay active.', 'Clear: you will be asked again on your next visit.'],
        },
        {
          title: 'Contact',
          paragraphs: ['A question about this document? Write to us from the Contact page.'],
        },
      ],
    },
  },
}

export function getStaticPageData(locale: Locale) {
  return {
    faq: faq[locale],
    helpSteps: helpSteps[locale],
    helpTopics: helpTopics[locale],
    legal: (key: LegalPageKey) => legal[key][locale],
  }
}
