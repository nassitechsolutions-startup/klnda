import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { timeToMinutes } from '../lib/availability.js'
import { isBookable, isSlotStillAvailable, loadActiveService, loadVisibleBusiness } from '../lib/businesses.js'
import { Errors } from '../lib/errors.js'
import { queueCalendarSync } from '../lib/google/calendarSync.js'
import {
  notifyAppointmentCancelledByClient,
  notifyAppointmentRequested,
  notifyAppointmentRescheduleRequested,
} from '../lib/notifications/appointmentNotices.js'
import { isExclusionViolation } from '../lib/pgErrors.js'
import { requireSessionUser } from '../lib/sessions.js'
import { isValidDateKey, localPartsToUtc, offsetMinutesForTimezone } from '../lib/timezone.js'
import { createAppointmentBodySchema } from '../lib/validation.js'

interface AppointmentRoutesOptions extends FastifyPluginOptions {
  db: Queryable
}

interface OwnedAppointmentRow {
  id: string
  status: string
  starts_at: Date
}

async function loadClientAppointment(db: Queryable, userId: string, appointmentId: string): Promise<OwnedAppointmentRow | undefined> {
  const result = await db.query<OwnedAppointmentRow>('SELECT id, status, starts_at FROM appointments WHERE id = $1 AND client_user_id = $2', [
    appointmentId,
    userId,
  ])
  return result.rows[0]
}

export async function appointmentRoutes(fastify: FastifyInstance, opts: AppointmentRoutesOptions) {
  const { db } = opts

  // spec §7.2: a booking is a *request* (EN_ATTENTE), never auto-confirmed (§17 #1). Requires an
  // authenticated, phone-verified client account — no guest booking, ever (§17 #40, §19).
  fastify.post('/', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireSessionUser(db, request)
    if (user.role !== 'client') throw Errors.forbidden()
    if (user.status === 'banned') throw Errors.accountBanned()
    if (user.status === 'suspended') throw Errors.accountSuspended()

    const body = createAppointmentBodySchema.parse(request.body)

    const business = await loadVisibleBusiness(db, body.businessSlug)
    if (!business || !isBookable(business)) throw Errors.notFound()

    const service = await loadActiveService(db, business.id, body.serviceId)
    if (!service) throw Errors.notFound()

    if (!isValidDateKey(body.date)) throw Errors.validation('date', 'INVALID_DATE')
    if (!/^\d{2}:\d{2}$/.test(body.time)) throw Errors.validation('time', 'INVALID_TIME')

    const offsetMinutes = offsetMinutesForTimezone(business.timezone)
    const startMinutes = timeToMinutes(body.time)

    const available = await isSlotStillAvailable(db, business, service.duration_minutes, body.date, startMinutes, offsetMinutes)
    if (!available) throw Errors.slotTaken()

    const startsAt = localPartsToUtc(body.date, startMinutes, offsetMinutes)
    const endsAt = localPartsToUtc(body.date, startMinutes + service.duration_minutes, offsetMinutes)

    const phoneResult = await db.query<{ phone_e164: string | null }>('SELECT phone_e164 FROM users WHERE id = $1', [user.id])
    const clientPhone = phoneResult.rows[0]?.phone_e164
    if (!clientPhone) throw Errors.validation('phone', 'REQUIRED')

    const refResult = await db.query<{ n: string }>("SELECT nextval('appointments_public_ref_seq') AS n")
    const publicRef = `KLN-${refResult.rows[0]?.n}`

    let appointmentId: string
    try {
      const insertResult = await db.query<{ id: string }>(
        `INSERT INTO appointments (
           public_ref, business_id, client_user_id, service_id, service_name_snapshot,
           duration_minutes, price_xaf, buffer_minutes, client_name_snapshot, client_phone_snapshot,
           status, starts_at, ends_at, source
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'EN_ATTENTE', $11, $12, 'web')
         RETURNING id`,
        [
          publicRef,
          business.id,
          user.id,
          service.id,
          service.name,
          service.duration_minutes,
          service.price_xaf,
          business.buffer_minutes,
          user.fullName,
          clientPhone,
          startsAt,
          endsAt,
        ],
      )
      const row = insertResult.rows[0]
      if (!row) throw new Error('INSERT ... RETURNING returned no row')
      appointmentId = row.id
    } catch (err) {
      // The exclusion constraint is the final guard against a race between the check above and
      // this insert (spec §7.2) — same SLOT_TAKEN error either way.
      if (isExclusionViolation(err, 'appointments_no_overlap')) throw Errors.slotTaken()
      throw err
    }

    await db.query(
      `INSERT INTO appointment_events (appointment_id, actor_type, actor_user_id, from_status, to_status, payload)
       VALUES ($1, 'client', $2, NULL, 'EN_ATTENTE', '{}')`,
      [appointmentId, user.id],
    )

    // §15: the business gets the actionable notice (who, what, when) because it has a decision to
    // make; the client gets an acknowledgement so the wait is explained rather than worrying.
    await notifyAppointmentRequested(db, appointmentId, request.log)

    // What this action queued goes out now, before the answer (worker.ts deliverNow).

    await request.sendQueuedMessages()

    reply.code(201).send({
      id: appointmentId,
      publicRef,
      status: 'EN_ATTENTE',
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      service: { id: service.id, name: service.name, durationMinutes: service.duration_minutes, priceXaf: service.price_xaf },
      business: { slug: business.slug, name: business.legal_name },
    })
  })

  // spec §7.1/§7.6: EN_ATTENTE and MODIFIE cancel anytime (this is also how a client declines a
  // proposed slot — there's no separate decline endpoint), CONFIRME only ≥24h before starts_at.
  fastify.post('/:id/cancel', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await requireSessionUser(db, request)
    if (user.role !== 'client') throw Errors.forbidden()
    const appointment = await loadClientAppointment(db, user.id, request.params.id)
    if (!appointment) throw Errors.notFound()

    if (appointment.status === 'CONFIRME') {
      const hoursLeft = (appointment.starts_at.getTime() - Date.now()) / 3_600_000
      if (hoursLeft < 24) throw Errors.cancelWindowClosed()
    } else if (appointment.status !== 'EN_ATTENTE' && appointment.status !== 'MODIFIE') {
      throw Errors.invalidTransition()
    }

    await db.query("UPDATE appointments SET status = 'ANNULE', cancelled_at = now(), cancelled_by = 'client' WHERE id = $1", [appointment.id])
    // §8.5: the event leaves the owner's Google Calendar (a queued row; Google is never called here).
    await queueCalendarSync(db, appointment.id, request.log)
    await db.query(
      `INSERT INTO appointment_events (appointment_id, actor_type, actor_user_id, from_status, to_status, payload)
       VALUES ($1, 'client', $2, $3, 'ANNULE', '{}')`,
      [appointment.id, user.id, appointment.status],
    )

    // §15: the business learns its slot is free again. Queued before the reminders are cancelled
    // below so the two cannot interleave into "reminder sent for a cancelled appointment".
    await notifyAppointmentCancelledByClient(db, appointment.id, request.log)

    // What this action queued goes out now, before the answer (worker.ts deliverNow).

    await request.sendQueuedMessages()

    reply.send({ id: appointment.id, status: 'ANNULE' })
  })

  // spec §7.1: the only client-side transition out of MODIFIE besides cancelling — accepts the
  // slot the business already proposed and is already holding.
  fastify.post('/:id/accept-proposal', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await requireSessionUser(db, request)
    if (user.role !== 'client') throw Errors.forbidden()
    const appointment = await loadClientAppointment(db, user.id, request.params.id)
    if (!appointment) throw Errors.notFound()
    if (appointment.status !== 'MODIFIE') throw Errors.invalidTransition()

    await db.query("UPDATE appointments SET status = 'CONFIRME', client_response_at = now() WHERE id = $1", [appointment.id])
    await queueCalendarSync(db, appointment.id, request.log)
    await db.query(
      `INSERT INTO appointment_events (appointment_id, actor_type, actor_user_id, from_status, to_status, payload)
       VALUES ($1, 'client', $2, 'MODIFIE', 'CONFIRME', '{}')`,
      [appointment.id, user.id],
    )
    reply.send({ id: appointment.id, status: 'CONFIRME' })
  })

  // spec §7.6: "toujours possible" in these three statuses — this only records the request and
  // notifies the business (§15); it's not itself a status transition, the business still has to
  // act on it (e.g. via the existing "propose" flow) the same way any other request is handled.
  fastify.post('/:id/reschedule', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await requireSessionUser(db, request)
    if (user.role !== 'client') throw Errors.forbidden()
    const appointment = await loadClientAppointment(db, user.id, request.params.id)
    if (!appointment) throw Errors.notFound()
    if (appointment.status !== 'EN_ATTENTE' && appointment.status !== 'CONFIRME' && appointment.status !== 'MODIFIE') {
      throw Errors.invalidTransition()
    }

    await db.query('UPDATE appointments SET reschedule_requested_at = now() WHERE id = $1', [appointment.id])
    await db.query(
      `INSERT INTO appointment_events (appointment_id, actor_type, actor_user_id, from_status, to_status, payload)
       VALUES ($1, 'client', $2, NULL, NULL, '{"kind":"reschedule_requested"}')`,
      [appointment.id, user.id],
    )

    // §15: this endpoint changes no status, so the notice is the entire point of it — without it
    // the request is recorded and nobody ever hears about it.
    await notifyAppointmentRescheduleRequested(db, appointment.id, request.log)

    // What this action queued goes out now, before the answer (worker.ts deliverNow).

    await request.sendQueuedMessages()

    reply.send({ id: appointment.id, status: appointment.status })
  })
}
