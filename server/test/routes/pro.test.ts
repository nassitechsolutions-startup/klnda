import { describe, expect, it } from 'vitest'
import { addDays, localPartsToUtc, todayDateKey, weekdayMondayFirst } from '../../src/lib/timezone.js'
import { createOwnerSession, createTestBusiness, createVerifiedClientSession, unique } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'
import { futureMonday, yesterday } from '../helpers/dates.js'
import { buildTestApp } from '../helpers/testApp.js'

// A Monday three weeks ahead, computed from today so it stays in the future (test/helpers/dates.ts).
const A_MONDAY = futureMonday()
const DOUALA_OFFSET_MINUTES = 60

async function insertClientUser(): Promise<string> {
  const result = await testDb().query<{ id: string }>(
    `INSERT INTO users (role, full_name, email, password_hash, cgu_accepted_at) VALUES ('client', 'Client Test', $1, 'x', now()) RETURNING id`,
    [`client-${unique()}@klnda.test`],
  )
  const id = result.rows[0]?.id
  if (!id) throw new Error('client insert returned no row')
  return id
}

async function insertAppointment(params: {
  businessId: string
  serviceId: string
  status?: string
  startMinutes?: number
  durationMinutes?: number
  date?: string
}): Promise<string> {
  const clientId = await insertClientUser()
  const startsAt = localPartsToUtc(params.date ?? A_MONDAY, params.startMinutes ?? 10 * 60, DOUALA_OFFSET_MINUTES)
  const endsAt = localPartsToUtc(params.date ?? A_MONDAY, (params.startMinutes ?? 10 * 60) + (params.durationMinutes ?? 30), DOUALA_OFFSET_MINUTES)
  const result = await testDb().query<{ id: string }>(
    `INSERT INTO appointments (
       public_ref, business_id, client_user_id, service_id, service_name_snapshot,
       duration_minutes, price_xaf, buffer_minutes, client_name_snapshot, client_phone_snapshot,
       status, starts_at, ends_at
     )
     VALUES ($1, $2, $3, $4, 'Coupe', $5, 5000, 10, 'Client Test', '+237699000000', $6, $7, $8)
     RETURNING id`,
    [
      `KLN-${unique()}`,
      params.businessId,
      clientId,
      params.serviceId,
      params.durationMinutes ?? 30,
      params.status ?? 'EN_ATTENTE',
      startsAt,
      endsAt,
    ],
  )
  const id = result.rows[0]?.id
  if (!id) throw new Error('appointment insert returned no row')
  return id
}

describe('/api/pro/* authorization', () => {
  it('requires a session', async () => {
    const { app } = buildTestApp()
    const response = await app.inject({ method: 'GET', url: '/api/pro/requests' })
    expect(response.statusCode).toBe(401)
  })

  it('rejects a client account', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createVerifiedClientSession(app)
    const response = await app.inject({ method: 'GET', url: '/api/pro/requests', headers: { cookie } })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: { code: 'FORBIDDEN' } })
  })
})

describe('GET /api/pro/requests', () => {
  it('splits pending (EN_ATTENTE) from history (everything else)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const pendingId = await insertAppointment({ businessId, serviceId, status: 'EN_ATTENTE' })
    await insertAppointment({ businessId, serviceId, status: 'CONFIRME', startMinutes: 12 * 60 })

    const pending = await app.inject({ method: 'GET', url: '/api/pro/requests?tab=pending', headers: { cookie } })
    expect(pending.json().appointments).toHaveLength(1)
    expect(pending.json().appointments[0].id).toBe(pendingId)

    const history = await app.inject({ method: 'GET', url: '/api/pro/requests?tab=history', headers: { cookie } })
    expect(history.json().appointments).toHaveLength(1)
    expect(history.json().appointments[0].status).toBe('CONFIRME')
  })
})

describe('POST /api/pro/appointments/:id/confirm', () => {
  it('confirms a pending request (spec §7.1/§7.3)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const id = await insertAppointment({ businessId, serviceId })

    const response = await app.inject({ method: 'POST', url: `/api/pro/appointments/${id}/confirm`, headers: { cookie } })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ id, status: 'CONFIRME' })

    const row = (await testDb().query<{ status: string; decided_at: Date | null }>('SELECT status, decided_at FROM appointments WHERE id = $1', [id])).rows[0]
    expect(row?.status).toBe('CONFIRME')
    expect(row?.decided_at).not.toBeNull()
  })

  it('rejects confirming an already-decided appointment', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const id = await insertAppointment({ businessId, serviceId, status: 'CONFIRME' })

    const response = await app.inject({ method: 'POST', url: `/api/pro/appointments/${id}/confirm`, headers: { cookie } })
    expect(response.statusCode).toBe(409)
    expect(response.json()).toEqual({ error: { code: 'INVALID_TRANSITION' } })
  })

  it("404s for another business's appointment", async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId } = await createTestBusiness()
    const other = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, other.ownerEmail)
    const id = await insertAppointment({ businessId, serviceId })

    const response = await app.inject({ method: 'POST', url: `/api/pro/appointments/${id}/confirm`, headers: { cookie } })
    expect(response.statusCode).toBe(404)
  })

  it('rejects a write while the subscription is cut (spec §9.7 read-only)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness({ subscriptionStatus: 'COUPE' })
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const id = await insertAppointment({ businessId, serviceId })

    const response = await app.inject({ method: 'POST', url: `/api/pro/appointments/${id}/confirm`, headers: { cookie } })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: { code: 'READ_ONLY' } })
  })
})

describe('POST /api/pro/appointments/:id/decline', () => {
  it('requires a non-empty reason (spec §7.4)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const id = await insertAppointment({ businessId, serviceId })

    const response = await app.inject({
      method: 'POST',
      url: `/api/pro/appointments/${id}/decline`,
      headers: { cookie },
      payload: { reason: '   ' },
    })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'REQUIRED', field: 'reason' } })
  })

  it('declines with the reason stored for the client', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const id = await insertAppointment({ businessId, serviceId })

    const response = await app.inject({
      method: 'POST',
      url: `/api/pro/appointments/${id}/decline`,
      headers: { cookie },
      payload: { reason: 'Créneau déjà pris' },
    })
    expect(response.statusCode).toBe(200)

    const row = (await testDb().query<{ status: string; decline_reason: string }>('SELECT status, decline_reason FROM appointments WHERE id = $1', [id])).rows[0]
    expect(row).toEqual({ status: 'REFUSE', decline_reason: 'Créneau déjà pris' })
  })
})

describe('POST /api/pro/appointments/:id/propose', () => {
  it('moves the appointment to the proposed slot and flips to MODIFIE (spec §7.5)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const id = await insertAppointment({ businessId, serviceId, startMinutes: 10 * 60 })

    const response = await app.inject({
      method: 'POST',
      url: `/api/pro/appointments/${id}/propose`,
      headers: { cookie },
      payload: { date: A_MONDAY, time: '14:00' },
    })
    expect(response.statusCode).toBe(200)
    expect(response.json().status).toBe('MODIFIE')

    const row = (
      await testDb().query<{ status: string; proposed_starts_at: Date | null }>(
        'SELECT status, proposed_starts_at FROM appointments WHERE id = $1',
        [id],
      )
    ).rows[0]
    expect(row?.status).toBe('MODIFIE')
    expect(row?.proposed_starts_at).not.toBeNull()
  })

  it('rejects a proposed slot that conflicts with another appointment (spec §7.2/§7.5 revalidation)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const id = await insertAppointment({ businessId, serviceId, startMinutes: 10 * 60 })
    await insertAppointment({ businessId, serviceId, status: 'CONFIRME', startMinutes: 14 * 60 })

    const response = await app.inject({
      method: 'POST',
      url: `/api/pro/appointments/${id}/propose`,
      headers: { cookie },
      payload: { date: A_MONDAY, time: '14:00' },
    })
    expect(response.statusCode).toBe(409)
    expect(response.json()).toEqual({ error: { code: 'SLOT_TAKEN' } })
  })

  it('rejects proposing a slot that has already started', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const id = await insertAppointment({ businessId, serviceId, startMinutes: 10 * 60 })

    const response = await app.inject({
      method: 'POST',
      url: `/api/pro/appointments/${id}/propose`,
      headers: { cookie },
      payload: { date: yesterday(), time: '10:00' },
    })
    expect(response.statusCode).toBe(409)
    expect(response.json()).toEqual({ error: { code: 'SLOT_TAKEN' } })
  })

  it('does not conflict with its own current slot', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const id = await insertAppointment({ businessId, serviceId, startMinutes: 10 * 60 })

    // "Propose" the exact same slot it already holds — must not self-conflict.
    const response = await app.inject({
      method: 'POST',
      url: `/api/pro/appointments/${id}/propose`,
      headers: { cookie },
      payload: { date: A_MONDAY, time: '10:00' },
    })
    expect(response.statusCode).toBe(200)
  })
})

describe('POST/DELETE /api/pro/appointments/:id/no-show', () => {
  it('rejects marking a future appointment as no-show (spec §7.7: only a past one)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const future = '2099-08-10'
    const id = await insertAppointment({ businessId, serviceId, status: 'CONFIRME', date: future })

    const response = await app.inject({ method: 'POST', url: `/api/pro/appointments/${id}/no-show`, headers: { cookie } })
    expect(response.statusCode).toBe(409)
  })

  it('marks a past confirmed appointment as no-show, and DELETE reverses it', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const past = '2020-08-10'
    const id = await insertAppointment({ businessId, serviceId, status: 'CONFIRME', date: past })

    const marked = await app.inject({ method: 'POST', url: `/api/pro/appointments/${id}/no-show`, headers: { cookie } })
    expect(marked.statusCode).toBe(200)
    expect(marked.json().status).toBe('NO_SHOW')

    const reversed = await app.inject({ method: 'DELETE', url: `/api/pro/appointments/${id}/no-show`, headers: { cookie } })
    expect(reversed.statusCode).toBe(200)
    expect(reversed.json().status).toBe('CONFIRME')
  })
})

describe('/api/pro/services', () => {
  it('lists the seeded service with its booking count', async () => {
    const { app } = buildTestApp()
    const { serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'GET', url: '/api/pro/services', headers: { cookie } })
    expect(response.statusCode).toBe(200)
    expect(response.json().services).toEqual([
      expect.objectContaining({ id: serviceId, name: 'Coupe', durationMinutes: 30, priceXaf: 5000, bookingCount: 0 }),
    ])
  })

  it('creates a service and it is visible immediately (spec §8.1)', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const created = await app.inject({
      method: 'POST',
      url: '/api/pro/services',
      headers: { cookie },
      payload: { name: 'Tresses collées', durationMinutes: 120, priceXaf: 12000 },
    })
    expect(created.statusCode).toBe(201)

    const list = await app.inject({ method: 'GET', url: '/api/pro/services', headers: { cookie } })
    expect(list.json().services.map((s: { name: string }) => s.name)).toContain('Tresses collées')
  })

  it('requires a name', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/services',
      headers: { cookie },
      payload: { name: '  ', durationMinutes: 30, priceXaf: 1000 },
    })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'REQUIRED', field: 'name' } })
  })

  it('updates a service without affecting an already-taken appointment (spec §8.1 snapshot)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const apptId = await insertAppointment({ businessId, serviceId })

    const updated = await app.inject({
      method: 'PUT',
      url: `/api/pro/services/${serviceId}`,
      headers: { cookie },
      payload: { name: 'Coupe premium', durationMinutes: 45, priceXaf: 7000 },
    })
    expect(updated.statusCode).toBe(200)

    const row = (await testDb().query<{ service_name_snapshot: string }>('SELECT service_name_snapshot FROM appointments WHERE id = $1', [apptId])).rows[0]
    expect(row?.service_name_snapshot).toBe('Coupe')
  })

  it('archives a service on delete rather than removing the row (spec §8.2)', async () => {
    const { app } = buildTestApp()
    const { serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const deleted = await app.inject({ method: 'DELETE', url: `/api/pro/services/${serviceId}`, headers: { cookie } })
    expect(deleted.statusCode).toBe(204)

    const list = await app.inject({ method: 'GET', url: '/api/pro/services', headers: { cookie } })
    expect(list.json().services).toEqual([])

    const row = (await testDb().query<{ archived_at: Date | null }>('SELECT archived_at FROM services WHERE id = $1', [serviceId])).rows[0]
    expect(row?.archived_at).not.toBeNull()
  })

  it('rejects writes while the subscription is cut', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness({ subscriptionStatus: 'COUPE' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/services',
      headers: { cookie },
      payload: { name: 'Nouveau service', durationMinutes: 30, priceXaf: 1000 },
    })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: { code: 'READ_ONLY' } })
  })
})

describe('/api/pro/hours', () => {
  it('lists the seeded weekly hours (Mon-Sat 08:00-19:00, Sunday closed)', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'GET', url: '/api/pro/hours', headers: { cookie } })
    expect(response.statusCode).toBe(200)
    const hours = response.json().hours
    expect(hours).toHaveLength(7)
    expect(hours[0]).toEqual({ weekday: 0, isClosed: false, opensAt: '08:00', closesAt: '19:00' })
    expect(hours[6]).toEqual({ weekday: 6, isClosed: true, opensAt: null, closesAt: null })
  })

  it('updates the week and persists it (spec §8.3)', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const base = (await app.inject({ method: 'GET', url: '/api/pro/hours', headers: { cookie } })).json().hours
    const updated = base.map((h: { weekday: number; isClosed: boolean; opensAt: string | null; closesAt: string | null }) =>
      h.weekday === 0 ? { weekday: 0, isClosed: true, opensAt: null, closesAt: null } : h,
    )

    const response = await app.inject({ method: 'PUT', url: '/api/pro/hours', headers: { cookie }, payload: { hours: updated } })
    expect(response.statusCode).toBe(200)

    const after = (await app.inject({ method: 'GET', url: '/api/pro/hours', headers: { cookie } })).json().hours
    expect(after[0]).toEqual({ weekday: 0, isClosed: true, opensAt: null, closesAt: null })
  })

  it('rejects an open day with closesAt not after opensAt', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const base = (await app.inject({ method: 'GET', url: '/api/pro/hours', headers: { cookie } })).json().hours
    const invalid = base.map((h: { weekday: number }) => (h.weekday === 0 ? { weekday: 0, isClosed: false, opensAt: '19:00', closesAt: '08:00' } : h))

    const response = await app.inject({ method: 'PUT', url: '/api/pro/hours', headers: { cookie }, payload: { hours: invalid } })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'INVALID', field: 'hours' } })
  })

  it('rejects writes while the subscription is cut', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness({ subscriptionStatus: 'COUPE' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const base = (await app.inject({ method: 'GET', url: '/api/pro/hours', headers: { cookie } })).json().hours
    const response = await app.inject({ method: 'PUT', url: '/api/pro/hours', headers: { cookie }, payload: { hours: base } })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: { code: 'READ_ONLY' } })
  })
})

describe('/api/pro/closures', () => {
  it('creates a single-day closure when endsOn is omitted, then lists it', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const created = await app.inject({
      method: 'POST',
      url: '/api/pro/closures',
      headers: { cookie },
      payload: { startsOn: '2026-09-02', reason: 'Formation coloration' },
    })
    expect(created.statusCode).toBe(201)
    expect(created.json()).toEqual({ id: expect.any(String), overlappingConfirmedCount: 0 })

    const list = await app.inject({ method: 'GET', url: '/api/pro/closures', headers: { cookie } })
    expect(list.json().closures).toEqual([{ id: created.json().id, startsOn: '2026-09-02', endsOn: '2026-09-02', reason: 'Formation coloration' }])
  })

  it('requires a start date', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/closures', headers: { cookie }, payload: {} })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'REQUIRED', field: 'startsOn' } })
  })

  it('reports confirmed appointments already sitting inside the blocked period without cancelling them (spec §8.4)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const apptId = await insertAppointment({ businessId, serviceId, status: 'CONFIRME', date: A_MONDAY })

    const created = await app.inject({
      method: 'POST',
      url: '/api/pro/closures',
      headers: { cookie },
      payload: { startsOn: A_MONDAY, endsOn: A_MONDAY },
    })
    expect(created.statusCode).toBe(201)
    expect(created.json().overlappingConfirmedCount).toBe(1)

    const row = (await testDb().query<{ status: string }>('SELECT status FROM appointments WHERE id = $1', [apptId])).rows[0]
    expect(row?.status).toBe('CONFIRME')
  })

  it('deletes a closure, making its period bookable again', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const created = await app.inject({ method: 'POST', url: '/api/pro/closures', headers: { cookie }, payload: { startsOn: '2026-09-02' } })

    const deleted = await app.inject({ method: 'DELETE', url: `/api/pro/closures/${created.json().id}`, headers: { cookie } })
    expect(deleted.statusCode).toBe(204)

    const list = await app.inject({ method: 'GET', url: '/api/pro/closures', headers: { cookie } })
    expect(list.json().closures).toEqual([])
  })

  it('rejects writes while the subscription is cut', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness({ subscriptionStatus: 'COUPE' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({
      method: 'POST',
      url: '/api/pro/closures',
      headers: { cookie },
      payload: { startsOn: '2026-09-02' },
    })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: { code: 'READ_ONLY' } })
  })
})

describe('/api/pro/overview', () => {
  it('reports zero KPIs for a business with no appointments', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'GET', url: '/api/pro/overview', headers: { cookie } })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ todayConfirmedCount: 0, pendingCount: 0, weekBookingsCount: 0, fillRatePercent: 0 })
  })

  it('counts today confirmed and pending appointments (spec §12/§13.1)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const today = todayDateKey(DOUALA_OFFSET_MINUTES)
    await insertAppointment({ businessId, serviceId, status: 'CONFIRME', date: today, startMinutes: 9 * 60 })
    await insertAppointment({ businessId, serviceId, status: 'EN_ATTENTE', date: today, startMinutes: 11 * 60 })

    const response = await app.inject({ method: 'GET', url: '/api/pro/overview', headers: { cookie } })
    const body = response.json()
    expect(body.todayConfirmedCount).toBe(1)
    expect(body.pendingCount).toBe(1)
    expect(body.weekBookingsCount).toBeGreaterThanOrEqual(2)
  })

  it('computes the week fill rate from booked minutes over open minutes (spec §12)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    // Monday is always open in the fixture (08:00-19:00, minus the 12:00-13:00 lunch), whatever
    // the real current day happens to be when this test runs.
    const monday = addDays(todayDateKey(DOUALA_OFFSET_MINUTES), -weekdayMondayFirst(todayDateKey(DOUALA_OFFSET_MINUTES)))
    await insertAppointment({ businessId, serviceId, status: 'CONFIRME', date: monday, startMinutes: 9 * 60, durationMinutes: 30 })

    const response = await app.inject({ method: 'GET', url: '/api/pro/overview', headers: { cookie } })
    // Mon-Sat 08:00-19:00 minus 1h lunch = 600 open min/day * 6 open days = 3600 min/week; 30 booked.
    expect(response.json().fillRatePercent).toBe(Math.round((30 / 3600) * 100))
  })
})

describe('/api/pro/agenda', () => {
  it('rejects an invalid date', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'GET', url: '/api/pro/agenda?view=day&date=not-a-date', headers: { cookie } })
    expect(response.statusCode).toBe(400)
  })

  it('reports a closed day with no rows', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const sunday = addDays(A_MONDAY, 6)

    const response = await app.inject({ method: 'GET', url: `/api/pro/agenda?view=day&date=${sunday}`, headers: { cookie } })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ view: 'day', date: sunday, isClosed: true, rows: [] })
  })

  it('places an appointment in its hour row and skips the lunch-hour row (spec §12)', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    await insertAppointment({ businessId, serviceId, status: 'CONFIRME', date: A_MONDAY, startMinutes: 9 * 60 + 15, durationMinutes: 30 })

    const response = await app.inject({ method: 'GET', url: `/api/pro/agenda?view=day&date=${A_MONDAY}`, headers: { cookie } })
    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body.isClosed).toBe(false)
    const row9 = body.rows.find((r: { time: string }) => r.time === '09:00')
    expect(row9.appointments).toHaveLength(1)
    expect(row9.appointments[0].client.name).toBe('Client Test')
    expect(body.rows.find((r: { time: string }) => r.time === '12:00')).toBeUndefined()
  })

  it('returns a 7-day week grid with appointments in their day/hour cell', async () => {
    const { app } = buildTestApp()
    const { businessId, serviceId, ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)
    await insertAppointment({ businessId, serviceId, status: 'CONFIRME', date: A_MONDAY, startMinutes: 9 * 60, durationMinutes: 30 })

    const response = await app.inject({ method: 'GET', url: `/api/pro/agenda?view=week&date=${A_MONDAY}`, headers: { cookie } })
    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body.weekStart).toBe(A_MONDAY)
    expect(body.days).toHaveLength(7)
    expect(body.days[6].isClosed).toBe(true)

    const row9 = body.rows.find((r: { time: string }) => r.time === '09:00')
    expect(row9.cells[0].appointments).toHaveLength(1)
    expect(row9.cells[1].appointments).toHaveLength(0)
  })
})
