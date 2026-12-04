import { describe, expect, it } from 'vitest'
import { createAdminSession, createTestBusiness, createVerifiedClientSession, unique } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'
import { buildTestApp } from '../helpers/testApp.js'

describe('GET /api/admin/overview', () => {
  it('requires a session', async () => {
    const { app } = buildTestApp()
    const response = await app.inject({ method: 'GET', url: '/api/admin/overview' })
    expect(response.statusCode).toBe(401)
  })

  it('rejects a non-admin account', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createVerifiedClientSession(app)
    const response = await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie } })
    expect(response.statusCode).toBe(403)
  })

  it('blocks an admin who still has a forced password change pending (spec §6.5)', async () => {
    const { app } = buildTestApp()
    const { cookie, email } = await createAdminSession(app)
    await testDb().query('UPDATE users SET must_change_password = true WHERE email = $1', [email])

    const response = await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie } })
    expect(response.statusCode).toBe(403)
  })

  it('counts pending KYC (with oldest age) and overdue subscriptions as deltas (spec §13.2)', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)

    const before = (await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie } })).json()

    await createTestBusiness({ kycStatus: 'ATTENTE' })
    await createTestBusiness({ subscriptionStatus: 'IMPAYE' })
    await testDb().query(
      `UPDATE businesses SET kyc_submitted_at = now() - interval '5 days' WHERE kyc_status = 'ATTENTE' AND kyc_submitted_at IS NULL`,
    )
    await testDb().query(`UPDATE subscriptions SET past_due_since = current_date - 3 WHERE status = 'IMPAYE' AND past_due_since IS NULL`)

    const after = (await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie } })).json()
    expect(after.kpis.pendingKyc).toBe(before.kpis.pendingKyc + 1)
    expect(after.kpis.impayeCount).toBe(before.kpis.impayeCount + 1)
    expect(after.actionsRequired.kycPending.oldestDays).toBeGreaterThanOrEqual(4)
  })

  // A sandbox payment moved no money: it is not income.
  it('leaves test payments out of the Mobile Money collected', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const before = (await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie } })).json()

    const { businessId } = await createTestBusiness({ subscriptionStatus: 'ACTIF' })
    await testDb().query(
      `INSERT INTO payments (subscription_id, business_id, amount_xaf, period_label, status, paid_at, is_test)
       SELECT id, business_id, 5000, 'test', 'PAYE', now(), true FROM subscriptions WHERE business_id = $1`,
      [businessId],
    )

    const after = (await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { cookie } })).json()
    expect(after.kpis.mobileMoneyCollectedXaf).toBe(before.kpis.mobileMoneyCollectedXaf)
  })

  it('returns the right number of chart buckets per period', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)

    const day = (await app.inject({ method: 'GET', url: '/api/admin/overview?period=day', headers: { cookie } })).json()
    expect(day.chart.buckets).toHaveLength(7)

    const week = (await app.inject({ method: 'GET', url: '/api/admin/overview?period=week', headers: { cookie } })).json()
    expect(week.chart.buckets).toHaveLength(8)

    const month = (await app.inject({ method: 'GET', url: '/api/admin/overview?period=month', headers: { cookie } })).json()
    expect(month.chart.buckets).toHaveLength(6)
  })

  it('counts a newly requested appointment in the current day bucket', async () => {
    const { app } = buildTestApp()
    const { cookie } = await createAdminSession(app)
    const { businessId, serviceId } = await createTestBusiness()

    const before = (await app.inject({ method: 'GET', url: '/api/admin/overview?period=day', headers: { cookie } })).json()

    const clientId = (
      await testDb().query<{ id: string }>(`INSERT INTO users (role, full_name, email, password_hash) VALUES ('client', 'Client Test', $1, 'x') RETURNING id`, [
        `client-${unique()}@klnda.test`,
      ])
    ).rows[0]?.id
    await testDb().query(
      `INSERT INTO appointments (
         public_ref, business_id, client_user_id, service_id, service_name_snapshot,
         duration_minutes, price_xaf, buffer_minutes, client_name_snapshot, client_phone_snapshot,
         status, starts_at, ends_at, requested_at
       )
       VALUES ($1, $2, $3, $4, 'Coupe', 30, 5000, 10, 'Client Test', '+237699000000', 'EN_ATTENTE', now() + interval '10 days', now() + interval '10 days 30 minutes', now())`,
      [`KLN-${unique()}`, businessId, clientId, serviceId],
    )

    const after = (await app.inject({ method: 'GET', url: '/api/admin/overview?period=day', headers: { cookie } })).json()
    expect(after.kpis.appointmentsInPeriod).toBe(before.kpis.appointmentsInPeriod + 1)
    expect(after.chart.buckets.at(-1).appointments).toBe(before.chart.buckets.at(-1).appointments + 1)
  })
})
