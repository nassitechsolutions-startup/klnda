// Fixed content of the landing page. The category cards and the popular businesses come from the
// API (LandingPage.tsx); what is here is copy and imagery.

import { dashboardAgenda, dashboardKpis } from '@/data/dashboardDemo'


export interface Step {
  n: string
  icon: string
  title: string
  body: string
}

export interface TrustPoint {
  icon: string
  title: string
  body: string
}

export interface ProPoint {
  icon: string
  text: string
}

export interface HeroStat {
  /** Numeric target for a count-up stat, or a plain string for a static one (e.g. "2 min"). */
  target?: number
  prefix?: string
  suffix?: string
  value?: string
  label: string
}

type Locale = 'fr' | 'en'

export const pexels = (id: number) =>
  `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=900`

const pexelsLarge = (id: number) =>
  `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=1000`

/**
 * A photo for a category card when the admin has not set one: by the category's icon, one
 * dedicated photo per icon, distinct from the other images on the page. Null for an icon with no
 * photo here: the card then shows its icon on the brand gradient.
 */
const fallbackImageIds: Partial<Record<string, number>> = {
  scissors: 367724,
  'venetian-mask': 1836983,
  hand: 7755296,
  sparkles: 4207234,
  flower: 3822622,
  waves: 6560266,
  droplets: 3738359,
  eye: 5128220,
  stethoscope: 34297957,
  'flask-conical': 3993398,
}

export function categoryFallbackImage(icon: string): string | null {
  const id = fallbackImageIds[icon]
  return id === undefined ? null : pexelsLarge(id)
}

/** The caption of each hero photo, in the order of the photos below. */
const heroSlideLabels: Record<Locale, string[]> = {
  fr: ['Coiffure', 'Barbier', 'Ongles', 'Institut de beauté', 'Spa & bien-être', 'Massage', 'Soins capillaires', 'Cils & sourcils', 'Dermo-esthétique', 'Cosmétique'],
  en: ['Hair', 'Barber', 'Nails', 'Beauty studio', 'Spa & wellness', 'Massage', 'Hair treatments', 'Lashes & brows', 'Skin & aesthetics', 'Cosmetics'],
}

// Icon + image used per hero-carousel slide — not always the same icon as the matching
// category tile (e.g. slide 2 uses "users" while the Barbier category tile uses
// "venetian-mask"). Reproduced as-is from the mockup rather than "fixed" for consistency.
const heroCarouselIconsAndImages: { icon: string; image: string }[] = [
  { icon: 'scissors', image: pexelsLarge(3065171) },
  { icon: 'users', image: pexelsLarge(1570807) },
  { icon: 'hand', image: pexelsLarge(887352) },
  { icon: 'sparkles', image: pexelsLarge(3985360) },
  { icon: 'flower', image: pexelsLarge(6663368) },
  { icon: 'waves', image: pexelsLarge(3757942) },
  { icon: 'droplets', image: pexelsLarge(3993449) },
  { icon: 'eye', image: pexelsLarge(2035214) },
  { icon: 'stethoscope', image: pexelsLarge(5069432) },
  { icon: 'flask-conical', image: pexelsLarge(6621462) },
]

const steps: Record<Locale, Step[]> = {
  fr: [
    { n: '01', icon: 'search', title: 'Recherchez', body: 'Service, ville ou quartier. Les créneaux affichés sont réels.' },
    { n: '02', icon: 'calendar-days', title: 'Choisissez', body: 'Jour et heure, directement sur l’agenda de l’entreprise.' },
    { n: '03', icon: 'bell', title: 'Confirmez', body: 'Sur WhatsApp et dans votre espace, plus un rappel la veille et 2 h avant.' },
  ],
  en: [
    { n: '01', icon: 'search', title: 'Search', body: 'Service, city or area. Slots shown are real.' },
    { n: '02', icon: 'calendar-days', title: 'Choose', body: 'Day and time, straight from the business calendar.' },
    { n: '03', icon: 'bell', title: 'Confirm', body: 'On WhatsApp and in your account, plus a reminder the day before and 2h ahead.' },
  ],
}

const proPoints: Record<Locale, ProPoint[]> = {
  fr: [
    { icon: 'calendar-days', text: 'Agenda jour et semaine en temps réel' },
    { icon: 'bell', text: 'Rappels WhatsApp automatiques' },
    { icon: 'users', text: 'Nouveaux clients depuis la place de marché' },
  ],
  en: [
    { icon: 'calendar-days', text: 'Real-time day and week agenda' },
    { icon: 'bell', text: 'Automatic WhatsApp reminders' },
    { icon: 'users', text: 'New clients from the marketplace' },
  ],
}

const trust: Record<Locale, TrustPoint[]> = {
  fr: [
    { icon: 'check', title: '100% gratuit pour les clients', body: 'Aucun frais de réservation.' },
    { icon: 'clock', title: 'Confirmation instantanée', body: 'Le créneau est bloqué immédiatement.' },
    { icon: 'bell', title: 'Rappels automatiques', body: 'La veille et deux heures avant.' },
  ],
  en: [
    { icon: 'check', title: 'Free for clients', body: 'No booking fee.' },
    { icon: 'clock', title: 'Instant confirmation', body: 'The slot is held right away.' },
    { icon: 'bell', title: 'Automatic reminders', body: 'The day before and two hours ahead.' },
  ],
}

// Only claims that are true of the product itself (decision of 2026-12-08). Figures about the
// platform's size or its results ("680+ businesses", "31% fewer no-shows") were placeholders from
// the mockup, and a visitor or a business could check them against the search in a minute. Real
// counts can come back once they are worth showing, read from the API, never typed here.
const heroStats: Record<Locale, HeroStat[]> = {
  fr: [
    { value: '2 min', label: 'pour réserver' },
    { value: '24 h/24', label: 'réservation en ligne' },
    { value: '0 F', label: 'de frais pour les clients' },
  ],
  en: [
    { value: '2 min', label: 'to book' },
    { value: '24/7', label: 'online booking' },
    { value: '0 F', label: 'booking fee for clients' },
  ],
}

/** Fixed demo time slots for the hero's floating slots card; index 3 (14:00) is "selected". */
export const heroSlots = ['09:00', '10:30', '12:00', '14:00', '15:30', '17:00']
export const heroSelectedSlotIndex = 3

export function getLandingData(locale: Locale) {
  return {
    heroSlides: heroCarouselIconsAndImages.map((slide, i) => ({ ...slide, label: heroSlideLabels[locale][i] ?? '' })),
    steps: steps[locale],
    proPoints: proPoints[locale],
    kpis: dashboardKpis[locale],
    agenda: dashboardAgenda,
    trust: trust[locale],
    heroStats: heroStats[locale],
  }
}
