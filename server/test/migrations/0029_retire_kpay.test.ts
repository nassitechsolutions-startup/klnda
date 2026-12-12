import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createTestBusiness } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'

// Migration 0029 touches money: it closes the payments KPay can no longer settle. It runs here
// again, inside the test's rolled-back transaction, against rows seeded for every case.
const MIGRATION = readFileSync(new URL('../../migrations/0029_retire_kpay.sql', import.meta.url), 'utf8')

async function aPayment(subscriptionId: string, businessId: string, provider: string, status: string) {
  const { rows } = await testDb().query<{ id: string }>(
    `INSERT INTO payments (subscription_id, business_id, provider, provider_ref, amount_xaf, period_label, status, idempotency_key)
     VALUES ($1, $2, $3, gen_random_uuid()::text, 5000, 'p', $4, gen_random_uuid()::text) RETURNING id`,
    [subscriptionId, businessId, provider, status],
  )
  return rows[0]!.id
}

describe('migration 0029: retire KPay', () => {
  it('closes only KPay payments still pending, without counting a failed attempt', async () => {
    const { businessId } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
    const db = testDb()
    const sub = (await db.query<{ id: string }>('SELECT id FROM subscriptions WHERE business_id = $1', [businessId])).rows[0]!
    await db.query('UPDATE subscriptions SET failed_attempts = 1 WHERE id = $1', [sub.id])
    const kpayPending = await aPayment(sub.id, businessId, 'kpay', 'PENDING')
    const kpayFailed = await aPayment(sub.id, businessId, 'kpay', 'ECHEC')
    const saspayPending = await aPayment(sub.id, businessId, 'saspay', 'PENDING')

    await db.query(MIGRATION)

    const rows = (await db.query<{ id: string; status: string; failure_code: string | null }>(
      'SELECT id, status, failure_code FROM payments WHERE id = ANY($1)',
      [[kpayPending, kpayFailed, saspayPending]],
    )).rows
    const byId = new Map(rows.map((r) => [r.id, r]))
    expect(byId.get(kpayPending)).toMatchObject({ status: 'ECHEC', failure_code: 'PROVIDER_ERROR' })
    expect(byId.get(kpayFailed)?.status).toBe('ECHEC')
    expect(byId.get(kpayFailed)?.failure_code).toBeNull()
    expect(byId.get(saspayPending)?.status).toBe('PENDING')
    const after = (await db.query<{ failed_attempts: number; status: string }>('SELECT failed_attempts, status FROM subscriptions WHERE id = $1', [sub.id])).rows[0]!
    expect(after).toEqual({ failed_attempts: 1, status: 'ESSAI' })
  })

  it('makes SasPay the default provider for a new payment', async () => {
    await testDb().query(MIGRATION)
    const { rows } = await testDb().query<{ column_default: string }>(
      "SELECT column_default FROM information_schema.columns WHERE table_name = 'payments' AND column_name = 'provider'",
    )
    expect(rows[0]?.column_default).toContain('saspay')
  })
})
