/**
 * Who is entitled to the paid product, and when they stop being.
 *
 * The defect behind this file: access was `subscription_status !== 'COUPE'`, so every state that a
 * scheduled job had not yet moved kept full access — an expired trial, a subscription cancelled
 * months ago, a renewal that simply lapsed. None of those require an attacker; they are what the
 * product does on its own when a cron is late, has crashed, or was never deployed.
 */
import { describe, expect, it } from 'vitest'
import { entitledSql, hasPaidEntitlement, type EntitlementFacts } from '../../src/lib/entitlement.js'
import { CUT_AFTER_UNPAID_DAYS } from '../../src/lib/jobs/schedule.js'
import { testDb } from '../helpers/testDb.js'

const NOW = new Date('2026-06-15T12:00:00Z')
const daysFromNow = (days: number) => new Date(NOW.getTime() + days * 86_400_000)

const NOTHING: EntitlementFacts = {
  status: null,
  trialEndsAt: null,
  currentPeriodEnd: null,
  pastDueSince: null,
  accessEndsAt: null,
}

const facts = (over: Partial<EntitlementFacts>): EntitlementFacts => ({ ...NOTHING, ...over })

describe('hasPaidEntitlement', () => {
  it('grants a trial that has not ended', () => {
    expect(hasPaidEntitlement(facts({ status: 'ESSAI', trialEndsAt: daysFromNow(3) }), NOW)).toBe(true)
  })

  // The hole this closes: expireFinishedTrials moves the status, and until it ran the business
  // kept taking bookings for free. Its own docstring claimed otherwise.
  it('refuses a trial that has ended, whether or not a job has noticed', () => {
    expect(hasPaidEntitlement(facts({ status: 'ESSAI', trialEndsAt: daysFromNow(-1) }), NOW)).toBe(false)
    expect(hasPaidEntitlement(facts({ status: 'EXPIRE' }), NOW)).toBe(false)
  })

  it('grants a paid period that is still running', () => {
    expect(hasPaidEntitlement(facts({ status: 'ACTIF', currentPeriodEnd: daysFromNow(10) }), NOW)).toBe(true)
  })

  /**
   * §9.7 gives an unpaid subscription access "jusqu'à la coupure", so a lapse opens the same
   * seven-day window rather than cutting on the spot. What it must not do is open it forever,
   * which is what happened while the only road to IMPAYE was two failed debits — a business that
   * simply stopped paying was never asked again.
   */
  it('keeps a lapsed subscription inside the seven-day window, and not past it', () => {
    const justLapsed = facts({ status: 'ACTIF', currentPeriodEnd: daysFromNow(-1) })
    const longLapsed = facts({ status: 'ACTIF', currentPeriodEnd: daysFromNow(-(CUT_AFTER_UNPAID_DAYS + 1)) })

    expect(hasPaidEntitlement(justLapsed, NOW)).toBe(true)
    expect(hasPaidEntitlement(longLapsed, NOW)).toBe(false)
  })

  it('counts the unpaid window from the arrears stamp', () => {
    expect(hasPaidEntitlement(facts({ status: 'IMPAYE', pastDueSince: daysFromNow(-2) }), NOW)).toBe(true)
    expect(hasPaidEntitlement(facts({ status: 'IMPAYE', pastDueSince: daysFromNow(-CUT_AFTER_UNPAID_DAYS) }), NOW)).toBe(false)
  })

  // §10.6: full access until the end of the period already paid for, limited visibility after.
  it('grants a cancelled subscription until its paid period ends', () => {
    expect(hasPaidEntitlement(facts({ status: 'RESILIE', accessEndsAt: daysFromNow(5) }), NOW)).toBe(true)
    expect(hasPaidEntitlement(facts({ status: 'RESILIE', accessEndsAt: daysFromNow(-1) }), NOW)).toBe(false)
  })

  it('refuses a cut subscription', () => {
    expect(hasPaidEntitlement(facts({ status: 'COUPE', currentPeriodEnd: daysFromNow(30) }), NOW)).toBe(false)
  })

  /**
   * A missing date is the case that decides whether this is a control at all. Every one of these
   * rows is a state the product does not produce, so the only question is which way it fails —
   * and a control that fails open is not a control.
   */
  it('refuses when the date that would bound the access is missing', () => {
    expect(hasPaidEntitlement(facts({ status: 'ESSAI' }), NOW)).toBe(false)
    expect(hasPaidEntitlement(facts({ status: 'ACTIF' }), NOW)).toBe(false)
    expect(hasPaidEntitlement(facts({ status: 'IMPAYE' }), NOW)).toBe(false)
    expect(hasPaidEntitlement(facts({ status: 'RESILIE' }), NOW)).toBe(false)
  })

  it('refuses a business with no subscription row at all', () => {
    expect(hasPaidEntitlement(NOTHING, NOW)).toBe(false)
  })
})

/**
 * One rule, two languages.
 *
 * Search filters in SQL on purpose (§11), so the rule exists twice: once in TypeScript for the
 * public profile and the espace pro, once in Postgres for the result list. Two copies drift, and
 * the way this one would drift is a business that is refused a booking on its own page while
 * still being advertised in search.
 *
 * So every case above is driven through Postgres as well, and the two answers must match. Run
 * against the real database rather than a parser, because what is being checked is how Postgres
 * evaluates it — NULL comparisons included.
 */
describe('entitledSql agrees with hasPaidEntitlement', () => {
  const CASES: Array<[string, EntitlementFacts]> = [
    ['live trial', facts({ status: 'ESSAI', trialEndsAt: daysFromNow(3) })],
    ['ended trial', facts({ status: 'ESSAI', trialEndsAt: daysFromNow(-1) })],
    ['trial with no end date', facts({ status: 'ESSAI' })],
    ['running period', facts({ status: 'ACTIF', currentPeriodEnd: daysFromNow(10) })],
    ['just lapsed', facts({ status: 'ACTIF', currentPeriodEnd: daysFromNow(-1) })],
    ['long lapsed', facts({ status: 'ACTIF', currentPeriodEnd: daysFromNow(-(CUT_AFTER_UNPAID_DAYS + 1)) })],
    ['active with no period', facts({ status: 'ACTIF' })],
    ['fresh arrears', facts({ status: 'IMPAYE', pastDueSince: daysFromNow(-2) })],
    ['old arrears', facts({ status: 'IMPAYE', pastDueSince: daysFromNow(-(CUT_AFTER_UNPAID_DAYS + 1)) })],
    ['arrears with no stamp', facts({ status: 'IMPAYE' })],
    ['cancelled, still paid for', facts({ status: 'RESILIE', accessEndsAt: daysFromNow(5) })],
    ['cancelled, period over', facts({ status: 'RESILIE', accessEndsAt: daysFromNow(-1) })],
    ['cut', facts({ status: 'COUPE', currentPeriodEnd: daysFromNow(30) })],
    ['expired', facts({ status: 'EXPIRE' })],
    ['no subscription', NOTHING],
  ]

  it.each(CASES)('%s', async (_name, row) => {
    // The dates are offsets from a fixed NOW, but the SQL compares against the database's own
    // now(); the test rebases them onto the real clock so both sides mean the same instant.
    const shift = Date.now() - NOW.getTime()
    const rebase = (d: Date | null) => (d === null ? null : new Date(d.getTime() + shift))

    const result = await testDb().query<{ entitled: boolean | null }>(
      `SELECT ${entitledSql('sub')} AS entitled
         FROM (SELECT $1::text AS status, $2::timestamptz AS trial_ends_at, $3::timestamptz AS current_period_end,
                      $4::date AS past_due_since, $5::timestamptz AS access_ends_at) sub`,
      [row.status, rebase(row.trialEndsAt), rebase(row.currentPeriodEnd), rebase(row.pastDueSince), rebase(row.accessEndsAt)],
    )

    // A NULL comparison is dropped by a WHERE clause, which is the same answer as false.
    expect(result.rows[0]?.entitled === true).toBe(hasPaidEntitlement(row, NOW))
  })
})
