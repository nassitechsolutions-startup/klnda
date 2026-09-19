import { apiFetch } from '@/lib/api'
import type { AppointmentStatus } from '@/lib/appointmentStatus'

export type { AppointmentStatus }
export type AppointmentTab = 'upcoming' | 'confirmed' | 'past' | 'cancelled'

export interface ClientAppointment {
  id: string
  publicRef: string
  status: AppointmentStatus
  startsAt: string
  endsAt: string
  requestedAt: string
  proposedStartsAt: string | null
  service: { name: string; durationMinutes: number; priceXaf: number }
  business: {
    slug: string
    name: string
    area: string
    city: string
    address: string
    phone: string
    logoUrl: string | null
    bannerUrl: string | null
  }
}

export function getMyAppointments(tab: AppointmentTab) {
  return apiFetch<{ appointments: ClientAppointment[] }>(`/api/me/appointments?tab=${tab}`)
}

export function cancelMyAppointment(id: string) {
  return apiFetch<{ id: string; status: AppointmentStatus }>(`/api/appointments/${id}/cancel`, { method: 'POST' })
}

export function acceptProposal(id: string) {
  return apiFetch<{ id: string; status: AppointmentStatus }>(`/api/appointments/${id}/accept-proposal`, { method: 'POST' })
}

export function requestReschedule(id: string) {
  return apiFetch<{ id: string; status: AppointmentStatus }>(`/api/appointments/${id}/reschedule`, { method: 'POST' })
}
