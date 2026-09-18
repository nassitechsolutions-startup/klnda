import { apiFetch } from '@/lib/api'

export type AppointmentStatus = 'EN_ATTENTE' | 'CONFIRME' | 'MODIFIE' | 'REFUSE' | 'ANNULE' | 'TERMINE' | 'NO_SHOW'

export interface ProAppointment {
  id: string
  publicRef: string
  status: AppointmentStatus
  startsAt: string
  endsAt: string
  requestedAt: string
  decidedAt: string | null
  declineReason: string | null
  proposedStartsAt: string | null
  service: { name: string; durationMinutes: number; priceXaf: number; bufferMinutes: number }
  client: { name: string; phone: string }
}

export function getRequests(tab: 'pending' | 'history') {
  return apiFetch<{ appointments: ProAppointment[] }>(`/api/pro/requests?tab=${tab}`)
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

export function getProAvailability(params: { durationMinutes: number; from: string; days: number }) {
  const query = new URLSearchParams({
    durationMinutes: String(params.durationMinutes),
    from: params.from,
    days: String(params.days),
  })
  return apiFetch<{ timezone: string; days: AvailabilityDay[] }>(`/api/pro/availability?${query}`)
}

export function confirmAppointment(id: string) {
  return apiFetch<{ id: string; status: AppointmentStatus }>(`/api/pro/appointments/${id}/confirm`, { method: 'POST' })
}

export function declineAppointment(id: string, reason: string) {
  return apiFetch<{ id: string; status: AppointmentStatus }>(`/api/pro/appointments/${id}/decline`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  })
}

export function proposeAppointment(id: string, body: { date: string; time: string }) {
  return apiFetch<{ id: string; status: AppointmentStatus; startsAt: string; endsAt: string }>(`/api/pro/appointments/${id}/propose`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export interface ProService {
  id: string
  name: string
  description: string | null
  durationMinutes: number
  priceXaf: number
  bookingCount: number
}

export interface ServiceInput {
  name: string
  description?: string
  durationMinutes: number
  priceXaf: number
}

export function getServices() {
  return apiFetch<{ services: ProService[] }>('/api/pro/services')
}

export function createService(body: ServiceInput) {
  return apiFetch<{ id: string }>('/api/pro/services', { method: 'POST', body: JSON.stringify(body) })
}

export function updateService(id: string, body: ServiceInput) {
  return apiFetch<{ id: string }>(`/api/pro/services/${id}`, { method: 'PUT', body: JSON.stringify(body) })
}

export function deleteService(id: string) {
  return apiFetch<null>(`/api/pro/services/${id}`, { method: 'DELETE' })
}
