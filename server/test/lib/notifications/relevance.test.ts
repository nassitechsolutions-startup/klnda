import { describe, expect, it } from 'vitest'
import { NOTIFICATION_MATRIX } from '../../../src/lib/notifications/matrix.js'
import { isAppointmentTemplate, RELEVANT_WHILE, stillRelevant } from '../../../src/lib/notifications/relevance.js'
import { deliverNow, type WorkerDeps } from '../../../src/lib/notifications/worker.js'
import { createTestBusiness, createVerifiedClientSession, unique } from '../../helpers/fixtures.js'
import { buildTestApp } from '../../helpers/testApp.js'
import { testDb } from '../../helpers/testDb.js'

describe('RELEVANT_WHILE', () => {
  // A new appointment message without an entry would be sent whatever became of its appointment:
  // the very bug this table exists to prevent.
  it('covers every appointment message of the matrix', () => {
    const appointmentKeys = Object.keys(NOTIFICATION_MATRIX).filter((key) => key.startsWith('appt_'))
    expect(appointmentKeys.length).toBeGreaterThan(0)
    for (const key of appointmentKeys) expect(isAppointmentTemplate(key), key).toBe(true)
  })

  it('names only templates the matrix knows', () => {
    for (const key of Object.keys(RELEVANT_WHILE)) expect(Object.hasOwn(NOTIFICATION_MATRIX, key), key).toBe(true)
  })
})

describe('stillRelevant', () => {
  it('keeps "request sent" only while the request is pending', () => {
    expect(stillRelevant('appt_requested_client', 'EN_ATTENTE')).toBe(true)
    expect(stillRelevant('appt_requested_client', 'CONFIRME')).toBe(false)
    expect(stillRelevant('appt_requested_client', 'ANNULE')).toBe(false)
  })

  it('keeps a confirmation only while the appointment is confirmed', () => {
    expect(stillRelevant('appt_confirmed_client', 'CONFIRME')).toBe(true)
    expect(stillRelevant('appt_confirmed_client', 'ANNULE')).toBe(false)
  })

  it('drops a reminder once the business proposes another slot', () => {
    expect(stillRelevant('appt_reminder_24h', 'CONFIRME')).toBe(true)
    expect(stillRelevant('appt_reminder_24h', 'MODIFIE')).toBe(false)
  })

  it('keeps a cancellation notice once cancelled', () => {
    expect(stillRelevant('appt_cancelled_business', 'ANNULE')).toBe(true)
  })

  it('treats an appointment that no longer exists as nothing to tell', () => {
    expect(stillRelevant('appt_cancelled_client', null)).toBe(false)
  })
})

// The case seen for real (2026-12-09): a client booked, the business confirmed, the client cancelled,
// and the "request sent" message, retried by the queue, arrived after all three.
describe('a queued appointment message, against a real database', () => {
  async function anAppointment(status: string) {
    const { app } = buildTestApp()
    const business = await createTestBusiness({ kycStatus: 'VALIDE' })
    const client = await createVerifiedClientSession(app)
    const startsAt = new Date(Date.now() + 48 * 3_600_000)
    const result = await testDb().query<{ id: string }>(
      `INSERT INTO appointments (
         public_ref, business_id, client_user_id, service_id, service_name_snapshot,
         duration_minutes, price_xaf, buffer_minutes, client_name_snapshot, client_phone_snapshot,
         status, starts_at, ends_at
       )
       VALUES ($1, $2, $3, $4, 'Coupe', 30, 5000, 10, 'Client Test', '+237655001001', $5, $6, $6::timestamptz + interval '30 minutes')
       RETURNING id`,
      [`KLN-${unique()}`, business.businessId, client.id, business.serviceId, status, startsAt],
    )
    return { appointmentId: result.rows[0]!.id, businessId: business.businessId, clientId: client.id }
  }

  async function queued(appointment: { appointmentId: string; businessId: string; clientId: string }, templateKey: string, channel: 'whatsapp' | 'sms') {
    const result = await testDb().query<{ id: string }>(
      `INSERT INTO notifications (channel, template_key, recipient_user_id, to_address, appointment_id, business_id, payload, idempotency_key)
       VALUES ($1, $2, $3, '+237655001001', $4, $5, $6, $7)
       RETURNING id`,
      [channel, templateKey, appointment.clientId, appointment.appointmentId, appointment.businessId, JSON.stringify({ smsText: 'klnda : demande envoyée.' }), `test:${unique()}:${channel}`],
    )
    return result.rows[0]!.id
  }

  async function rowOf(id: string) {
    return (await testDb().query<{ status: string; error: string | null }>('SELECT status, error FROM notifications WHERE id = $1', [id])).rows[0]!
  }

  function providers() {
    const sent: unknown[] = []
    const deps: WorkerDeps = {
      db: testDb(),
      zindua: { send: async (request: unknown) => (sent.push(request), { logId: 'z1' }) } as unknown as WorkerDeps['zindua'],
      sms: { send: async (request: unknown) => (sent.push(request), { requestId: 's1' }) } as unknown as WorkerDeps['sms'],
      email: {} as WorkerDeps['email'],
      pacingMs: 0,
    }
    return { deps, sent }
  }

  it('is not sent once the appointment was cancelled, and is cancelled instead', async () => {
    const appointment = await anAppointment('EN_ATTENTE')
    const id = await queued(appointment, 'appt_requested_client', 'whatsapp')
    await testDb().query(`UPDATE appointments SET status = 'ANNULE' WHERE id = $1`, [appointment.appointmentId])
    const { deps, sent } = providers()

    const result = await deliverNow(deps, [id])

    expect(sent).toHaveLength(0)
    expect(result).toMatchObject({ sent: 0, outdated: 1 })
    expect(await rowOf(id)).toEqual({ status: 'cancelled', error: 'outdated: appointment is ANNULE' })
    // No SMS fallback was queued for it.
    const fallbacks = await testDb().query('SELECT 1 FROM notifications WHERE fallback_of = $1', [id])
    expect(fallbacks.rowCount).toBe(0)
  })

  it('is not sent as an SMS fallback either', async () => {
    const appointment = await anAppointment('CONFIRME')
    const id = await queued(appointment, 'appt_requested_client', 'sms')
    const { deps, sent } = providers()

    await deliverNow(deps, [id])

    expect(sent).toHaveLength(0)
    expect((await rowOf(id)).status).toBe('cancelled')
  })

  it('is sent while it is still true', async () => {
    const appointment = await anAppointment('EN_ATTENTE')
    const id = await queued(appointment, 'appt_requested_client', 'whatsapp')
    const { deps, sent } = providers()

    const result = await deliverNow(deps, [id])

    expect(sent).toHaveLength(1)
    expect(result).toMatchObject({ sent: 1 })
    expect((await rowOf(id)).status).toBe('sent')
  })
})
