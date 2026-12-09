import type { TemplateKey } from './matrix.js'

/** The statuses of an appointment (migrations/0001, appointment_status). */
export type AppointmentStatus = 'EN_ATTENTE' | 'CONFIRME' | 'MODIFIE' | 'REFUSE' | 'ANNULE' | 'TERMINE' | 'NO_SHOW'

/**
 * While which statuses of its appointment a queued message is still true.
 *
 * A message about an appointment is written for the status the appointment had when it was queued.
 * Most go out at once, but one whose immediate send failed waits for the queue's next run, up to
 * thirty minutes later, and by then the appointment may have moved on. Seen for real: a client
 * booked, the business confirmed, the client cancelled, and the "your request was sent" message,
 * retried, arrived after all three. Checked by the worker just before each send (worker.ts): a
 * message whose appointment has left these statuses is cancelled, never sent, and gets no SMS
 * fallback.
 *
 * One table for the worker and the reminder clean-up job (jobs/runJobs.ts, cancelStaleReminders),
 * so the two cannot disagree on when a reminder is stale.
 */
export const RELEVANT_WHILE = {
  appt_requested_business: ['EN_ATTENTE'],
  appt_requested_client: ['EN_ATTENTE'],
  appt_confirmed_client: ['CONFIRME'],
  appt_proposed_client: ['MODIFIE'],
  appt_declined_client: ['REFUSE'],
  appt_cancelled_business: ['ANNULE'],
  appt_cancelled_client: ['ANNULE'],
  // The statuses POST /api/appointments/:id/reschedule accepts: the request stands while the
  // appointment is still on.
  appt_reschedule_requested: ['EN_ATTENTE', 'CONFIRME', 'MODIFIE'],
  // Reminders are only queued for a confirmed appointment (queueAppointmentReminders), and a
  // reminder of a slot the business has since proposed to move would name the wrong time.
  appt_reminder_24h: ['CONFIRME'],
  appt_reminder_h2: ['CONFIRME'],
} as const satisfies Partial<Record<TemplateKey, readonly AppointmentStatus[]>>

export type AppointmentTemplateKey = keyof typeof RELEVANT_WHILE

export function isAppointmentTemplate(key: string): key is AppointmentTemplateKey {
  return Object.hasOwn(RELEVANT_WHILE, key)
}

/**
 * Whether a message of this template is still true for an appointment in `status`. `null` is an
 * appointment that no longer exists: nothing to tell anyone about, so not relevant.
 */
export function stillRelevant(templateKey: AppointmentTemplateKey, status: string | null): boolean {
  if (status === null) return false
  return (RELEVANT_WHILE[templateKey] as readonly string[]).includes(status)
}
