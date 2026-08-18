// Seed content for the landing page, mirrors the demo dataset in the reference mockup
// (docs/klnda-spec.md §20: "utilisez-les comme seed de développement"). Once the search
// API exists (roadmap Phase 3), categories/businesses come from the backend instead.

export interface Category {
  icon: string
  label: string
  count: string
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

type Locale = 'fr' | 'en'

const pexels = (id: number) =>
  `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=900`

const categories: Record<Locale, Category[]> = {
  fr: [
    { icon: 'scissors', label: 'Coiffure', count: '214 salons' },
    { icon: 'venetian-mask', label: 'Barbier', count: '121 salons' },
    { icon: 'hand', label: 'Ongles', count: '96 salons' },
    { icon: 'sparkles', label: 'Institut de beauté', count: '138 lieux' },
    { icon: 'flower', label: 'Spa & bien-être', count: '62 lieux' },
    { icon: 'waves', label: 'Massage', count: '54 lieux' },
    { icon: 'droplets', label: 'Soins capillaires', count: '88 salons' },
    { icon: 'eye', label: 'Cils & sourcils', count: '73 studios' },
    { icon: 'stethoscope', label: 'Dermo-esthétique', count: '47 cliniques' },
    { icon: 'flask-conical', label: 'Cosmétique', count: '31 boutiques' },
  ],
  en: [
    { icon: 'scissors', label: 'Hair', count: '214 salons' },
    { icon: 'venetian-mask', label: 'Barber', count: '121 shops' },
    { icon: 'hand', label: 'Nails', count: '96 salons' },
    { icon: 'sparkles', label: 'Beauty studio', count: '138 places' },
    { icon: 'flower', label: 'Spa & wellness', count: '62 places' },
    { icon: 'waves', label: 'Massage', count: '54 places' },
    { icon: 'droplets', label: 'Hair treatments', count: '88 salons' },
    { icon: 'eye', label: 'Lashes & brows', count: '73 studios' },
    { icon: 'stethoscope', label: 'Skin & aesthetics', count: '47 clinics' },
    { icon: 'flask-conical', label: 'Cosmetics', count: '31 shops' },
  ],
}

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

export function getLandingData(locale: Locale) {
  return {
    categories: categories[locale],
    steps: steps[locale],
    proPoints: proPoints[locale],
    trust: trust[locale],
    businesses: businesses[locale],
  }
}
