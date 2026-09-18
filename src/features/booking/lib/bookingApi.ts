import { apiFetch } from '@/lib/api'

export interface BusinessCategory {
  slug: string
  nameFr: string
  nameEn: string
  icon: string
}

export interface BusinessService {
  id: string
  name: string
  description: string | null
  durationMinutes: number
  priceXaf: number
}

export interface BusinessProfile {
  slug: string
  name: string
  about: string | null
  address: string
  area: string
  city: string
  phone: string
  email: string
  logoUrl: string | null
  bannerUrl: string | null
  amenities: string[]
  timezone: string
  bookable: boolean
  category: BusinessCategory
  services: BusinessService[]
}

export function getBusinessProfile(slug: string) {
  return apiFetch<BusinessProfile>(`/api/businesses/${slug}`)
}

export interface AvailabilitySlot {
  time: string
  available: boolean
}

export interface AvailabilityDay {
  date: string
  weekday: number
  isClosed: boolean
  closureReason: string | null
  freeCount: number
  slots: AvailabilitySlot[]
}

export interface Availability {
  timezone: string
  service: { id: string; durationMinutes: number; bufferMinutes: number }
  bookable: boolean
  days: AvailabilityDay[]
}

export function getAvailability(slug: string, params: { serviceId: string; from: string; days: number }) {
  const query = new URLSearchParams({ service_id: params.serviceId, from: params.from, days: String(params.days) })
  return apiFetch<Availability>(`/api/businesses/${slug}/availability?${query}`)
}

export interface CreatedAppointment {
  id: string
  publicRef: string
  status: 'EN_ATTENTE'
  startsAt: string
  endsAt: string
  service: { id: string; name: string; durationMinutes: number; priceXaf: number }
  business: { slug: string; name: string }
}

export function createAppointment(body: { businessSlug: string; serviceId: string; date: string; time: string }) {
  return apiFetch<CreatedAppointment>('/api/appointments', { method: 'POST', body: JSON.stringify(body) })
}
