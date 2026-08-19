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

// Defaults mirror klnda-spec.md §10.3/§10.4 — admin-controlled via platform_settings once the
// backend exists; the discount badge is a free-text field there too, not a recomputed value.
export const PRICING = {
  monthlyFcfa: 12000,
  yearlyFcfa: 120000,
  discountPercent: 17,
  trialDays: 14,
}

const heroStats: Record<Locale, HeroStat[]> = {
  fr: [
    { target: 680, suffix: '+', label: 'entreprises' },
    { target: 31, prefix: '−', suffix: '%', label: 'no-shows' },
    { target: 82, suffix: '%', label: 'remplissage' },
  ],
  en: [
    { target: 680, suffix: '+', label: 'businesses' },
    { target: 31, prefix: '−', suffix: '%', label: 'no-shows' },
    { target: 82, suffix: '%', label: 'fill rate' },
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
      body: 'Rappels automatiques et confirmation obligatoire avant le créneau.',
      points: [
        'Rappels WhatsApp, SMS et e-mail : la veille et 2h avant',
        'Confirmation en un clic côté client',
        'Annulation libérant le créneau',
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
      body: 'Automatic reminders and a required confirmation before the slot.',
      points: [
        'WhatsApp, SMS and email reminders: day before and 2h ahead',
        'One-tap confirmation for clients',
        'Cancellations free the slot again',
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
    'Rappels WhatsApp, SMS et e-mail',
    'Page publique et lien de réservation',
    'Statistiques de remplissage',
  ],
  en: [
    'Unlimited online bookings',
    'Day and week agenda',
    'WhatsApp, SMS and email reminders',
    'Public page and booking link',
    'Fill-rate statistics',
  ],
}

const featuresYearly: Record<Locale, string[]> = {
  fr: ['Tout le plan mensuel', 'Deux mois offerts', 'Support prioritaire', 'Facturation annuelle unique'],
  en: ['Everything in monthly', 'Two months free', 'Priority support', 'Single annual invoice'],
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
