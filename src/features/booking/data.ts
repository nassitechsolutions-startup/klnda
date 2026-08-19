export interface BookingService {
  id: string
  name: string
  durationMinutes: number
  priceFcfa: number | null
  description: string
  accentClassName: string
}

export interface BookableBusiness {
  slug: string
  name: string
  address: string
  timezone: string
  services: BookingService[]
}

// Standalone mock catalog for the public booking-page UI — mirrors the "Salon Éclat" entry
// already shown in the landing page's popular-businesses carousel (src/features/landing/data.ts).
// Replace with a GET /api/businesses/:slug call (klnda-spec.md §16) once the backend lands.
const BUSINESSES: BookableBusiness[] = [
  {
    slug: 'salon-eclat',
    name: 'Salon Éclat',
    address: 'Rue de Bonapriso, Douala',
    timezone: 'Africa/Douala',
    services: [
      {
        id: 'diagnostic',
        name: 'Diagnostic capillaire',
        durationMinutes: 30,
        priceFcfa: null,
        description: 'Échange rapide, aucune préparation nécessaire.',
        accentClassName: 'bg-blue-500',
      },
      {
        id: 'coloration',
        name: 'Coloration & brushing',
        durationMinutes: 45,
        priceFcfa: 15000,
        description: 'Application, temps de pose, brushing inclus.',
        accentClassName: 'bg-rose-500',
      },
      {
        id: 'coupe',
        name: 'Coupe & coiffage',
        durationMinutes: 60,
        priceFcfa: 20000,
        description: 'Lavage, coupe, mise en forme. Acompte de 5 000 FCFA.',
        accentClassName: 'bg-coral-500',
      },
    ],
  },
]

export function getBusinessBySlug(slug: string): BookableBusiness | undefined {
  return BUSINESSES.find((business) => business.slug === slug)
}
