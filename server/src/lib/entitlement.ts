/**
 * Whether a business is entitled to the paid product right now (§9.7, §10.5, §10.6).
 *
 * Entitlement is derived from the dates that bound it, not from `subscriptions.status` alone.
 *
 * That distinction is the whole point of this module. A status only moves when a scheduled job
 * runs: a trial becomes EXPIRE in `expireFinishedTrials`, an unpaid subscription becomes COUPE in
 * `cutUnpaidSubscriptions`. Granting access on the strength of the status means a job that is
 * late, that crashed, or that was never deployed keeps handing out the paid product for free. A
 * control that fails open is not a control.
 *
 * The jobs still run, and still matter: the admin screens, the dunning banner and the §15 notices
 * all read the status, so it has to be true. But nothing is *granted* because the status was
 * updated — the dates are what is consulted.
 *
 * Every date here is nullable in the schema, and a missing one is treated as no entitlement
 * rather than as an unbounded one. `ensureTrialSubscription` always writes `trial_ends_at`, and
 * `applyPaymentSuccess` always writes `current_period_end`, so a null means the row is not in a
 * state this function can vouch for.
 */
import { CUT_AFTER_UNPAID_DAYS } from './jobs/schedule.js'
import type { SubscriptionStatus } from './payments.js'

export interface EntitlementFacts {
  status: SubscriptionStatus | null
  trialEndsAt: Date | null
  currentPeriodEnd: Date | null
  pastDueSince: Date | null
  accessEndsAt: Date | null
}

function isFuture(date: Date | null, now: Date): boolean {
  return date !== null && date.getTime() > now.getTime()
}

/** Whether `since` is still inside the §10.5 seven-day window that precedes the automatic cut. */
function withinCutOffGrace(since: Date | null, now: Date): boolean {
  if (since === null) return false
  return now.getTime() < since.getTime() + CUT_AFTER_UNPAID_DAYS * 86_400_000
}

export function hasPaidEntitlement(facts: EntitlementFacts, now: Date = new Date()): boolean {
  switch (facts.status) {
    case 'ESSAI':
      return isFuture(facts.trialEndsAt, now)

    /**
     * §9.7 gives an unpaid subscription access "jusqu'à la coupure", so a period that has run out
     * does not cut on the spot — it opens the same seven-day window an IMPAYE gets, counted from
     * the end of the period that was actually paid for.
     *
     * Without this, a business whose renewal lapses would lose its bookings the same minute, which
     * contradicts the truth table. With it, the lapse behaves exactly as the dunning flow does —
     * the difference being that it no longer requires the business to attempt a payment and fail
     * twice before anything happens.
     */
    case 'ACTIF':
      return isFuture(facts.currentPeriodEnd, now) || withinCutOffGrace(facts.currentPeriodEnd, now)

    // Already past due. The stamp is what the cut is counted from, so it is also what access is
    // counted from, which keeps this function and `cutUnpaidSubscriptions` from disagreeing.
    case 'IMPAYE':
      return withinCutOffGrace(facts.pastDueSince, now)

    // §10.6: full access until the end of the period already paid for, limited visibility after.
    case 'RESILIE':
      return isFuture(facts.accessEndsAt, now)

    // Cut, expired, or no subscription row at all.
    default:
      return false
  }
}

/**
 * The same rule, in SQL.
 *
 * Search cannot use the function above: §11 filters candidates in the query on purpose, so that a
 * business which must not be discoverable cannot leak through a later change to the sorting or the
 * pagination. That leaves two expressions of one rule, which is a drift waiting to happen — so
 * `test/lib/entitlement.test.ts` drives every subscription state through both and fails if they
 * ever disagree.
 *
 * `alias` is a table alias written by this codebase, never input, and the day count is our own
 * constant rather than a second literal 7 that could drift from the first.
 *
 * NULL dates make each comparison NULL, which a WHERE clause drops — the same fail-closed answer
 * the function gives.
 */
export function entitledSql(alias: string): string {
  return `(CASE ${alias}.status
    WHEN 'ESSAI'   THEN ${alias}.trial_ends_at > now()
    WHEN 'ACTIF'   THEN ${alias}.current_period_end > now() - make_interval(days => ${CUT_AFTER_UNPAID_DAYS})
    WHEN 'IMPAYE'  THEN ${alias}.past_due_since > now() - make_interval(days => ${CUT_AFTER_UNPAID_DAYS})
    WHEN 'RESILIE' THEN ${alias}.access_ends_at > now()
    ELSE false
  END)`
}
