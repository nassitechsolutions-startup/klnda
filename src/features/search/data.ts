import { type IconName } from '@/components/Icon'
import { pexelsPhoto } from '@/lib/pexels'
import { nextWeekday, relativeSlot } from './lib/slots'

export type CategoryKey = 'Coiffure' | 'Beauté' | 'Ongles' | 'Barbier'

export interface SearchBusiness {
  id: string
  slug: string
  name: string
  category: CategoryKey
  area: string
  city: string
  lat: number
  lng: number
  distanceKm: number
  nextSlot: Date
  services: string[]
  image: string
}

export interface CategoryOption {
  key: 'all' | CategoryKey
  labelFr: string
  labelEn: string
  icon: IconName
}

export const CATEGORY_OPTIONS: CategoryOption[] = [
  { key: 'all', labelFr: 'Tout', labelEn: 'All', icon: 'layout-grid' },
  { key: 'Coiffure', labelFr: 'Coiffure', labelEn: 'Hair', icon: 'scissors' },
  { key: 'Beauté', labelFr: 'Beauté', labelEn: 'Beauty', icon: 'sparkles' },
  { key: 'Ongles', labelFr: 'Ongles', labelEn: 'Nails', icon: 'hand' },
  { key: 'Barbier', labelFr: 'Barbier', labelEn: 'Barber', icon: 'venetian-mask' },
]

// Douala's real neighborhood layout, ported from the "Search - Tech.dc.html" mockup's own demo
// dataset — same fictional businesses shown in the landing page's popular-businesses carousel
// where they overlap (Salon Éclat, Maison Douala), so clicking through to a booking link is
// consistent across pages. Replace with GET /api/search (klnda-spec.md §11.2) once it exists.
export function getSearchBusinesses(today: Date): SearchBusiness[] {
  return [
    {
      id: '1',
      slug: 'salon-eclat',
      name: 'Salon Éclat',
      category: 'Coiffure',
      area: 'Bonapriso',
      city: 'Douala',
      lat: 4.0281,
      lng: 9.7024,
      distanceKm: 1.2,
      nextSlot: relativeSlot(today, 0, 14, 0),
      services: ['Tresses', 'Défrisage', 'Soin'],
      image: pexelsPhoto(29037344, 600),
    },
    {
      id: '2',
      slug: 'maison-douala',
      name: 'Maison Douala',
      category: 'Coiffure',
      area: 'Akwa',
      city: 'Douala',
      lat: 4.0492,
      lng: 9.7005,
      distanceKm: 2.0,
      nextSlot: relativeSlot(today, 0, 17, 30),
      services: ['Tresses', 'Extensions'],
      image: pexelsPhoto(33664383, 600),
    },
    {
      id: '3',
      slug: 'nkolo-beauty',
      name: 'Nkolo Beauty',
      category: 'Beauté',
      area: 'Bonanjo',
      city: 'Douala',
      lat: 4.0433,
      lng: 9.6885,
      distanceKm: 2.6,
      nextSlot: relativeSlot(today, 1, 9, 30),
      services: ['Soin visage', 'Maquillage'],
      image: pexelsPhoto(10574773, 600),
    },
    {
      id: '4',
      slug: 'chez-marlyse',
      name: 'Chez Marlyse',
      category: 'Ongles',
      area: 'Deido',
      city: 'Douala',
      lat: 4.0631,
      lng: 9.7082,
      distanceKm: 3.4,
      nextSlot: nextWeekday(today, 4, 11, 0),
      services: ['Manucure', 'Pédicure', 'Gel'],
      image: pexelsPhoto(31065905, 600),
    },
    {
      id: '5',
      slug: 'studio-bali',
      name: 'Studio Bali',
      category: 'Barbier',
      area: 'Bali',
      city: 'Douala',
      lat: 4.0412,
      lng: 9.6962,
      distanceKm: 1.8,
      nextSlot: relativeSlot(today, 0, 16, 15),
      services: ['Coupe', 'Barbe', 'Dégradé'],
      image: pexelsPhoto(9222199, 600),
    },
    {
      id: '6',
      slug: 'makepe-glow',
      name: 'Makepe Glow',
      category: 'Beauté',
      area: 'Makepe',
      city: 'Douala',
      lat: 4.0752,
      lng: 9.7503,
      distanceKm: 6.1,
      nextSlot: relativeSlot(today, 1, 15, 0),
      services: ['Soin visage', 'Épilation'],
      image: pexelsPhoto(2520446, 600),
    },
    {
      id: '7',
      slug: 'atelier-nsam',
      name: 'Atelier Nsam',
      category: 'Coiffure',
      area: 'Bonamoussadi',
      city: 'Douala',
      lat: 4.0846,
      lng: 9.7361,
      distanceKm: 7.0,
      nextSlot: nextWeekday(today, 5, 10, 0),
      services: ['Locks', 'Tresses'],
      image: pexelsPhoto(18790491, 600),
    },
    {
      id: '8',
      slug: 'bella-ongles',
      name: 'Bella Ongles',
      category: 'Ongles',
      area: 'Ndogbong',
      city: 'Douala',
      lat: 4.0592,
      lng: 9.7402,
      distanceKm: 5.2,
      nextSlot: nextWeekday(today, 6, 9, 0),
      services: ['Nail art', 'Pose gel'],
      image: pexelsPhoto(10574707, 600),
    },
  ]
}
