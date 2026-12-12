import { describe, expect, it } from 'vitest'
import { endTestPeriodSubscriptions } from '../../../src/lib/jobs/endTestPeriod.js'
import { createTestBusiness } from '../../helpers/fixtures.js'
import { testDb } from '../../helpers/testDb.js'

// What a SasPay sandbox payment granted ends when payments go live (lib/paymentsMode.ts): nothing that
// was never paid for may outlive the test period.
async function aSubscription(opts: { grantedByTest: boolean; trialLeftDays: number }) {
  const { businessId } = await createTestBusiness({ subscriptionStatus: 'ACTIF' })
  await testDb().query(
    `UPDATE subscriptions
        SET status = 'ACTIF', plan = 'yearly', amount_xaf = 50000, granted_by_test = $2,
            trial_ends_at = now() + ($3 || ' days')::interval,
            current_period_start = now(), current_period_end = now() + interval '1 year', next_due_on = current_date + 365
      WHERE business_id = $1`,
    [businessId, opts.grantedByTest, String(opts.trialLeftDays)],
  )
  return businessId
}

const subscriptionOf = async (businessId: string) =>
  (
    await testDb().query<{ status: string; plan: string; current_period_end: Date | null; granted_by_test: boolean }>(
      'SELECT status::text AS status, plan::text AS plan, current_period_end, granted_by_test FROM subscriptions WHERE business_id = $1',
      [businessId],
    )
  ).rows[0]!

describe('endTestPeriodSubscriptions', () => {
  it('ends a yearly plan a sandbox payment granted, back to expired once the trial is over', async () => {
    const businessId = await aSubscription({ grantedByTest: true, trialLeftDays: -1 })

    expect(await endTestPeriodSubscriptions(testDb())).toBeGreaterThanOrEqual(1)

    expect(await subscriptionOf(businessId)).toMatchObject({ status: 'EXPIRE', plan: 'trial', current_period_end: null, granted_by_test: false })
  })

  it('gives the free trial back to a business still inside it', async () => {
    const businessId = await aSubscription({ grantedByTest: true, trialLeftDays: 5 })

    await endTestPeriodSubscriptions(testDb())

    expect((await subscriptionOf(businessId)).status).toBe('ESSAI')
  })

  it('leaves a subscription paid for real untouched', async () => {
    const businessId = await aSubscription({ grantedByTest: false, trialLeftDays: -1 })

    await endTestPeriodSubscriptions(testDb())

    expect(await subscriptionOf(businessId)).toMatchObject({ status: 'ACTIF', plan: 'yearly' })
  })

  it('does nothing the second time', async () => {
    await aSubscription({ grantedByTest: true, trialLeftDays: -1 })
    await endTestPeriodSubscriptions(testDb())

    expect(await endTestPeriodSubscriptions(testDb())).toBe(0)
  })
})
