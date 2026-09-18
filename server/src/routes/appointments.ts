import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { fitsAt, timeToMinutes, type BookedInterval } from '../lib/availability.js'
import { isBookable, loadActiveService, loadVisibleBusiness, type BusinessRow } from '../lib/businesses.js'
import { Errors } from '../lib/errors.js'
import { isExclusionViolation } from '../lib/pgErrors.js'
import { requireSessionUser } from '../lib/sessions.js'
import { isValidDateKey, localPartsToUtc, offsetMinutesForTimezone, weekdayMondayFirst } from '../lib/timezone.js'
import { createAppointmentBodySchema } from '../lib/validation.js'

interface AppointmentRoutesOptions extends FastifyPluginOptions {
  db: Queryable
}

// Re-validates the exact slot the client picked against live data (spec §7.2: "Le serveur doit
// revalider la disponibilité au moment de l'insertion") — a much narrower query than the public
// grid endpoint, which needs a whole date range; this only ever needs one day.
async function isSlotStillAvailable(
  db: Queryable,
  business: BusinessRow,
  service: { duration_minutes: number },
  dateKey: string,
  startMinutes: number,
  offsetMinutes: number,
): Promise<boolean> {
  const weekday = weekdayMondayFirst(dateKey)
  const hoursResult = await db.query<{ is_closed: boolean; opens_at: string | null; closes_at: string | null }>(
    'SELECT is_closed, opens_at, closes_at FROM business_hours WHERE business_id = $1 AND weekday = $2',
    [business.id, weekday],
  )
  const hours = hoursResult.rows[0]
  if (!hours || hours.is_closed || !hours.opens_at || !hours.closes_at) return false

  const closureResult = await db.query(
    'SELECT 1 FROM business_closures WHERE business_id = $1 AND starts_on <= $2 AND ends_on >= $2 LIMIT 1',
    [business.id, dateKey],
  )
  if (closureResult.rows.length > 0) return false

  const dayStart = localPartsToUtc(dateKey, 0, offsetMinutes)
  const dayEnd = localPartsToUtc(dateKey, 24 * 60, offsetMinutes)
  const [appointmentsResult, busyBlocksResult] = await Promise.all([
    db.query<{ starts_at: Date; ends_at: Date }>(
      `SELECT starts_at, ends_at FROM appointments
       WHERE business_id = $1 AND status IN ('EN_ATTENTE','CONFIRME','MODIFIE') AND starts_at < $3 AND ends_at > $2`,
      [business.id, dayStart, dayEnd],
    ),
    db.query<{ starts_at: Date; ends_at: Date }>(
      `SELECT cbb.starts_at, cbb.ends_at FROM calendar_busy_blocks cbb
       JOIN calendar_integrations ci ON ci.id = cbb.integration_id
       WHERE cbb.business_id = $1 AND ci.status = 'on' AND cbb.starts_at < $3 AND cbb.ends_at > $2`,
      [business.id, dayStart, dayEnd],
    ),
  ])
  const booked: BookedInterval[] = [...appointmentsResult.rows, ...busyBlocksResult.rows].map((row) => ({
    startMinutes: Math.round((row.starts_at.getTime() - dayStart.getTime()) / 60_000),
    durationMinutes: Math.round((row.ends_at.getTime() - row.starts_at.getTime()) / 60_000),
  }))

  return fitsAt(
    startMinutes,
    service.duration_minutes,
    timeToMinutes(hours.opens_at),
    timeToMinutes(hours.closes_at),
    timeToMinutes(business.lunch_start),
    timeToMinutes(business.lunch_end),
    business.buffer_minutes,
    booked,
  )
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

    const available = await isSlotStillAvailable(db, business, service, body.date, startMinutes, offsetMinutes)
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
