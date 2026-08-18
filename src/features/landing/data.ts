// Seed content for the landing page, mirrors the demo dataset in the reference mockup
// (docs/klnda-spec.md §20: "utilisez-les comme seed de développement"). Once the search
// API exists (roadmap Phase 3), categories/businesses come from the backend instead.

export interface Category {
  icon: string
  label: string
  count: string
  /** Hue (0-360) driving the per-category oklch accent/tile/wash/glow, matching the mockup. */
  hue: number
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

export interface Business {
  name: string
  category: string
  city: string
  slot: string
  image: string
}

export interface HeroStat {
  /** Numeric target for a count-up stat, or a plain string for a static one (e.g. "2 min"). */
  target?: number
  suffix?: string
  value?: string
  label: string
}

type Locale = 'fr' | 'en'

export const pexels = (id: number) =>
  `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=900`

const pexelsLarge = (id: number) =>
  `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=1000`

const categories: Record<Locale, Category[]> = {
  fr: [
    { icon: 'scissors', label: 'Coiffure', count: '214 salons', hue: 8 },
    { icon: 'venetian-mask', label: 'Barbier', count: '121 salons', hue: 32 },
    { icon: 'hand', label: 'Ongles', count: '96 salons', hue: 348 },
    { icon: 'sparkles', label: 'Institut de beauté', count: '138 lieux', hue: 322 },
    { icon: 'flower', label: 'Spa & bien-être', count: '62 lieux', hue: 296 },
    { icon: 'waves', label: 'Massage', count: '54 lieux', hue: 248 },
    { icon: 'droplets', label: 'Soins capillaires', count: '88 salons', hue: 212 },
    { icon: 'eye', label: 'Cils & sourcils', count: '73 studios', hue: 178 },
    { icon: 'stethoscope', label: 'Dermo-esthétique', count: '47 cliniques', hue: 146 },
    { icon: 'flask-conical', label: 'Cosmétique', count: '31 boutiques', hue: 64 },
  ],
  en: [
    { icon: 'scissors', label: 'Hair', count: '214 salons', hue: 8 },
    { icon: 'venetian-mask', label: 'Barber', count: '121 shops', hue: 32 },
    { icon: 'hand', label: 'Nails', count: '96 salons', hue: 348 },
    { icon: 'sparkles', label: 'Beauty studio', count: '138 places', hue: 322 },
    { icon: 'flower', label: 'Spa & wellness', count: '62 places', hue: 296 },
    { icon: 'waves', label: 'Massage', count: '54 places', hue: 248 },
    { icon: 'droplets', label: 'Hair treatments', count: '88 salons', hue: 212 },
    { icon: 'eye', label: 'Lashes & brows', count: '73 studios', hue: 178 },
    { icon: 'stethoscope', label: 'Skin & aesthetics', count: '47 clinics', hue: 146 },
    { icon: 'flask-conical', label: 'Cosmetics', count: '31 shops', hue: 64 },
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
    { n: '03', icon: 'bell', title: 'Confirmez', body: 'SMS, WhatsApp ou email, plus un rappel avant le RDV.' },
  ],
  en: [
    { n: '01', icon: 'search', title: 'Search', body: 'Service, city or area. Slots shown are real.' },
    { n: '02', icon: 'calendar-days', title: 'Choose', body: 'Day and time, straight from the business calendar.' },
    { n: '03', icon: 'bell', title: 'Confirm', body: 'SMS, WhatsApp or email, plus a reminder before.' },
  ],
}

/** Fixed hue per step index (not per-locale), matching the mockup's `[8, 344, 34]`. */
export const stepHues = [8, 344, 34]

const proPoints: Record<Locale, ProPoint[]> = {
  fr: [
    { icon: 'calendar-days', text: 'Agenda jour et semaine en temps réel' },
    { icon: 'bell', text: 'Rappels SMS et WhatsApp automatiques' },
    { icon: 'users', text: 'Nouveaux clients depuis la place de marché' },
  ],
  en: [
    { icon: 'calendar-days', text: 'Real-time day and week agenda' },
    { icon: 'bell', text: 'Automatic SMS and WhatsApp reminders' },
    { icon: 'users', text: 'New clients from the marketplace' },
  ],
}

const kpis: Record<Locale, { label: string; value: string }[]> = {
  fr: [
    { label: 'Cette semaine', value: '128' },
    { label: 'No-shows', value: '−31%' },
    { label: 'Remplissage', value: '82%' },
  ],
  en: [
    { label: 'This week', value: '128' },
    { label: 'No-shows', value: '−31%' },
    { label: 'Fill rate', value: '82%' },
  ],
}

// Demo agenda rows for the dashboard mock — kept in French in both locales, matching the
// mockup (client names/services aren't translated there either).
const agenda = [
  { time: '09:00', name: 'Aïcha N.', service: 'Tresses · 120 min' },
  { time: '11:30', name: 'Serge M.', service: 'Coupe · 30 min' },
  { time: '14:00', name: 'Laure T.', service: 'Manucure · 45 min' },
  { time: '16:15', name: 'Ngo B.', service: 'Soin visage · 60 min' },
]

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

const businesses: Record<Locale, Business[]> = {
  fr: [
    { name: 'Salon Éclat', category: 'Coiffure', city: 'Douala · Bonapriso', slot: 'Auj. 15:00', image: pexels(3065171) },
    { name: 'Nkolo Beauty', category: 'Institut', city: 'Yaoundé · Bastos', slot: 'Demain 09:30', image: pexels(3985360) },
    { name: 'Maison Douala', category: 'Tresses', city: 'Douala · Akwa', slot: 'Auj. 17:30', image: pexels(33664383) },
    { name: 'Chez Marlyse', category: 'Ongles', city: 'Yaoundé · Mvan', slot: 'Jeu. 11:00', image: pexels(887352) },
    { name: 'Atelier Bassa', category: 'Barbier', city: 'Douala · Bassa', slot: 'Auj. 18:00', image: pexels(1570807) },
    { name: 'Villa Sérénité', category: 'Spa', city: 'Douala · Bonanjo', slot: 'Demain 11:00', image: pexels(6663368) },
    { name: 'Kribi Lounge', category: 'Massage', city: 'Kribi · Centre', slot: 'Ven. 16:30', image: pexels(3757942) },
    { name: 'Studio Regard', category: 'Cils', city: 'Yaoundé · Nlongkak', slot: 'Auj. 14:00', image: pexels(2035214) },
    { name: 'Clinique Peau Nette', category: 'Dermo', city: 'Douala · Bonapriso', slot: 'Lun. 10:00', image: pexels(5069432) },
    { name: 'Baobab Cosmétiques', category: 'Cosmétique', city: 'Yaoundé · Mvog-Ada', slot: 'Demain 15:30', image: pexels(6621462) },
  ],
  en: [
    { name: 'Salon Éclat', category: 'Hair', city: 'Douala · Bonapriso', slot: 'Today 15:00', image: pexels(3065171) },
    { name: 'Nkolo Beauty', category: 'Beauty', city: 'Yaoundé · Bastos', slot: 'Tmrw 09:30', image: pexels(3985360) },
    { name: 'Maison Douala', category: 'Braids', city: 'Douala · Akwa', slot: 'Today 17:30', image: pexels(33664383) },
    { name: 'Chez Marlyse', category: 'Nails', city: 'Yaoundé · Mvan', slot: 'Thu 11:00', image: pexels(887352) },
    { name: 'Atelier Bassa', category: 'Barber', city: 'Douala · Bassa', slot: 'Today 18:00', image: pexels(1570807) },
    { name: 'Villa Sérénité', category: 'Spa', city: 'Douala · Bonanjo', slot: 'Tmrw 11:00', image: pexels(6663368) },
    { name: 'Kribi Lounge', category: 'Massage', city: 'Kribi · Centre', slot: 'Fri 16:30', image: pexels(3757942) },
    { name: 'Studio Regard', category: 'Lashes', city: 'Yaoundé · Nlongkak', slot: 'Today 14:00', image: pexels(2035214) },
    { name: 'Clinique Peau Nette', category: 'Skin', city: 'Douala · Bonapriso', slot: 'Mon 10:00', image: pexels(5069432) },
    { name: 'Baobab Cosmétiques', category: 'Cosmetics', city: 'Yaoundé · Mvog-Ada', slot: 'Tmrw 15:30', image: pexels(6621462) },
  ],
}

const heroStats: Record<Locale, HeroStat[]> = {
  fr: [
    { target: 680, suffix: '+', label: 'entreprises' },
    { target: 31, suffix: '%', label: 'no-shows en moins' },
    { value: '2 min', label: 'pour réserver' },
  ],
  en: [
    { target: 680, suffix: '+', label: 'businesses' },
    { target: 31, suffix: '%', label: 'fewer no-shows' },
    { value: '2 min', label: 'to book' },
  ],
}

/** Fixed demo time slots for the hero's floating slots card; index 3 (14:00) is "selected". */
export const heroSlots = ['09:00', '10:30', '12:00', '14:00', '15:30', '17:00']
export const heroSelectedSlotIndex = 3

export function getLandingData(locale: Locale) {
  const cats = categories[locale]
  return {
    categories: cats,
    heroSlides: heroCarouselIconsAndImages.map((slide, i) => ({ ...slide, label: cats[i].label })),
    steps: steps[locale],
    proPoints: proPoints[locale],
    kpis: kpis[locale],
    agenda,
    trust: trust[locale],
    businesses: businesses[locale],
    heroStats: heroStats[locale],
  }
}
