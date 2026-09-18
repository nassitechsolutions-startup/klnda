import type { AppointmentStatus } from './proApi'

// Colors mirror the reference mockup's ST map exactly — one badge look per status, reused
// anywhere an appointment status is shown (pro requests now, client "Mes rendez-vous" later).
const STATUS_CLASSES: Record<AppointmentStatus, string> = {
  EN_ATTENTE: 'bg-amber-100 text-amber-700',
  CONFIRME: 'bg-status-success-bg text-status-success-fg',
  MODIFIE: 'bg-status-info-bg text-status-info-fg',
  REFUSE: 'bg-status-danger-bg text-status-danger-fg',
  ANNULE: 'bg-grey-100 text-grey-700',
  TERMINE: 'bg-grey-100 text-grey-700',
  NO_SHOW: 'bg-violet-100 text-violet-700',
}

export function appointmentStatusClassName(status: AppointmentStatus): string {
  return STATUS_CLASSES[status]
}
