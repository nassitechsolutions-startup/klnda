import { describe, expect, it } from 'vitest'
import { localPartsToUtc } from '../../src/lib/timezone.js'
import { testDb } from '../helpers/testDb.js'
import { buildTestApp } from '../helpers/testApp.js'

// Africa/Douala is UTC+1 (klnda-spec.md §17 #24) — matches the fixed offset businessRoutes uses.
const DOUALA_OFFSET_MINUTES = 60

function unique(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

interface BusinessFixtureOptions {
  kycStatus?: 'ATTENTE' | 'VALIDE' | 'REJETE' | 'SUSPENDU' | 'BANNI'
  subscriptionStatus?: 'ESSAI' | 'ACTIF' | 'IMPAYE' | 'COUPE' | 'RESILIE' | 'EXPIRE'
  bufferMinutes?: number
  bannedAt?: Date
}

// Mon-Sat 08:00-19:00, Sunday closed — the spec's own §12.1 defaults, minus the Fri/Sat
// variations (irrelevant to what these tests exercise).
async function createTestBusiness(opts: BusinessFixtureOptions = {}) {
  const db = testDb()
  const id = unique()

  const categoryResult = await db.query<{ id: number }>(
    `INSERT INTO business_categories (slug, name_fr, name_en, icon) VALUES ($1, 'Test', 'Test', 'scissors') RETURNING id`,
    [`cat-${id}`],
  )
  const categoryId = categoryResult.rows[0]?.id
  if (!categoryId) throw new Error('category insert returned no row')

  const ownerResult = await db.query<{ id: string }>(
    `INSERT INTO users (role, full_name, email, password_hash, cgu_accepted_at)
     VALUES ('business_owner', 'Test Owner', $1, 'x', now()) RETURNING id`,
    [`owner-${id}@klnda.test`],
  )
  const ownerId = ownerResult.rows[0]?.id
  if (!ownerId) throw new Error('owner insert returned no row')

  const businessResult = await db.query<{ id: string; slug: string }>(
    `INSERT INTO businesses (
       public_ref, slug, owner_user_id, legal_name, category_id, address, area, city,
       phone_e164, email, owner_full_name, kyc_status, banned_at
     )
     VALUES ($1, $2, $3, 'Test Salon', $4, 'Rue Test', 'Bonapriso', 'Douala', '+237600000000', $5, 'Test Owner', $6, $7)
     RETURNING id, slug`,
    [`KL-${id}`, `salon-${id}`, ownerId, categoryId, `biz-${id}@klnda.test`, opts.kycStatus ?? 'VALIDE', opts.bannedAt ?? null],
  )
  const row = businessResult.rows[0]
  if (!row) throw new Error('business insert returned no row')

  if (opts.bufferMinutes !== undefined) {
    await db.query('UPDATE businesses SET buffer_minutes = $1 WHERE id = $2', [opts.bufferMinutes, row.id])
  }

  await db.query(
    `INSERT INTO subscriptions (business_id, plan, status) VALUES ($1, 'trial', $2)`,
    [row.id, opts.subscriptionStatus ?? 'ACTIF'],
  )

  for (let weekday = 0; weekday <= 6; weekday++) {
    const isClosed = weekday === 6
    await db.query(
      `INSERT INTO business_hours (business_id, weekday, is_closed, opens_at, closes_at) VALUES ($1, $2, $3, $4, $5)`,
      [row.id, weekday, isClosed, isClosed ? null : '08:00', isClosed ? null : '19:00'],
    )
  }

  const serviceResult = await db.query<{ id: string }>(
    `INSERT INTO services (business_id, name, duration_minutes, price_xaf, position) VALUES ($1, 'Coupe', 30, 5000, 0) RETURNING id`,
    [row.id],
  )
  const serviceId = serviceResult.rows[0]?.id
  if (!serviceId) throw new Error('service insert returned no row')

  return { businessId: row.id, slug: row.slug, serviceId, ownerId }
}

// A known Monday, so tests don't depend on whatever day `npm test` happens to run on.
const A_MONDAY = '2026-08-10'

describe('GET /api/businesses/:slug', () => {
  it('returns the public profile with its active services', async () => {
    const { app } = buildTestApp()
    const { slug } = await createTestBusiness()

    const response = await app.inject({ method: 'GET', url: `/api/businesses/${slug}` })
    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body.slug).toBe(slug)
    expect(body.name).toBe('Test Salon')
    expect(body.bookable).toBe(true)
    expect(body.services).toEqual([expect.objectContaining({ name: 'Coupe', durationMinutes: 30, priceXaf: 5000 })])
  })

  it('reports bookable: false for a suspended business, without hiding the page (spec §9.7)', async () => {
    const { app } = buildTestApp()
    const { slug } = await createTestBusiness({ kycStatus: 'SUSPENDU' })

    const response = await app.inject({ method: 'GET', url: `/api/businesses/${slug}` })
    expect(response.statusCode).toBe(200)
    expect(response.json().bookable).toBe(false)
  })

  it('reports bookable: false once the subscription is cut, without hiding the page (spec §17 #12)', async () => {
    const { app } = buildTestApp()
    const { slug } = await createTestBusiness({ subscriptionStatus: 'COUPE' })

    const response = await app.inject({ method: 'GET', url: `/api/businesses/${slug}` })
    expect(response.statusCode).toBe(200)
    expect(response.json().bookable).toBe(false)
  })

  it.each(['ATTENTE', 'REJETE', 'BANNI'] as const)('returns 404 while kyc_status is %s (spec §9.0/§9.6)', async (kycStatus) => {
    const { app } = buildTestApp()
    const { slug } = await createTestBusiness({ kycStatus })

    const response = await app.inject({ method: 'GET', url: `/api/businesses/${slug}` })
    expect(response.statusCode).toBe(404)
  })

  it('returns 404 for an unknown slug', async () => {
    const { app } = buildTestApp()
    const response = await app.inject({ method: 'GET', url: '/api/businesses/does-not-exist' })
    expect(response.statusCode).toBe(404)
  })
})

describe('GET /api/businesses/:slug/availability', () => {
  it('requires service_id', async () => {
    const { app } = buildTestApp()
    const { slug } = await createTestBusiness()

    const response = await app.inject({ method: 'GET', url: `/api/businesses/${slug}/availability?from=${A_MONDAY}` })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'REQUIRED', field: 'serviceId' } })
  })

  it('returns a full week of days with a 30-minute grid honoring hours and lunch', async () => {
    const { app } = buildTestApp()
    const { slug, serviceId } = await createTestBusiness()

    const response = await app.inject({
      method: 'GET',
      url: `/api/businesses/${slug}/availability?service_id=${serviceId}&from=${A_MONDAY}&days=7`,
    })
    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body.bookable).toBe(true)
    expect(body.days).toHaveLength(7)

    const monday = body.days[0]
    expect(monday).toMatchObject({ date: A_MONDAY, weekday: 0, isClosed: false })
    expect(monday.slots[0]).toEqual({ time: '08:00', available: true })
    expect(monday.slots.find((s: { time: string }) => s.time === '12:00')).toEqual({ time: '12:00', available: false })

    const sunday = body.days[6]
    expect(sunday).toMatchObject({ weekday: 6, isClosed: true, freeCount: 0, slots: [] })
  })

  it('marks a closure period as closed and excludes it from bookable days', async () => {
    const { app } = buildTestApp()
    const db = testDb()
    const { slug, serviceId, businessId } = await createTestBusiness()
    await db.query(
      `INSERT INTO business_closures (business_id, starts_on, ends_on, reason) VALUES ($1, $2, $2, 'Congés')`,
      [businessId, A_MONDAY],
    )

    const response = await app.inject({
      method: 'GET',
      url: `/api/businesses/${slug}/availability?service_id=${serviceId}&from=${A_MONDAY}&days=2`,
    })
    const body = response.json()
    expect(body.days[0]).toMatchObject({ date: A_MONDAY, isClosed: true, closureReason: 'Congés', freeCount: 0 })
    expect(body.days[1]).toMatchObject({ isClosed: false })
  })

  it('blocks the slots an existing appointment holds, buffer included both sides (spec §12.2/§17 #2)', async () => {
    const { app } = buildTestApp()
    const db = testDb()
    const { slug, serviceId, businessId, ownerId } = await createTestBusiness()

    // An EN_ATTENTE appointment 10:00-10:30 local should block 09:40-10:40 for a new 30-min service.
    const startsAt = localPartsToUtc(A_MONDAY, 10 * 60, DOUALA_OFFSET_MINUTES)
    const endsAt = localPartsToUtc(A_MONDAY, 10 * 60 + 30, DOUALA_OFFSET_MINUTES)
    await db.query(
      `INSERT INTO appointments (
         public_ref, business_id, client_user_id, service_id, service_name_snapshot,
         duration_minutes, price_xaf, buffer_minutes, client_name_snapshot, client_phone_snapshot,
         status, starts_at, ends_at
       )
       VALUES ('KLN-TEST', $1, $2, $3, 'Coupe', 30, 5000, 10, 'Client Test', '+237600000001',
               'EN_ATTENTE', $4, $5)`,
      [businessId, ownerId, serviceId, startsAt, endsAt],
    )

    const response = await app.inject({
      method: 'GET',
      url: `/api/businesses/${slug}/availability?service_id=${serviceId}&from=${A_MONDAY}&days=1`,
    })
    // The public grid only offers 30-minute marks (spec §12.1), so the boundary is checked at
    // that granularity, not at the exact minute the buffer math turns on the slot.
    const slots: { time: string; available: boolean }[] = response.json().days[0].slots
    const byTime = Object.fromEntries(slots.map((s) => [s.time, s.available]))
    expect(byTime['09:00']).toBe(true) // ends 09:30, +10 min buffer reaches 09:40, well clear
    expect(byTime['09:30']).toBe(false) // ends 10:00, +buffer = 10:10 > existing start -> too late
    expect(byTime['10:00']).toBe(false)
    expect(byTime['10:30']).toBe(false) // starts before existing end (10:30) + buffer (10:40)
    expect(byTime['11:00']).toBe(true)
  })

  it('a REFUSE appointment does not hold the slot (spec §17 #5)', async () => {
    const { app } = buildTestApp()
    const db = testDb()
    const { slug, serviceId, businessId, ownerId } = await createTestBusiness()

    const startsAt = localPartsToUtc(A_MONDAY, 10 * 60, DOUALA_OFFSET_MINUTES)
    const endsAt = localPartsToUtc(A_MONDAY, 10 * 60 + 30, DOUALA_OFFSET_MINUTES)
    await db.query(
      `INSERT INTO appointments (
         public_ref, business_id, client_user_id, service_id, service_name_snapshot,
         duration_minutes, price_xaf, buffer_minutes, client_name_snapshot, client_phone_snapshot,
         status, starts_at, ends_at
       )
       VALUES ('KLN-TEST2', $1, $2, $3, 'Coupe', 30, 5000, 10, 'Client Test', '+237600000001',
               'REFUSE', $4, $5)`,
      [businessId, ownerId, serviceId, startsAt, endsAt],
    )

    const response = await app.inject({
      method: 'GET',
      url: `/api/businesses/${slug}/availability?service_id=${serviceId}&from=${A_MONDAY}&days=1`,
    })
    const slots: { time: string; available: boolean }[] = response.json().days[0].slots
    expect(slots.find((s) => s.time === '10:00')?.available).toBe(true)
  })

  it('returns an empty grid without querying it when the business is not bookable', async () => {
    const { app } = buildTestApp()
    const { slug, serviceId } = await createTestBusiness({ subscriptionStatus: 'COUPE' })

    const response = await app.inject({
      method: 'GET',
      url: `/api/businesses/${slug}/availability?service_id=${serviceId}&from=${A_MONDAY}`,
    })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ bookable: false, days: [] })
  })

  it('404s for a service that does not belong to the business', async () => {
    const { app } = buildTestApp()
    const { slug } = await createTestBusiness()
    const other = await createTestBusiness()

    const response = await app.inject({
      method: 'GET',
      url: `/api/businesses/${slug}/availability?service_id=${other.serviceId}&from=${A_MONDAY}`,
    })
    expect(response.statusCode).toBe(404)
  })

  it('rejects a malformed from date', async () => {
    const { app } = buildTestApp()
    const { slug, serviceId } = await createTestBusiness()

    const response = await app.inject({
      method: 'GET',
      url: `/api/businesses/${slug}/availability?service_id=${serviceId}&from=not-a-date`,
    })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'INVALID_DATE', field: 'from' } })
  })

  it('clamps an out-of-range days parameter instead of erroring', async () => {
    const { app } = buildTestApp()
    const { slug, serviceId } = await createTestBusiness()

    const response = await app.inject({
      method: 'GET',
      url: `/api/businesses/${slug}/availability?service_id=${serviceId}&from=${A_MONDAY}&days=9999`,
    })
    expect(response.statusCode).toBe(200)
    expect(response.json().days).toHaveLength(31)
  })
})
