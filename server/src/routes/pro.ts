import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { timeToMinutes } from '../lib/availability.js'
import { computeAvailabilityDays, isSlotStillAvailable, isWritable, loadOwnedBusiness, type BusinessRow } from '../lib/businesses.js'
import { Errors } from '../lib/errors.js'
import { isExclusionViolation } from '../lib/pgErrors.js'
import { requireSessionUser, type SessionUser } from '../lib/sessions.js'
import { isValidDateKey, localPartsToUtc, offsetMinutesForTimezone, todayDateKey } from '../lib/timezone.js'
import { declineAppointmentBodySchema, proposeAppointmentBodySchema, upsertServiceBodySchema } from '../lib/validation.js'

const DEFAULT_AVAILABILITY_DAYS = 5
const MAX_AVAILABILITY_DAYS = 31

interface ProRoutesOptions extends FastifyPluginOptions {
  db: Queryable
}

interface AppointmentRow {
  id: string
  public_ref: string
  status: string
  starts_at: Date
  ends_at: Date
  requested_at: Date
  decided_at: Date | null
  decline_reason: string | null
  proposed_starts_at: Date | null
  service_name_snapshot: string
  duration_minutes: number
  price_xaf: number
  buffer_minutes: number
  client_name_snapshot: string
  client_phone_snapshot: string
}

function serializeAppointment(row: AppointmentRow) {
  return {
    id: row.id,
    publicRef: row.public_ref,
    status: row.status,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at.toISOString(),
    requestedAt: row.requested_at.toISOString(),
    decidedAt: row.decided_at?.toISOString() ?? null,
    declineReason: row.decline_reason,
    proposedStartsAt: row.proposed_starts_at?.toISOString() ?? null,
    service: { name: row.service_name_snapshot, durationMinutes: row.duration_minutes, priceXaf: row.price_xaf, bufferMinutes: row.buffer_minutes },
    client: { name: row.client_name_snapshot, phone: row.client_phone_snapshot },
  }
}

export async function proRoutes(fastify: FastifyInstance, opts: ProRoutesOptions) {
  const { db } = opts

  // spec §16: "Toutes les routes /api/pro/* vérifient : utilisateur business_owner, propriétaire
  // de l'entreprise, entreprise non bannie" — a banned business has no espace pro at all (§9.7),
  // which loadOwnedBusiness already encodes (banned_at IS NULL).
  async function requirePro(request: FastifyRequest): Promise<{ user: SessionUser; business: BusinessRow }> {
    const user = await requireSessionUser(db, request)
    if (user.role !== 'business_owner') throw Errors.forbidden()
    const business = await loadOwnedBusiness(db, user.id)
    if (!business) throw Errors.notFound()
    return { user, business }
  }

  // "... et écriture refusée si subscription.status = 'COUPE'" (§16) — SUSPENDU is the same
  // read-only case from the espace pro side (§9.7's truth table).
  function requireWritable(business: BusinessRow) {
    if (!isWritable(business)) throw Errors.readOnly()
  }

  // spec §8.1: name is the one field the mockup calls out with its own error ("Donnez un nom au
  // service."); duration/price just need to stay inside the services table's own CHECK ranges
  // (5-600 min, >= 0 FCFA) so a bad value gets a normal 400 instead of a raw constraint error.
  function validateServiceBody(body: { name: string; durationMinutes: number; priceXaf: number }) {
    if (!body.name.trim()) throw Errors.validation('name', 'REQUIRED')
    if (!Number.isFinite(body.durationMinutes) || body.durationMinutes < 5 || body.durationMinutes > 600) {
      throw Errors.validation('durationMinutes', 'INVALID')
    }
    if (!Number.isFinite(body.priceXaf) || body.priceXaf < 0) throw Errors.validation('priceXaf', 'INVALID')
  }

  const APPOINTMENT_COLUMNS = `id, public_ref, status, starts_at, ends_at, requested_at, decided_at, decline_reason,
              proposed_starts_at, service_name_snapshot, duration_minutes, price_xaf, buffer_minutes,
              client_name_snapshot, client_phone_snapshot`

  async function loadOwnAppointment(businessId: string, appointmentId: string): Promise<AppointmentRow | undefined> {
    const result = await db.query<AppointmentRow>(`SELECT ${APPOINTMENT_COLUMNS} FROM appointments WHERE id = $1 AND business_id = $2`, [
      appointmentId,
      businessId,
    ])
    return result.rows[0]
  }

  // spec §8.1: a service is visible on the public page the moment it's created — no draft state.
  fastify.get('/services', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(request)
    const result = await db.query<{
      id: string
      name: string
      description: string | null
      duration_minutes: number
      price_xaf: number
      booking_count: string
    }>(
      `SELECT s.id, s.name, s.description, s.duration_minutes, s.price_xaf,
              (SELECT count(*) FROM appointments a WHERE a.service_id = s.id) AS booking_count
       FROM services s
       WHERE s.business_id = $1 AND s.archived_at IS NULL
       ORDER BY s.position, s.created_at`,
      [business.id],
    )
    reply.send({
      services: result.rows.map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        durationMinutes: s.duration_minutes,
        priceXaf: s.price_xaf,
        bookingCount: Number(s.booking_count),
      })),
    })
  })

  fastify.post('/services', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(request)
    requireWritable(business)
    const body = upsertServiceBodySchema.parse(request.body)
    validateServiceBody(body)

    const positionResult = await db.query<{ next: number }>(
      'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM services WHERE business_id = $1',
      [business.id],
    )
    const position = positionResult.rows[0]?.next ?? 0

    const result = await db.query<{ id: string }>(
      `INSERT INTO services (business_id, name, description, duration_minutes, price_xaf, position)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [business.id, body.name.trim(), body.description.trim() || null, body.durationMinutes, body.priceXaf, position],
    )
    reply.code(201).send({ id: result.rows[0]?.id })
  })

  // spec §8.1: "Les changements s'appliquent aux nouvelles réservations ; les rendez-vous déjà
  // pris ne bougent pas" — safe to update in place since appointments snapshot name/duration/
  // price onto their own row at creation time and never read the live services row again.
  fastify.put('/services/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { business } = await requirePro(request)
    requireWritable(business)
    const body = upsertServiceBodySchema.parse(request.body)
    validateServiceBody(body)

    const result = await db.query(
      `UPDATE services SET name = $1, description = $2, duration_minutes = $3, price_xaf = $4, updated_at = now()
       WHERE id = $5 AND business_id = $6 AND archived_at IS NULL`,
      [body.name.trim(), body.description.trim() || null, body.durationMinutes, body.priceXaf, request.params.id, business.id],
    )
    if (result.rowCount === 0) throw Errors.notFound()
    reply.send({ id: request.params.id })
  })

  // spec §8.2: "Supprimer" = archive, never a hard delete — appointment history keeps reading the
  // service through its own snapshot, not this row, so the foreign key never needs breaking.
  fastify.delete('/services/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { business } = await requirePro(request)
    requireWritable(business)

    const result = await db.query(
      `UPDATE services SET archived_at = now(), is_active = false WHERE id = $1 AND business_id = $2 AND archived_at IS NULL`,
      [request.params.id, business.id],
    )
    if (result.rowCount === 0) throw Errors.notFound()
    reply.code(204).send()
  })

  fastify.get('/requests', async (request: FastifyRequest<{ Querystring: { tab?: string } }>, reply: FastifyReply) => {
    const { business } = await requirePro(request)
    const pending = request.query.tab !== 'history'

    const result = await db.query<AppointmentRow>(
      pending
        ? `SELECT ${APPOINTMENT_COLUMNS} FROM appointments WHERE business_id = $1 AND status = 'EN_ATTENTE' ORDER BY requested_at ASC`
        : `SELECT ${APPOINTMENT_COLUMNS} FROM appointments WHERE business_id = $1 AND status != 'EN_ATTENTE' ORDER BY starts_at DESC`,
      [business.id],
    )
    reply.send({ appointments: result.rows.map(serializeAppointment) })
  })

  // Backs the "propose an alternative slot" picker (§7.5) — the same day-by-day grid the public
  // availability endpoint returns, just scoped to the caller's own business and an arbitrary
  // duration (the appointment's own snapshotted one) instead of a service id.
  fastify.get(
    '/availability',
    async (
      request: FastifyRequest<{ Querystring: { durationMinutes?: string; from?: string; days?: string } }>,
      reply: FastifyReply,
    ) => {
      const { business } = await requirePro(request)

      const durationMinutes = Number(request.query.durationMinutes)
      if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) throw Errors.validation('durationMinutes', 'REQUIRED')

      const offsetMinutes = offsetMinutesForTimezone(business.timezone)
      const from = request.query.from ?? todayDateKey(offsetMinutes)
      if (!isValidDateKey(from)) throw Errors.validation('from', 'INVALID_DATE')

      const requestedDays = Number(request.query.days ?? DEFAULT_AVAILABILITY_DAYS)
      const days = Number.isFinite(requestedDays) ? Math.min(Math.max(Math.trunc(requestedDays), 1), MAX_AVAILABILITY_DAYS) : DEFAULT_AVAILABILITY_DAYS

      const availabilityDays = await computeAvailabilityDays(db, business, durationMinutes, from, days, offsetMinutes)
      reply.send({ timezone: business.timezone, days: availabilityDays })
    },
  )

  // spec §7.1 transition table: EN_ATTENTE -> CONFIRME, entreprise, "créneau toujours libre" — the
  // appointments_no_overlap exclusion constraint already guarantees no other EN_ATTENTE/CONFIRME/
  // MODIFIE row can overlap this one, so nothing about confirming needs re-validating.
  fastify.post('/appointments/:id/confirm', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { user, business } = await requirePro(request)
    requireWritable(business)
    const appointment = await loadOwnAppointment(business.id, request.params.id)
    if (!appointment) throw Errors.notFound()
    if (appointment.status !== 'EN_ATTENTE') throw Errors.invalidTransition()

    await db.query('UPDATE appointments SET status = $1, decided_at = now(), decided_by_user_id = $2 WHERE id = $3', [
      'CONFIRME',
      user.id,
      appointment.id,
    ])
    await db.query(
      `INSERT INTO appointment_events (appointment_id, actor_type, actor_user_id, from_status, to_status, payload)
       VALUES ($1, 'business', $2, 'EN_ATTENTE', 'CONFIRME', '{}')`,
      [appointment.id, user.id],
    )
    reply.send({ id: appointment.id, status: 'CONFIRME' })
  })

  // spec §7.4: reason is mandatory and gets sent to the client — never a silent decline.
  fastify.post(
    '/appointments/:id/decline',
    async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const { user, business } = await requirePro(request)
      requireWritable(business)
      const body = declineAppointmentBodySchema.parse(request.body)
      if (!body.reason.trim()) throw Errors.validation('reason', 'REQUIRED')

      const appointment = await loadOwnAppointment(business.id, request.params.id)
      if (!appointment) throw Errors.notFound()
      if (appointment.status !== 'EN_ATTENTE') throw Errors.invalidTransition()

      await db.query(
        `UPDATE appointments SET status = 'REFUSE', decline_reason = $1, decided_at = now(), decided_by_user_id = $2 WHERE id = $3`,
        [body.reason.trim(), user.id, appointment.id],
      )
      await db.query(
        `INSERT INTO appointment_events (appointment_id, actor_type, actor_user_id, from_status, to_status, reason, payload)
         VALUES ($1, 'business', $2, 'EN_ATTENTE', 'REFUSE', $3, '{}')`,
        [appointment.id, user.id, body.reason.trim()],
      )
      reply.send({ id: appointment.id, status: 'REFUSE' })
    },
  )

  // spec §7.5: an alternative slot, revalidated server-side, becomes the appointment's own slot
  // immediately (so the exclusion constraint holds it for the client the same way a normal
  // booking would) while status flips to MODIFIE pending the client's answer.
  fastify.post(
    '/appointments/:id/propose',
    async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const { user, business } = await requirePro(request)
      requireWritable(business)
      const body = proposeAppointmentBodySchema.parse(request.body)

      const appointment = await loadOwnAppointment(business.id, request.params.id)
      if (!appointment) throw Errors.notFound()
      if (appointment.status !== 'EN_ATTENTE') throw Errors.invalidTransition()

      if (!isValidDateKey(body.date)) throw Errors.validation('date', 'INVALID_DATE')
      if (!/^\d{2}:\d{2}$/.test(body.time)) throw Errors.validation('time', 'INVALID_TIME')

      const offsetMinutes = offsetMinutesForTimezone(business.timezone)
      const startMinutes = timeToMinutes(body.time)
      const available = await isSlotStillAvailable(
        db,
        business,
        appointment.duration_minutes,
        body.date,
        startMinutes,
        offsetMinutes,
        appointment.id,
      )
      if (!available) throw Errors.slotTaken()

      const startsAt = localPartsToUtc(body.date, startMinutes, offsetMinutes)
      const endsAt = localPartsToUtc(body.date, startMinutes + appointment.duration_minutes, offsetMinutes)

      try {
        await db.query(
          `UPDATE appointments
           SET status = 'MODIFIE', starts_at = $1, ends_at = $2, proposed_starts_at = $1, proposed_at = now(),
               decided_at = now(), decided_by_user_id = $3
           WHERE id = $4`,
          [startsAt, endsAt, user.id, appointment.id],
        )
      } catch (err) {
        if (isExclusionViolation(err, 'appointments_no_overlap')) throw Errors.slotTaken()
        throw err
      }
      await db.query(
        `INSERT INTO appointment_events (appointment_id, actor_type, actor_user_id, from_status, to_status, payload)
         VALUES ($1, 'business', $2, 'EN_ATTENTE', 'MODIFIE', $3)`,
        [appointment.id, user.id, JSON.stringify({ proposedStartsAt: startsAt.toISOString() })],
      )
      reply.send({ id: appointment.id, status: 'MODIFIE', startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() })
    },
  )

  // spec §7.7: only a past CONFIRME appointment can be marked no-show, and it's reversible (a
  // toggle in the UI) — two symmetric audit lines rather than one mutable flag.
  fastify.post('/appointments/:id/no-show', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { user, business } = await requirePro(request)
    requireWritable(business)
    const appointment = await loadOwnAppointment(business.id, request.params.id)
    if (!appointment) throw Errors.notFound()
    if (appointment.status !== 'CONFIRME' || appointment.ends_at >= new Date()) throw Errors.invalidTransition()

    await db.query("UPDATE appointments SET status = 'NO_SHOW', no_show_at = now() WHERE id = $1", [appointment.id])
    await db.query(
      `INSERT INTO appointment_events (appointment_id, actor_type, actor_user_id, from_status, to_status, payload)
       VALUES ($1, 'business', $2, 'CONFIRME', 'NO_SHOW', '{}')`,
      [appointment.id, user.id],
    )
    reply.send({ id: appointment.id, status: 'NO_SHOW' })
  })

  fastify.delete('/appointments/:id/no-show', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { user, business } = await requirePro(request)
    requireWritable(business)
    const appointment = await loadOwnAppointment(business.id, request.params.id)
    if (!appointment) throw Errors.notFound()
    if (appointment.status !== 'NO_SHOW') throw Errors.invalidTransition()

    await db.query("UPDATE appointments SET status = 'CONFIRME', no_show_at = NULL WHERE id = $1", [appointment.id])
    await db.query(
      `INSERT INTO appointment_events (appointment_id, actor_type, actor_user_id, from_status, to_status, payload)
       VALUES ($1, 'business', $2, 'NO_SHOW', 'CONFIRME', '{}')`,
      [appointment.id, user.id],
    )
    reply.send({ id: appointment.id, status: 'CONFIRME' })
  })
}
