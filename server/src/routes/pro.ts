import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { minutesToTime, timeToMinutes } from '../lib/availability.js'
import { computeAvailabilityDays, isSlotStillAvailable } from '../lib/businesses.js'
import { Errors } from '../lib/errors.js'
import { queueCalendarSync } from '../lib/google/calendarSync.js'
import {
  notifyAppointmentConfirmed,
  notifyAppointmentDeclined,
  notifyAppointmentProposed,
} from '../lib/notifications/appointmentNotices.js'
import { isExclusionViolation } from '../lib/pgErrors.js'
import { requirePro as requireProBase, requireWritable } from '../lib/proAuth.js'
import {
  addDays,
  isValidDateKey,
  localPartsToUtc,
  offsetMinutesForTimezone,
  pgDateToKey,
  todayDateKey,
  utcToLocalParts,
  weekdayMondayFirst,
} from '../lib/timezone.js'
import { declineAppointmentBodySchema, hoursBodySchema, proposeAppointmentBodySchema, upsertClosureBodySchema, upsertServiceBodySchema } from '../lib/validation.js'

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

  const requirePro = (request: FastifyRequest) => requireProBase(db, request)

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

  const TIME_RE = /^\d{2}:\d{2}$/

  // spec §8.3: 7 rows always exist (weekday 0..6), each either closed or open with opensAt <
  // closesAt — mirrors business_hours' own hours_order CHECK so a bad payload gets a clean 400
  // instead of a raw constraint violation.
  function validateHoursBody(body: { hours: { weekday: number; isClosed: boolean; opensAt: string | null; closesAt: string | null }[] }) {
    if (body.hours.length !== 7) throw Errors.validation('hours', 'INVALID')
    const seen = new Set<number>()
    for (const day of body.hours) {
      if (!Number.isInteger(day.weekday) || day.weekday < 0 || day.weekday > 6 || seen.has(day.weekday)) {
        throw Errors.validation('hours', 'INVALID')
      }
      seen.add(day.weekday)
      if (!day.isClosed) {
        if (!day.opensAt || !day.closesAt || !TIME_RE.test(day.opensAt) || !TIME_RE.test(day.closesAt)) {
          throw Errors.validation('hours', 'INVALID')
        }
        if (timeToMinutes(day.closesAt) <= timeToMinutes(day.opensAt)) throw Errors.validation('hours', 'INVALID')
      }
    }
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

  // Mirrors the mockup's fixed hourly GRID ('08:00'..'17:00' skipping '12:00'), but computed from
  // the business's own hours for the day in question instead of a hardcoded list, and skipping
  // whichever hour(s) the lunch break actually falls in.
  function buildHourlyRows(opensAtMinutes: number, closesAtMinutes: number, lunchStartMinutes: number, lunchEndMinutes: number): number[] {
    const rows: number[] = []
    for (let t = Math.floor(opensAtMinutes / 60) * 60; t < closesAtMinutes; t += 60) {
      if (t < lunchStartMinutes || t >= lunchEndMinutes) rows.push(t)
    }
    return rows
  }

  // spec §12/§13.1: "RDV aujourd'hui, demandes en attente, réservations de la semaine, taux de
  // remplissage" — the week is Monday-first (weekdayMondayFirst), matching business_hours.weekday.
  fastify.get('/overview', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(request)
    const offsetMinutes = offsetMinutesForTimezone(business.timezone)
    const today = todayDateKey(offsetMinutes)
    const weekStart = addDays(today, -weekdayMondayFirst(today))
    const weekEnd = addDays(weekStart, 6)

    const todayStart = localPartsToUtc(today, 0, offsetMinutes)
    const todayEnd = localPartsToUtc(addDays(today, 1), 0, offsetMinutes)
    const weekStartUtc = localPartsToUtc(weekStart, 0, offsetMinutes)
    const weekEndUtc = localPartsToUtc(addDays(weekEnd, 1), 0, offsetMinutes)

    const [todayResult, pendingResult, weekBookingsResult, weekMinutesResult, hoursResult, closuresResult] = await Promise.all([
      db.query<{ count: string }>(
        `SELECT count(*) FROM appointments WHERE business_id = $1 AND status = 'CONFIRME' AND starts_at >= $2 AND starts_at < $3`,
        [business.id, todayStart, todayEnd],
      ),
      db.query<{ count: string }>(`SELECT count(*) FROM appointments WHERE business_id = $1 AND status = 'EN_ATTENTE'`, [business.id]),
      db.query<{ count: string }>(
        `SELECT count(*) FROM appointments WHERE business_id = $1 AND status NOT IN ('REFUSE', 'ANNULE') AND starts_at >= $2 AND starts_at < $3`,
        [business.id, weekStartUtc, weekEndUtc],
      ),
      db.query<{ total: string }>(
        `SELECT coalesce(sum(duration_minutes), 0) AS total FROM appointments
         WHERE business_id = $1 AND status IN ('EN_ATTENTE', 'CONFIRME', 'MODIFIE') AND starts_at >= $2 AND starts_at < $3`,
        [business.id, weekStartUtc, weekEndUtc],
      ),
      db.query<{ weekday: number; is_closed: boolean; opens_at: string | null; closes_at: string | null }>(
        'SELECT weekday, is_closed, opens_at, closes_at FROM business_hours WHERE business_id = $1',
        [business.id],
      ),
      db.query<{ starts_on: Date; ends_on: Date }>(
        'SELECT starts_on, ends_on FROM business_closures WHERE business_id = $1 AND starts_on <= $3 AND ends_on >= $2',
        [business.id, weekStart, weekEnd],
      ),
    ])

    const hoursByWeekday = new Map(hoursResult.rows.map((h) => [h.weekday, h]))
    const closures = closuresResult.rows.map((c) => ({ startsOn: pgDateToKey(c.starts_on), endsOn: pgDateToKey(c.ends_on) }))
    const lunchMinutes = Math.max(0, timeToMinutes(business.lunch_end) - timeToMinutes(business.lunch_start))

    let openMinutes = 0
    for (let i = 0; i < 7; i++) {
      const date = addDays(weekStart, i)
      const hours = hoursByWeekday.get(weekdayMondayFirst(date))
      if (!hours || hours.is_closed || !hours.opens_at || !hours.closes_at) continue
      if (closures.some((c) => c.startsOn <= date && c.endsOn >= date)) continue
      openMinutes += Math.max(0, timeToMinutes(hours.closes_at) - timeToMinutes(hours.opens_at) - lunchMinutes)
    }

    const bookedMinutes = Number(weekMinutesResult.rows[0]?.total ?? 0)
    const fillRatePercent = openMinutes > 0 ? Math.round((bookedMinutes / openMinutes) * 100) : 0

    reply.send({
      todayConfirmedCount: Number(todayResult.rows[0]?.count ?? 0),
      pendingCount: Number(pendingResult.rows[0]?.count ?? 0),
      weekBookingsCount: Number(weekBookingsResult.rows[0]?.count ?? 0),
      fillRatePercent,
    })
  })

  // Backs the day/week agenda (spec §12): a fixed hourly grid per day, each row listing whichever
  // appointments start inside that hour — the same visual shape as the mockup's day/week views,
  // just built from the business's real hours instead of a hardcoded grid.
  fastify.get(
    '/agenda',
    async (request: FastifyRequest<{ Querystring: { view?: string; date?: string } }>, reply: FastifyReply) => {
      const { business } = await requirePro(request)
      const offsetMinutes = offsetMinutesForTimezone(business.timezone)
      const view = request.query.view === 'week' ? 'week' : 'day'
      const date = request.query.date ?? todayDateKey(offsetMinutes)
      if (!isValidDateKey(date)) throw Errors.validation('date', 'INVALID_DATE')

      const lunchStartMinutes = timeToMinutes(business.lunch_start)
      const lunchEndMinutes = timeToMinutes(business.lunch_end)

      const hoursResult = await db.query<{ weekday: number; is_closed: boolean; opens_at: string | null; closes_at: string | null }>(
        'SELECT weekday, is_closed, opens_at, closes_at FROM business_hours WHERE business_id = $1',
        [business.id],
      )
      const hoursByWeekday = new Map(hoursResult.rows.map((h) => [h.weekday, h]))

      if (view === 'day') {
        const hours = hoursByWeekday.get(weekdayMondayFirst(date))
        if (!hours || hours.is_closed || !hours.opens_at || !hours.closes_at) {
          reply.send({ view: 'day', date, isClosed: true, rows: [] })
          return
        }

        const dayStart = localPartsToUtc(date, 0, offsetMinutes)
        const dayEnd = localPartsToUtc(addDays(date, 1), 0, offsetMinutes)
        const apptResult = await db.query<AppointmentRow>(
          `SELECT ${APPOINTMENT_COLUMNS} FROM appointments
           WHERE business_id = $1 AND status NOT IN ('REFUSE', 'ANNULE') AND starts_at < $3 AND ends_at > $2
           ORDER BY starts_at`,
          [business.id, dayStart, dayEnd],
        )

        const rows = buildHourlyRows(timeToMinutes(hours.opens_at), timeToMinutes(hours.closes_at), lunchStartMinutes, lunchEndMinutes).map(
          (rowStart) => ({
            time: minutesToTime(rowStart),
            appointments: apptResult.rows
              .filter((a) => {
                const { minutesOfDay } = utcToLocalParts(a.starts_at, offsetMinutes)
                return minutesOfDay >= rowStart && minutesOfDay < rowStart + 60
              })
              .map(serializeAppointment),
          }),
        )
        reply.send({ view: 'day', date, isClosed: false, rows })
        return
      }

      const weekStart = addDays(date, -weekdayMondayFirst(date))
      const days = Array.from({ length: 7 }, (_, i) => {
        const d = addDays(weekStart, i)
        const weekday = weekdayMondayFirst(d)
        const hours = hoursByWeekday.get(weekday)
        return { date: d, weekday, isClosed: !hours || hours.is_closed || !hours.opens_at || !hours.closes_at }
      })

      const weekStartUtc = localPartsToUtc(weekStart, 0, offsetMinutes)
      const weekEndUtc = localPartsToUtc(addDays(weekStart, 7), 0, offsetMinutes)
      const apptResult = await db.query<AppointmentRow>(
        `SELECT ${APPOINTMENT_COLUMNS} FROM appointments
         WHERE business_id = $1 AND status NOT IN ('REFUSE', 'ANNULE') AND starts_at < $3 AND ends_at > $2
         ORDER BY starts_at`,
        [business.id, weekStartUtc, weekEndUtc],
      )

      const apptsByDate = new Map<string, { minutesOfDay: number; row: AppointmentRow }[]>()
      for (const row of apptResult.rows) {
        const { dateKey, minutesOfDay } = utcToLocalParts(row.starts_at, offsetMinutes)
        const list = apptsByDate.get(dateKey) ?? []
        list.push({ minutesOfDay, row })
        apptsByDate.set(dateKey, list)
      }

      const openDays = days.filter((d) => !d.isClosed)
      const rowTimes = openDays.length
        ? buildHourlyRows(
            Math.min(...openDays.map((d) => timeToMinutes(hoursByWeekday.get(d.weekday)!.opens_at!))),
            Math.max(...openDays.map((d) => timeToMinutes(hoursByWeekday.get(d.weekday)!.closes_at!))),
            lunchStartMinutes,
            lunchEndMinutes,
          )
        : []

      const rows = rowTimes.map((rowStart) => ({
        time: minutesToTime(rowStart),
        cells: days.map((d) => ({
          date: d.date,
          appointments: (apptsByDate.get(d.date) ?? [])
            .filter((x) => x.minutesOfDay >= rowStart && x.minutesOfDay < rowStart + 60)
            .map((x) => serializeAppointment(x.row)),
        })),
      }))

      reply.send({ view: 'week', weekStart, days, rows })
    },
  )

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

  fastify.get('/hours', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(request)
    const result = await db.query<{ weekday: number; is_closed: boolean; opens_at: string | null; closes_at: string | null }>(
      'SELECT weekday, is_closed, opens_at, closes_at FROM business_hours WHERE business_id = $1 ORDER BY weekday',
      [business.id],
    )
    reply.send({
      hours: result.rows.map((h) => ({
        weekday: h.weekday,
        isClosed: h.is_closed,
        opensAt: h.opens_at?.slice(0, 5) ?? null,
        closesAt: h.closes_at?.slice(0, 5) ?? null,
      })),
    })
  })

  // spec §8.3: the buffer (10 min) and lunch break (12:00-13:00) stay fixed and non-editable in
  // V1 — this endpoint only ever touches which days are open and their opening/closing time.
  fastify.put('/hours', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(request)
    requireWritable(business)
    const body = hoursBodySchema.parse(request.body)
    validateHoursBody(body)

    for (const day of body.hours) {
      await db.query('UPDATE business_hours SET is_closed = $1, opens_at = $2, closes_at = $3 WHERE business_id = $4 AND weekday = $5', [
        day.isClosed,
        day.isClosed ? null : day.opensAt,
        day.isClosed ? null : day.closesAt,
        business.id,
        day.weekday,
      ])
    }
    reply.send({ ok: true })
  })

  fastify.get('/closures', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(request)
    const result = await db.query<{ id: string; starts_on: Date; ends_on: Date; reason: string | null }>(
      'SELECT id, starts_on, ends_on, reason FROM business_closures WHERE business_id = $1 ORDER BY starts_on',
      [business.id],
    )
    reply.send({
      closures: result.rows.map((c) => ({ id: c.id, startsOn: pgDateToKey(c.starts_on), endsOn: pgDateToKey(c.ends_on), reason: c.reason })),
    })
  })

  // spec §8.4: startsOn is the only required field; existing CONFIRME appointments in the blocked
  // range are never touched, just counted — the frontend uses the count to warn the business to
  // notify those clients itself ("les RDV déjà confirmés ... ne sont PAS annulés automatiquement").
  fastify.post('/closures', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(request)
    requireWritable(business)
    const body = upsertClosureBodySchema.parse(request.body)
    if (!body.startsOn.trim()) throw Errors.validation('startsOn', 'REQUIRED')
    if (!isValidDateKey(body.startsOn)) throw Errors.validation('startsOn', 'INVALID_DATE')
    const endsOn = body.endsOn.trim() || body.startsOn
    if (!isValidDateKey(endsOn) || endsOn < body.startsOn) throw Errors.validation('endsOn', 'INVALID_DATE')

    const result = await db.query<{ id: string }>(
      'INSERT INTO business_closures (business_id, starts_on, ends_on, reason) VALUES ($1, $2, $3, $4) RETURNING id',
      [business.id, body.startsOn, endsOn, body.reason.trim() || null],
    )

    const offsetMinutes = offsetMinutesForTimezone(business.timezone)
    const rangeStart = localPartsToUtc(body.startsOn, 0, offsetMinutes)
    const rangeEnd = localPartsToUtc(addDays(endsOn, 1), 0, offsetMinutes)
    const overlap = await db.query<{ count: string }>(
      `SELECT count(*) FROM appointments WHERE business_id = $1 AND status = 'CONFIRME' AND starts_at < $3 AND ends_at > $2`,
      [business.id, rangeStart, rangeEnd],
    )

    reply.code(201).send({ id: result.rows[0]?.id, overlappingConfirmedCount: Number(overlap.rows[0]?.count ?? 0) })
  })

  // spec §8.4: deleting a closure makes the period's slots bookable again — closures have no
  // foreign key pointing at them, so nothing else needs reconciling.
  fastify.delete('/closures/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const { business } = await requirePro(request)
    requireWritable(business)
    const result = await db.query('DELETE FROM business_closures WHERE id = $1 AND business_id = $2', [request.params.id, business.id])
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
    // §8.5 point 1: a confirmed appointment becomes an event in the linked calendar.
    await queueCalendarSync(db, appointment.id, request.log)
    await db.query(
      `INSERT INTO appointment_events (appointment_id, actor_type, actor_user_id, from_status, to_status, payload)
       VALUES ($1, 'business', $2, 'EN_ATTENTE', 'CONFIRME', '{}')`,
      [appointment.id, user.id],
    )

    // §15: the client is told, and the message carries the address — they are about to travel to
    // it. Queued after the status is written, and never allowed to fail the confirmation itself.
    await notifyAppointmentConfirmed(db, appointment.id, request.log)

    // What this action queued goes out now, before the answer (worker.ts deliverNow).

    await request.sendQueuedMessages()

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
      // §15/§7.4: the reason the business typed travels with the refusal. A silent decline is
      // exactly what that section exists to prevent.
      await notifyAppointmentDeclined(db, appointment.id, request.log)

      // What this action queued goes out now, before the answer (worker.ts deliverNow).

      await request.sendQueuedMessages()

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
      // §15: the client is asked to accept the new slot, so the notice quotes it.
      await notifyAppointmentProposed(db, appointment.id, request.log)

      // What this action queued goes out now, before the answer (worker.ts deliverNow).

      await request.sendQueuedMessages()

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
