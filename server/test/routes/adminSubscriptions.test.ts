import { describe, expect, it } from 'vitest'
import { createAdminSession, createTestBusiness, createVerifiedClientSession } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'
import { buildTestApp } from '../helpers/testApp.js'

async function subscriptionIdFor(businessId: string): Promise<string> {
  const result = await testDb().query<{ id: string }>('SELECT id FROM subscriptions WHERE business_id = $1', [businessId])
  const id = result.rows[0]?.id
  if (!id) throw new Error('no subscription row for business')
  return id
}

describe('GET /api/admin/subscriptions', () => {
  it('requires a session', async () => {
    const { app } = buildTestApp()
    const response = await app.inject({ method: 'GET', url: '/api/admin/subscriptions' })
    expect(response.statusCode).toBe(401)
  })

  it('rejects a non-admin account', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createVerifiedClientSession(app)
    const response = await app.inject({ method: 'GET', url: '/api/admin/subscriptions', headers: { cookie } })
    expect(response.statusCode).toBe(403)
  })

  it('filters by status and counts each status across the whole set (spec §13.1)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)

    const before = (await app.inject({ method: 'GET', url: '/api/admin/subscriptions', headers: { cookie } })).json()
    await createTestBusiness({ subscriptionStatus: 'IMPAYE' })

    const after = (await app.inject({ method: 'GET', url: '/api/admin/subscriptions', headers: { cookie } })).json()
    expect(after.counts.all).toBe(before.counts.all + 1)
    expect(after.counts.IMPAYE).toBe(before.counts.IMPAYE + 1)
    expect(after.kpis.impayeCount).toBe(after.counts.IMPAYE)

    const filtered = (await app.inject({ method: 'GET', url: '/api/admin/subscriptions?status=IMPAYE', headers: { cookie } })).json()
    expect(filtered.subscriptions.every((s: { status: string }) => s.status === 'IMPAYE')).toBe(true)
  })

  it('reports the late-days delta for an overdue subscription', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ subscriptionStatus: 'IMPAYE' })
    await testDb().query(`UPDATE subscriptions SET past_due_since = current_date - 5 WHERE business_id = $1`, [businessId])

    const body = (await app.inject({ method: 'GET', url: '/api/admin/subscriptions?status=IMPAYE', headers: { cookie } })).json()
    const row = body.subscriptions.find((s: { businessId: string }) => s.businessId === businessId)
    expect(row.lateDays).toBeGreaterThanOrEqual(5)
  })
})

describe('GET /api/admin/subscriptions/:id', () => {
  it('returns the subscription with its payment history', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness()
    const subId = await subscriptionIdFor(businessId)
    await testDb().query(
      `INSERT INTO payments (subscription_id, business_id, provider, provider_ref, amount_xaf, period_label, status, paid_at, idempotency_key)
       VALUES ($1, $2, 'kpay', 'MM-1234567', 12000, 'août 2026', 'PAYE', now(), gen_random_uuid())`,
      [subId, businessId],
    )

    const response = await app.inject({ method: 'GET', url: `/api/admin/subscriptions/${subId}`, headers: { cookie } })
    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body.businessId).toBe(businessId)
    expect(body.payments).toHaveLength(1)
    expect(body.payments[0]).toMatchObject({ ref: 'MM-1234567', amountXaf: 12000, status: 'PAYE' })
  })

  it('404s for an unknown subscription', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/subscriptions/00000000-0000-0000-0000-000000000000',
      headers: { cookie },
    })
    expect(response.statusCode).toBe(404)
  })
})

describe('POST /api/admin/subscriptions/:id/relance', () => {
  it('rejects a subscription that is not impayé', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ subscriptionStatus: 'ACTIF' })
    const subId = await subscriptionIdFor(businessId)

    const response = await app.inject({ method: 'POST', url: `/api/admin/subscriptions/${subId}/relance`, headers: { cookie } })
    expect(response.statusCode).toBe(409)
  })

  it('succeeds for an impayé subscription without changing its state (spec §10.5 stub)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ subscriptionStatus: 'IMPAYE' })
    const subId = await subscriptionIdFor(businessId)

    const response = await app.inject({ method: 'POST', url: `/api/admin/subscriptions/${subId}/relance`, headers: { cookie } })
    expect(response.statusCode).toBe(200)

    const sub = (await testDb().query<{ status: string }>('SELECT status FROM subscriptions WHERE id = $1', [subId])).rows[0]
    expect(sub?.status).toBe('IMPAYE')
  })
})

describe('POST /api/admin/subscriptions/:id/cut-access', () => {
  it('sets status to COUPE and logs the moderation action (spec §10.5)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ subscriptionStatus: 'IMPAYE' })
    const subId = await subscriptionIdFor(businessId)

    const response = await app.inject({
      method: 'POST',
      url: `/api/admin/subscriptions/${subId}/cut-access`,
      headers: { cookie },
      payload: { reason: 'Deux prélèvements échoués.' },
    })
    expect(response.statusCode).toBe(200)

    const sub = (await testDb().query<{ status: string; cut_off_at: Date | null }>('SELECT status, cut_off_at FROM subscriptions WHERE id = $1', [subId]))
      .rows[0]
    expect(sub?.status).toBe('COUPE')
    expect(sub?.cut_off_at).not.toBeNull()

    const log = (await testDb().query<{ action: string; target_type: string }>('SELECT action, target_type FROM moderation_log WHERE target_id = $1', [subId]))
      .rows[0]
    expect(log).toMatchObject({ action: 'cut_access', target_type: 'subscription' })
  })

  it('accepts an empty reason (not a mandatory field per spec §5.7)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ subscriptionStatus: 'ACTIF' })
    const subId = await subscriptionIdFor(businessId)

    const response = await app.inject({ method: 'POST', url: `/api/admin/subscriptions/${subId}/cut-access`, headers: { cookie } })
    expect(response.statusCode).toBe(200)
  })

  it('rejects an already-cut subscription', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId } = await createTestBusiness({ subscriptionStatus: 'COUPE' })
    const subId = await subscriptionIdFor(businessId)

    const response = await app.inject({ method: 'POST', url: `/api/admin/subscriptions/${subId}/cut-access`, headers: { cookie } })
    expect(response.statusCode).toBe(409)
  })
})
