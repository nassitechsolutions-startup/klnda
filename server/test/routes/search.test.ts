import { describe, expect, it } from 'vitest'
import { createTestBusiness } from '../helpers/fixtures.js'
import { buildTestApp } from '../helpers/testApp.js'
import { testDb } from '../helpers/testDb.js'

interface SearchResult {
  slug: string
  name: string
  area: string
  city: string
  distanceKm: number | null
  nextSlotAt: string | null
  services: string[]
  imageUrl: string | null
}

async function search(app: ReturnType<typeof buildTestApp>['app'], query: string) {
  const response = await app.inject({ method: 'GET', url: `/api/search${query}` })
  expect(response.statusCode).toBe(200)
  return response.json() as { total: number; nextCursor: string | null; businesses: SearchResult[] }
}

/** Places a business on the map and gives it a city nobody else in the suite uses. */
async function locate(businessId: string, opts: { city: string; area: string; lat?: number; lng?: number }) {
  await testDb().query('UPDATE businesses SET city = $2, area = $3, lat = $4, lng = $5 WHERE id = $1', [
    businessId,
    opts.city,
    opts.area,
    opts.lat ?? null,
    opts.lng ?? null,
  ])
}

/**
 * Inserts `count` indexable businesses in a handful of statements rather than a handful per
 * business.
 *
 * The pagination case needs seven of them, and createTestBusiness costs several round trips
 * each. Against a remote database that is minutes, not seconds, so this bulk path keeps the test
 * about the pagination rule instead of about connection latency.
 */
async function createIndexableBusinesses(count: number, city: string): Promise<string[]> {
  const db = testDb()
  const run = `bulk-${Date.now()}-${Math.floor(Math.random() * 100000)}`

  const category = await db.query<{ id: number }>(
    `INSERT INTO business_categories (slug, name_fr, name_en, icon) VALUES ($1, 'Test ' || $1::text, 'Test', 'scissors') RETURNING id`,
    [`cat-${run}`],
  )
  // One owner per business, as the product allows (migration 0016), still in one statement.
  const owners = await db.query<{ id: string }>(
    `INSERT INTO users (role, full_name, email, password_hash, cgu_accepted_at)
     SELECT 'business_owner', 'Bulk Owner', 'owner-' || $1 || '-' || i || '@klnda.test', 'x', now()
       FROM generate_series(1, $2) AS i
     ORDER BY i
     RETURNING id`,
    [run, count],
  )

  const businesses = await db.query<{ id: string; slug: string }>(
    `INSERT INTO businesses (
       public_ref, slug, owner_user_id, legal_name, category_id, address, area, city,
       phone_e164, email, owner_full_name, kyc_status, rccm, niu
     )
     SELECT 'KL-' || $1 || '-' || i, 'salon-' || $1 || '-' || i, ($2::uuid[])[i],
            'Salon ' || lpad(i::text, 2, '0'), $3, 'Rue Test', 'Centre', $4,
            '+237600000000', 'biz-' || $1 || '-' || i || '@klnda.test', 'Bulk Owner',
            'VALIDE', 'RC/DLA/2024/B/1187', 'P042800001K'
       FROM generate_series(1, $5) AS i
     RETURNING id, slug`,
    [run, owners.rows.map((row) => row.id), category.rows[0]?.id, city, count],
  )
  const ids = businesses.rows.map((row) => row.id)

  // current_period_end, not just a status: §11.2's indexing rule reads the entitlement, and an
  // ACTIF row with no period is a row the product never creates (applyPaymentSuccess always writes
  // one). Without it these businesses are correctly treated as lapsed and vanish from search.
  await db.query(
    `INSERT INTO subscriptions (business_id, plan, status, current_period_end)
     SELECT id, 'trial', 'ACTIF', now() + interval '30 days' FROM unnest($1::uuid[]) AS id`,
    [ids],
  )
  await db.query(
    `INSERT INTO services (business_id, name, duration_minutes, price_xaf, position)
     SELECT id, 'Coupe', 30, 5000, 0 FROM unnest($1::uuid[]) AS id`,
    [ids],
  )
  await db.query(
    `INSERT INTO business_hours (business_id, weekday, is_closed, opens_at, closes_at)
     SELECT id, w, w = 6,
            CASE WHEN w = 6 THEN NULL ELSE '08:00'::time END,
            CASE WHEN w = 6 THEN NULL ELSE '19:00'::time END
       FROM unnest($1::uuid[]) AS id, generate_series(0, 6) AS w`,
    [ids],
  )

  return businesses.rows.map((row) => row.slug)
}

describe('GET /api/search — the indexing rule of §11.2', () => {
  // "Seules les entreprises VALIDE non bannies, avec abonnement non coupé et au moins un service
  // actif, sont indexées." Each clause gets its own case, because each is one SQL predicate that
  // a later refactor could drop without any other test noticing.
  it('indexes a validated business with an active service', async () => {
    const { app } = buildTestApp()
    const city = `Ville-${Date.now()}`
    const business = await createTestBusiness({ kycStatus: 'VALIDE' })
    await locate(business.businessId, { city, area: 'Centre' })

    const results = await search(app, `?city=${encodeURIComponent(city)}`)

    expect(results.businesses.map((b) => b.slug)).toContain(business.slug)
  })

  it.each(['ATTENTE', 'REJETE', 'SUSPENDU'] as const)('excludes a business whose KYC is %s', async (kycStatus) => {
    const { app } = buildTestApp()
    const city = `Ville-${Date.now()}-${kycStatus}`
    const business = await createTestBusiness({ kycStatus })
    await locate(business.businessId, { city, area: 'Centre' })

    const results = await search(app, `?city=${encodeURIComponent(city)}`)

    expect(results.businesses).toHaveLength(0)
  })

  it('excludes a banned business', async () => {
    const { app } = buildTestApp()
    const city = `Ville-${Date.now()}-ban`
    const business = await createTestBusiness({ kycStatus: 'VALIDE' })
    await locate(business.businessId, { city, area: 'Centre' })
    await testDb().query('UPDATE businesses SET banned_at = now() WHERE id = $1', [business.businessId])

    const results = await search(app, `?city=${encodeURIComponent(city)}`)

    expect(results.businesses).toHaveLength(0)
  })

  // §9.7: a cut subscription keeps the page online but stops it being promoted in search.
  it('excludes a business whose subscription is cut', async () => {
    const { app } = buildTestApp()
    const city = `Ville-${Date.now()}-coupe`
    const business = await createTestBusiness({ kycStatus: 'VALIDE', subscriptionStatus: 'COUPE' })
    await locate(business.businessId, { city, area: 'Centre' })

    const results = await search(app, `?city=${encodeURIComponent(city)}`)

    expect(results.businesses).toHaveLength(0)
  })

  /**
   * The three states that used to be indexed because nothing had moved their status yet.
   *
   * `excludes a business whose subscription is cut` above only proves COUPE is filtered, which was
   * true before any of this — and lib/entitlement.ts's own tests prove the SQL fragment is right
   * without proving search *uses* it. These do: drop the predicate from CANDIDATES_SQL and they
   * fail.
   */
  it.each([
    ['a trial that has ended', { subscriptionStatus: 'ESSAI' as const, dates: { trialEndsAt: new Date(Date.now() - 86_400_000) } }],
    ['a renewal that lapsed long ago', { subscriptionStatus: 'ACTIF' as const, dates: { currentPeriodEnd: new Date(Date.now() - 60 * 86_400_000) } }],
    ['a cancellation past its paid period', { subscriptionStatus: 'RESILIE' as const, dates: { accessEndsAt: new Date(Date.now() - 86_400_000) } }],
  ])('excludes %s, even though no job has moved its status', async (_name, setup) => {
    const { app } = buildTestApp()
    const city = `Ville-${Date.now()}-${Math.floor(Math.random() * 100000)}`
    const business = await createTestBusiness({
      kycStatus: 'VALIDE',
      subscriptionStatus: setup.subscriptionStatus,
      subscriptionDates: setup.dates,
    })
    await locate(business.businessId, { city, area: 'Centre' })

    const results = await search(app, `?city=${encodeURIComponent(city)}`)

    expect(results.businesses).toHaveLength(0)
  })

  // The same states, still inside their window, stay indexed — the rule has to be a boundary and
  // not a blanket refusal.
  it('still indexes a trial that is running', async () => {
    const { app } = buildTestApp()
    const city = `Ville-${Date.now()}-essai`
    const business = await createTestBusiness({ kycStatus: 'VALIDE', subscriptionStatus: 'ESSAI' })
    await locate(business.businessId, { city, area: 'Centre' })

    const results = await search(app, `?city=${encodeURIComponent(city)}`)

    expect(results.businesses).toHaveLength(1)
  })

  it('excludes a business whose only service is archived', async () => {
    const { app } = buildTestApp()
    const city = `Ville-${Date.now()}-nosvc`
    const business = await createTestBusiness({ kycStatus: 'VALIDE' })
    await locate(business.businessId, { city, area: 'Centre' })
    await testDb().query('UPDATE services SET archived_at = now() WHERE business_id = $1', [business.businessId])

    const results = await search(app, `?city=${encodeURIComponent(city)}`)

    expect(results.businesses).toHaveLength(0)
  })
})

describe('GET /api/search — filters', () => {
  it('filters by city without being tripped by an accent', async () => {
    const { app } = buildTestApp()
    const suffix = Date.now()
    const business = await createTestBusiness({ kycStatus: 'VALIDE' })
    await locate(business.businessId, { city: `Yaoundé-${suffix}`, area: 'Bastos' })

    const accented = await search(app, `?city=${encodeURIComponent(`Yaoundé-${suffix}`)}`)
    const plain = await search(app, `?city=${encodeURIComponent(`Yaounde-${suffix}`)}`)

    expect(accented.businesses.map((b) => b.slug)).toContain(business.slug)
    expect(plain.businesses.map((b) => b.slug)).toContain(business.slug)
  })

  it('filters by area', async () => {
    const { app } = buildTestApp()
    const city = `Ville-${Date.now()}-area`
    const akwa = await createTestBusiness({ kycStatus: 'VALIDE' })
    const bonapriso = await createTestBusiness({ kycStatus: 'VALIDE' })
    await locate(akwa.businessId, { city, area: 'Akwa' })
    await locate(bonapriso.businessId, { city, area: 'Bonapriso' })

    const results = await search(app, `?city=${encodeURIComponent(city)}&area=Akwa`)

    expect(results.businesses.map((b) => b.slug)).toEqual([akwa.slug])
  })

  // "Tout" is the default chip of §11.1 and must mean no filter, not a category literally named
  // "all" that matches nothing.
  it('treats category=all as no filter at all', async () => {
    const { app } = buildTestApp()
    const city = `Ville-${Date.now()}-all`
    const business = await createTestBusiness({ kycStatus: 'VALIDE' })
    await locate(business.businessId, { city, area: 'Centre' })

    const results = await search(app, `?city=${encodeURIComponent(city)}&category=all`)

    expect(results.businesses.map((b) => b.slug)).toContain(business.slug)
  })

  // A text query filters as well as ranks: without this, searching "plomberie" in a city of
  // salons would return every salon, ordered by distance.
  it('drops results that match the query on nothing', async () => {
    const { app } = buildTestApp()
    const city = `Ville-${Date.now()}-q`
    const business = await createTestBusiness({ kycStatus: 'VALIDE' })
    await locate(business.businessId, { city, area: 'Centre' })

    const noMatch = await search(app, `?city=${encodeURIComponent(city)}&q=plomberie`)

    expect(noMatch.businesses).toHaveLength(0)
    expect(noMatch.total).toBe(0)
  })
})

describe('GET /api/search — distance', () => {
  it('measures from the client position when one is given', async () => {
    const { app } = buildTestApp()
    const city = `Ville-${Date.now()}-dist`
    const near = await createTestBusiness({ kycStatus: 'VALIDE' })
    const far = await createTestBusiness({ kycStatus: 'VALIDE' })
    await locate(near.businessId, { city, area: 'Akwa', lat: 4.05, lng: 9.77 })
    await locate(far.businessId, { city, area: 'Bonaberi', lat: 3.85, lng: 11.5 })

    const results = await search(app, `?city=${encodeURIComponent(city)}&lat=4.05&lng=9.77&sort=proximity`)

    expect(results.businesses[0]?.slug).toBe(near.slug)
    expect(results.businesses[0]?.distanceKm).toBeLessThan(1)
    expect(results.businesses[1]?.distanceKm).toBeGreaterThan(100)
  })

  // Rather than inventing a position from a table of city centres that would rot.
  it('omits the distance when nothing has coordinates', async () => {
    const { app } = buildTestApp()
    const city = `Ville-${Date.now()}-nocoord`
    const business = await createTestBusiness({ kycStatus: 'VALIDE' })
    await locate(business.businessId, { city, area: 'Centre' })

    const results = await search(app, `?city=${encodeURIComponent(city)}`)

    expect(results.businesses[0]?.distanceKm).toBeNull()
  })
})

describe('GET /api/search — the card payload of §11.2', () => {
  it('carries what a result card renders', async () => {
    const { app } = buildTestApp()
    const city = `Ville-${Date.now()}-card`
    const business = await createTestBusiness({ kycStatus: 'VALIDE' })
    await locate(business.businessId, { city, area: 'Akwa', lat: 4.05, lng: 9.77 })

    const results = await search(app, `?city=${encodeURIComponent(city)}`)
    const card = results.businesses[0]

    expect(card?.slug).toBe(business.slug)
    expect(card?.name).toBeTruthy()
    expect(card?.area).toBe('Akwa')
    expect(card?.city).toBe(city)
    expect(card?.services.length).toBeGreaterThan(0)
    // "2-3 services représentatifs" — never the whole catalogue.
    expect(card?.services.length).toBeLessThanOrEqual(3)
  })

  // Trigger (c) of §11.3: the column is null until something computes it, and a search must not
  // report "no availability" simply because nothing has run yet.
  it('computes the next slot on read when the stored value is missing', async () => {
    const { app } = buildTestApp()
    const city = `Ville-${Date.now()}-next`
    const business = await createTestBusiness({ kycStatus: 'VALIDE' })
    await locate(business.businessId, { city, area: 'Centre' })
    await testDb().query('UPDATE businesses SET next_available_at = NULL WHERE id = $1', [business.businessId])

    const results = await search(app, `?city=${encodeURIComponent(city)}`)

    expect(results.businesses[0]?.nextSlotAt).toBeTruthy()
    const stored = await testDb().query<{ next_available_at: Date | null }>(
      'SELECT next_available_at FROM businesses WHERE id = $1',
      [business.businessId],
    )
    expect(stored.rows[0]?.next_available_at).not.toBeNull()
  })
})

describe('GET /api/search — pagination of §11.1', () => {
  it('serves five results then three, and stops', async () => {
    const { app } = buildTestApp()
    const city = `Ville-${Date.now()}-page`
    await createIndexableBusinesses(7, city)

    const first = await search(app, `?city=${encodeURIComponent(city)}&sort=name`)
    expect(first.total).toBe(7)
    expect(first.businesses).toHaveLength(5)
    expect(first.nextCursor).toBeTruthy()

    const second = await search(app, `?city=${encodeURIComponent(city)}&sort=name&cursor=${encodeURIComponent(first.nextCursor!)}`)
    expect(second.businesses).toHaveLength(2)
    // Nothing left, so no cursor — a client cannot be sent back to page one by accident.
    expect(second.nextCursor).toBeNull()

    // The two pages must not overlap, which is what the total ordering is for.
    const slugs = [...first.businesses, ...second.businesses].map((b) => b.slug)
    expect(new Set(slugs).size).toBe(7)
  })

  it('restarts from the first page on a malformed cursor', async () => {
    const { app } = buildTestApp()
    const city = `Ville-${Date.now()}-badcursor`
    const business = await createTestBusiness({ kycStatus: 'VALIDE' })
    await locate(business.businessId, { city, area: 'Centre' })

    const results = await search(app, `?city=${encodeURIComponent(city)}&cursor=nonsense`)

    expect(results.businesses.map((b) => b.slug)).toContain(business.slug)
  })
})

describe('GET /api/search — contract', () => {
  it('answers without a session', async () => {
    const { app } = buildTestApp()

    const response = await app.inject({ method: 'GET', url: '/api/search' })

    expect(response.statusCode).toBe(200)
  })

  it('echoes the applied filters so the empty state can widen the search', async () => {
    const { app } = buildTestApp()

    const response = await app.inject({ method: 'GET', url: '/api/search?city=Douala&q=tresses&availability=today&sort=name' })

    expect(response.json().appliedFilters).toEqual({
      q: 'tresses',
      city: 'Douala',
      area: null,
      category: null,
      availability: 'today',
      sort: 'name',
    })
  })

  it('rejects an out-of-range coordinate', async () => {
    const { app } = buildTestApp()

    const response = await app.inject({ method: 'GET', url: '/api/search?lat=200&lng=0' })

    expect(response.statusCode).toBe(400)
  })
})
