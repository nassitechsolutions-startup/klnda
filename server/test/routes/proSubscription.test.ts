import { describe, expect, it } from 'vitest'
import { createOwnerSession, createTestBusiness } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'
import { buildTestApp } from '../helpers/testApp.js'

describe('GET /api/pro/subscription', () => {
  it('lazily starts a trial when the business has no subscription row yet (spec §10.2)', async () => {
    const { app } = buildTestApp()
    const { businessId, ownerEmail } = await createTestBusiness()
    await testDb().query('DELETE FROM subscriptions WHERE business_id = $1', [businessId])
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'GET', url: '/api/pro/subscription', headers: { cookie } })
    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body.status).toBe('ESSAI')
    expect(body.plan).toBe('trial')
    expect(body.trialDaysLeft).toBeGreaterThan(0)
    expect(body.prices.monthlyXaf).toBeGreaterThan(0)
  })

  it('returns the existing subscription row without creating a second one', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness({ subscriptionStatus: 'IMPAYE' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'GET', url: '/api/pro/subscription', headers: { cookie } })
    expect(response.json().status).toBe('IMPAYE')
  })
})

describe('POST /api/pro/subscription/activate', () => {
  it('activates a plan and records a synthetic paid payment (spec §10.5 stub)', async () => {
    const { app } = buildTestApp()
    const { businessId, ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'monthly' } })
    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body.status).toBe('ACTIF')
    expect(body.plan).toBe('monthly')
    expect(body.amountXaf).toBeGreaterThan(0)
    expect(body.nextDueOn).toBeTruthy()

    const payments = await app.inject({ method: 'GET', url: '/api/pro/payments', headers: { cookie } })
    expect(payments.json().payments).toEqual([
      expect.objectContaining({ status: 'PAYE', amountXaf: body.amountXaf, hasReceipt: true }),
    ])

    const row = (await testDb().query<{ amount_xaf: number }>('SELECT amount_xaf FROM subscriptions WHERE business_id = $1', [businessId])).rows[0]
    expect(row?.amount_xaf).toBe(body.amountXaf)
  })

  it('rejects a plan other than monthly/yearly', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'trial' } })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'INVALID', field: 'plan' } })
  })

  it('blocks a suspended business', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness({ kycStatus: 'SUSPENDU' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'monthly' } })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: { code: 'READ_ONLY' } })
  })
})

describe('POST /api/pro/subscription/cancel', () => {
  it('cancels an active subscription, freezing previousPlan and accessEndsAt (spec §10.6)', async () => {
    const { app } = buildTestApp()
    const { businessId, ownerEmail } = await createTestBusiness()
    await testDb().query(
      `UPDATE subscriptions SET plan = 'yearly', status = 'ACTIF', current_period_end = now() + interval '1 year' WHERE business_id = $1`,
      [businessId],
    )
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/cancel', headers: { cookie } })
    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body.status).toBe('RESILIE')
    expect(body.previousPlan).toBe('yearly')
    expect(body.autoRenew).toBe(false)
    expect(body.accessEndsAt).toBeTruthy()
  })

  it('refuses to cancel a subscription that is not ACTIF', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/cancel', headers: { cookie } })
    expect(response.statusCode).toBe(409)
  })
})

describe('POST /api/pro/subscription/reactivate', () => {
  it('restores the previous plan without a new payment (spec §10.6)', async () => {
    const { app } = buildTestApp()
    const { businessId, ownerEmail } = await createTestBusiness()
    await testDb().query(`UPDATE subscriptions SET status = 'RESILIE', plan = 'monthly', previous_plan = 'yearly' WHERE business_id = $1`, [
      businessId,
    ])
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/reactivate', headers: { cookie } })
    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body.status).toBe('ACTIF')
    expect(body.plan).toBe('yearly')
    expect(body.autoRenew).toBe(true)

    const payments = await app.inject({ method: 'GET', url: '/api/pro/payments', headers: { cookie } })
    expect(payments.json().payments).toEqual([])
  })

  it('refuses to reactivate a subscription that is not RESILIE', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/reactivate', headers: { cookie } })
    expect(response.statusCode).toBe(409)
  })
})

describe('GET /api/pro/payments/:id/receipt', () => {
  it('serves a receipt for a paid payment and 404s otherwise (spec §10.5)', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
    const { cookie } = await createOwnerSession(app, ownerEmail)
    await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'monthly' } })
    const paymentId = (await app.inject({ method: 'GET', url: '/api/pro/payments', headers: { cookie } })).json().payments[0].id

    const receipt = await app.inject({ method: 'GET', url: `/api/pro/payments/${paymentId}/receipt`, headers: { cookie } })
    expect(receipt.statusCode).toBe(200)
    expect(receipt.body).toContain('klnda')

    const missing = await app.inject({ method: 'GET', url: '/api/pro/payments/00000000-0000-0000-0000-000000000000/receipt', headers: { cookie } })
    expect(missing.statusCode).toBe(404)
  })
})
