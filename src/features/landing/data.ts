// Seed content for the landing page, mirrors the demo dataset in the reference mockup
// (docs/klnda-spec.md §20: "utilisez-les comme seed de développement"). Once the search
// API exists (roadmap Phase 3), categories/businesses come from the backend instead.

import { dashboardAgenda, dashboardKpis } from '@/data/dashboardDemo'

export interface Category {
  icon: string
  label: string
  countValue: number
  countUnit: string
  image: string
}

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

// Distinct from every other image already used on the page (hero carousel, popular businesses)
// — one dedicated photo per category, in the same order as the arrays below.
const categoryImageIds = [367724, 1836983, 7755296, 4207234, 3822622, 6560266, 3738359, 5128220, 34297957, 3993398]

const categories: Record<Locale, Omit<Category, 'image'>[]> = {
  fr: [
    { icon: 'scissors', label: 'Coiffure', countValue: 214, countUnit: 'salons' },
    { icon: 'venetian-mask', label: 'Barbier', countValue: 121, countUnit: 'salons' },
    { icon: 'hand', label: 'Ongles', countValue: 96, countUnit: 'salons' },
    { icon: 'sparkles', label: 'Institut de beauté', countValue: 138, countUnit: 'lieux' },
    { icon: 'flower', label: 'Spa & bien-être', countValue: 62, countUnit: 'lieux' },
    { icon: 'waves', label: 'Massage', countValue: 54, countUnit: 'lieux' },
    { icon: 'droplets', label: 'Soins capillaires', countValue: 88, countUnit: 'salons' },
    { icon: 'eye', label: 'Cils & sourcils', countValue: 73, countUnit: 'studios' },
    { icon: 'stethoscope', label: 'Dermo-esthétique', countValue: 47, countUnit: 'cliniques' },
    { icon: 'flask-conical', label: 'Cosmétique', countValue: 31, countUnit: 'boutiques' },
  ],
  en: [
    { icon: 'scissors', label: 'Hair', countValue: 214, countUnit: 'salons' },
    { icon: 'venetian-mask', label: 'Barber', countValue: 121, countUnit: 'shops' },
    { icon: 'hand', label: 'Nails', countValue: 96, countUnit: 'salons' },
    { icon: 'sparkles', label: 'Beauty studio', countValue: 138, countUnit: 'places' },
    { icon: 'flower', label: 'Spa & wellness', countValue: 62, countUnit: 'places' },
    { icon: 'waves', label: 'Massage', countValue: 54, countUnit: 'places' },
    { icon: 'droplets', label: 'Hair treatments', countValue: 88, countUnit: 'salons' },
    { icon: 'eye', label: 'Lashes & brows', countValue: 73, countUnit: 'studios' },
    { icon: 'stethoscope', label: 'Skin & aesthetics', countValue: 47, countUnit: 'clinics' },
    { icon: 'flask-conical', label: 'Cosmetics', countValue: 31, countUnit: 'shops' },
  ],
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
    { n: '03', icon: 'bell', title: 'Confirmez', body: 'WhatsApp ou e-mail, plus un rappel avant le RDV.' },
  ],
  en: [
    { n: '01', icon: 'search', title: 'Search', body: 'Service, city or area. Slots shown are real.' },
    { n: '02', icon: 'calendar-days', title: 'Choose', body: 'Day and time, straight from the business calendar.' },
    { n: '03', icon: 'bell', title: 'Confirm', body: 'WhatsApp or email, plus a reminder before.' },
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
  const cats = categories[locale]
  return {
    categories: cats.map((category, i) => ({ ...category, image: pexelsLarge(categoryImageIds[i]) })),
    heroSlides: heroCarouselIconsAndImages.map((slide, i) => ({ ...slide, label: cats[i].label })),
    steps: steps[locale],
    proPoints: proPoints[locale],
    kpis: dashboardKpis[locale],
    agenda: dashboardAgenda,
    trust: trust[locale],
    heroStats: heroStats[locale],
  }
}
