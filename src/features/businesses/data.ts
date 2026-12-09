import { type IconName } from '@/components/Icon'
import { type DashboardAgendaRow, type DashboardKpi, dashboardAgenda, dashboardKpis } from '@/data/dashboardDemo'
import { type HeroStat } from '../landing/data'

export interface Argument {
  icon: IconName
  title: string
  body: string
  points: string[]
}

type Locale = 'fr' | 'en'

// True of the product, not invented results (decision of 2026-12-08; see landing/data.ts).
const heroStats: Record<Locale, HeroStat[]> = {
  fr: [
    { value: '24 h/24', label: 'prise de RDV en ligne' },
    { value: 'WhatsApp', label: 'confirmations et rappels' },
    { value: 'Mobile Money', label: "paiement de l'abonnement" },
  ],
  en: [
    { value: '24/7', label: 'online booking' },
    { value: 'WhatsApp', label: 'confirmations and reminders' },
    { value: 'Mobile Money', label: 'subscription payment' },
  ],
}

const args: Record<Locale, Argument[]> = {
  fr: [
    {
      icon: 'calendar-days',
      title: 'Gestion du planning',
      body: 'Un agenda unique pour votre entreprise, mis à jour en temps réel.',
      points: [
        'Services, durées et tarifs à votre main',
        'Congés, pause déjeuner et tampon de 10 min automatiques',
        'Réservations en ligne 24h/24',
      ],
    },
    {
      icon: 'bell',
      title: 'Moins de no-shows',
      body: 'Votre client est rappelé automatiquement, et peut annuler en ligne plutôt que de ne pas venir.',
      points: [
        'Rappels WhatsApp au client : la veille et 2 h avant',
        "Annulation en ligne jusqu'à 24 h avant",
        'Créneau libéré dès l’annulation',
      ],
    },
    {
      icon: 'users',
      title: 'Plus de visibilité',
      body: 'Votre page publique apparaît dans les recherches par ville et service.',
      points: ['Fiche entreprise avec photos et services', 'Lien de réservation partageable', 'Statistiques de remplissage'],
    },
  ],
  en: [
    {
      icon: 'calendar-days',
      title: 'Calendar management',
      body: 'One agenda for your business, updated live.',
      points: [
        'Services, durations and prices under your control',
        'Time off, lunch break and the 10-min buffer handled',
        'Online booking around the clock',
      ],
    },
    {
      icon: 'bell',
      title: 'Fewer no-shows',
      body: 'Your client is reminded automatically, and can cancel online rather than not showing up.',
      points: [
        'WhatsApp reminders to the client: day before and 2h ahead',
        'Online cancellation up to 24h before',
        'The slot is freed as soon as it is cancelled',
      ],
    },
    {
      icon: 'users',
      title: 'More visibility',
      body: 'Your public page shows up in city and service searches.',
      points: ['Business page with photos and services', 'Shareable booking link', 'Fill-rate statistics'],
    },
  ],
}

const featuresMonthly: Record<Locale, string[]> = {
  fr: [
    'Réservations en ligne illimitées',
    'Agenda jour et semaine',
    'Rappels WhatsApp au client',
    'Page publique et lien de réservation',
    'Statistiques de remplissage',
  ],
  en: [
    'Unlimited online bookings',
    'Day and week agenda',
    'WhatsApp reminders to clients',
    'Public page and booking link',
    'Fill-rate statistics',
  ],
}

const featuresYearly: Record<Locale, string[]> = {
  // The months offered are worked out from the two prices (PricingSection, lib/monthsFree.ts): a
  // fixed "two months" went wrong as soon as an admin changed a price.
  fr: ['Tout le plan mensuel', 'Support prioritaire', 'Facturation annuelle unique'],
  en: ['Everything in monthly', 'Priority support', 'Single annual invoice'],
}

export function getBusinessesData(locale: Locale) {
  return {
    heroStats: heroStats[locale],
    args: args[locale],
    featuresMonthly: featuresMonthly[locale],
    featuresYearly: featuresYearly[locale],
    kpis: dashboardKpis[locale],
    agenda: dashboardAgenda,
  }
}

export type { DashboardAgendaRow, DashboardKpi }
