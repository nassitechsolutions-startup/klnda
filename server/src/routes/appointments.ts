import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { timeToMinutes } from '../lib/availability.js'
import { isBookable, isSlotStillAvailable, loadActiveService, loadVisibleBusiness } from '../lib/businesses.js'
import { Errors } from '../lib/errors.js'
import { isExclusionViolation } from '../lib/pgErrors.js'
import { requireSessionUser } from '../lib/sessions.js'
import { isValidDateKey, localPartsToUtc, offsetMinutesForTimezone } from '../lib/timezone.js'
import { createAppointmentBodySchema } from '../lib/validation.js'

interface AppointmentRoutesOptions extends FastifyPluginOptions {
  db: Queryable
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
}
