import { describe, expect, it } from 'vitest'
import {
  FAILED_ATTEMPTS_BEFORE_UNPAID,
  FAILURE_CODES,
  isSettled,
  normalizeFailureCode,
  outcomeOfFailure,
  outcomeOfSuccess,
  periodFor,
  periodLabel,
  receiptUrlFor,
} from '../../src/lib/payments.js'

describe('isSettled', () => {
  // Only a PENDING payment is still waiting for an answer. Every provider redelivers callbacks,
  // so a settled payment must not be moved again (§119's idempotency requirement).
  it('treats only PENDING as still open', () => {
    expect(isSettled('PENDING')).toBe(false)
    expect(isSettled('PAYE')).toBe(true)
    expect(isSettled('ECHEC')).toBe(true)
  })
})

describe('outcomeOfSuccess (§10.5)', () => {
  it('activates the subscription and clears the arrears', () => {
    const outcome = outcomeOfSuccess('monthly', new Date('2026-03-15T10:00:00Z'))

    expect(outcome.status).toBe('ACTIF')
    expect(outcome.failedAttempts).toBe(0)
    expect(outcome.clearPastDue).toBe(true)
  })

  // "Prochaine échéance" is the end of the period the payment just bought.
  it('sets the next due date to the end of the paid period', () => {
    const outcome = outcomeOfSuccess('monthly', new Date('2026-03-15T10:00:00Z'))

    expect(outcome.periodEnd.toISOString()).toBe('2026-04-15T10:00:00.000Z')
    expect(outcome.nextDueOn).toEqual(outcome.periodEnd)
  })

  it('buys a year on the yearly plan', () => {
    const outcome = outcomeOfSuccess('yearly', new Date('2026-03-15T10:00:00Z'))

    expect(outcome.periodEnd.toISOString()).toBe('2027-03-15T10:00:00.000Z')
  })
})

describe('periodFor', () => {
  // A month is not 30 days. Adding a fixed number of days would drift a subscription's renewal
  // date a little further every month.
  it('adds a calendar month, not thirty days', () => {
    const { periodEnd } = periodFor('monthly', new Date('2026-02-01T00:00:00Z'))

    expect(periodEnd.toISOString()).toBe('2026-03-01T00:00:00.000Z')
  })

  // 31 January + 1 month has no 31 February to land on. JavaScript rolls it into March, which is
  // the documented behaviour and still a real date — the point of this test is that it is not an
  // invalid one.
  it('produces a real date from the end of a short month', () => {
    const { periodEnd } = periodFor('monthly', new Date('2026-01-31T00:00:00Z'))

    expect(Number.isNaN(periodEnd.getTime())).toBe(false)
    expect(periodEnd.getUTCMonth()).toBe(2)
  })

  it('crosses the year boundary on a monthly plan', () => {
    const { periodEnd } = periodFor('monthly', new Date('2026-12-15T00:00:00Z'))

    expect(periodEnd.toISOString()).toBe('2027-01-15T00:00:00.000Z')
  })

  // A leap day paid on 29 February must still produce a valid date a year later.
  it('handles a leap day on the yearly plan', () => {
    const { periodEnd } = periodFor('yearly', new Date('2028-02-29T00:00:00Z'))

    expect(Number.isNaN(periodEnd.getTime())).toBe(false)
    expect(periodEnd.getUTCFullYear()).toBe(2029)
  })
})

describe('outcomeOfFailure (§10.5)', () => {
  // "Deux prélèvements échoués ⇒ statut IMPAYE." One failure is not yet an unpaid subscription:
  // the business is still inside the period it has paid for.
  it('leaves the status alone on the first failure', () => {
    const outcome = outcomeOfFailure({ status: 'ACTIF', failedAttempts: 0 }, new Date('2026-03-15T00:00:00Z'))

    expect(outcome.status).toBe('ACTIF')
    expect(outcome.failedAttempts).toBe(1)
    expect(outcome.pastDueSince).toBeNull()
  })

  it('moves to IMPAYE on the second, and records when the arrears started', () => {
    const failedAt = new Date('2026-03-15T00:00:00Z')
    const outcome = outcomeOfFailure({ status: 'ACTIF', failedAttempts: 1 }, failedAt)

    expect(outcome.status).toBe('IMPAYE')
    expect(outcome.failedAttempts).toBe(FAILED_ATTEMPTS_BEFORE_UNPAID)
    // The admin's "13 jours de retard" counts from this date, so it has to be set exactly once.
    expect(outcome.pastDueSince).toEqual(failedAt)
  })

  // Already IMPAYE: the counter keeps rising so the admin sees the attempts, but past_due_since
  // must not be pushed forward — that would silently reset the countdown to the day-7 cut.
  it('keeps counting without restarting the arrears clock', () => {
    const outcome = outcomeOfFailure({ status: 'IMPAYE', failedAttempts: 2 }, new Date('2026-03-20T00:00:00Z'))

    expect(outcome.status).toBe('IMPAYE')
    expect(outcome.failedAttempts).toBe(3)
    expect(outcome.pastDueSince).toBeNull()
  })

  // The cut is the scheduled job's decision at day 7, not a failed payment's.
  it('does not promote a cut subscription back to IMPAYE', () => {
    const outcome = outcomeOfFailure({ status: 'COUPE', failedAttempts: 4 }, new Date('2026-03-25T00:00:00Z'))

    expect(outcome.status).toBe('COUPE')
    expect(outcome.failedAttempts).toBe(5)
  })

  // A trial whose first collection fails has made one attempt; it is not immediately unpaid.
  it('counts a first failure from a trial without changing its status', () => {
    const outcome = outcomeOfFailure({ status: 'ESSAI', failedAttempts: 0 }, new Date('2026-03-15T00:00:00Z'))

    expect(outcome.status).toBe('ESSAI')
    expect(outcome.failedAttempts).toBe(1)
  })
})

describe('periodLabel (§5.6)', () => {
  it("labels a yearly payment with the year alone", () => {
    expect(periodLabel('yearly', new Date('2026-07-15T00:00:00Z'))).toBe('2026')
  })

  it('labels a monthly payment with the month and year', () => {
    expect(periodLabel('monthly', new Date('2026-07-15T00:00:00Z'))).toContain('2026')
  })
})

describe('normalizeFailureCode', () => {
  // KPay's sandbox documents these per test number; they are pawaPay's vocabulary underneath.
  it.each([
    ['PAYER_LIMIT_REACHED', FAILURE_CODES.LIMIT_EXCEEDED],
    ['PAYER_NOT_FOUND', FAILURE_CODES.SUBSCRIBER_NOT_FOUND],
    ['RECIPIENT_NOT_FOUND', FAILURE_CODES.SUBSCRIBER_NOT_FOUND],
    ['UNSPECIFIED_FAILURE', FAILURE_CODES.PROVIDER_ERROR],
  ])('maps the KPay sandbox code %s', (raw, expected) => {
    expect(normalizeFailureCode(raw)).toBe(expected)
  })

  // The subscriber was asked and declined. A refusal, not a technical error — which matters for
  // how the pro screen explains it.
  it('treats a non-approved payment as cancelled', () => {
    expect(normalizeFailureCode('PAYMENT_NOT_APPROVED')).toBe(FAILURE_CODES.CANCELLED)
  })

  it('is insensitive to case and separators', () => {
    expect(normalizeFailureCode('insufficient-funds')).toBe(FAILURE_CODES.INSUFFICIENT_FUNDS)
    expect(normalizeFailureCode('  Insufficient Funds  ')).toBe(FAILURE_CODES.INSUFFICIENT_FUNDS)
  })

  // What KPay actually sends. Its sandbox documentation lists PAYER_LIMIT_REACHED, but the API
  // returns English prose: measured against the live sandbox, a payer over their cap arrives as
  // this sentence. Mapping only the symbolic codes left every real failure as UNKNOWN.
  it('maps the prose reason KPay really returns', () => {
    expect(normalizeFailureCode('The payment would exceed the customers daily payments limit.')).toBe(FAILURE_CODES.LIMIT_EXCEEDED)
  })

  it.each([
    ['Insufficient funds on the account', FAILURE_CODES.INSUFFICIENT_FUNDS],
    ['The customer entered a wrong PIN', FAILURE_CODES.WRONG_PIN],
    ['The request timed out', FAILURE_CODES.TIMEOUT],
    ['The customer declined the payment', FAILURE_CODES.CANCELLED],
    ['No such subscriber on this network', FAILURE_CODES.SUBSCRIBER_NOT_FOUND],
  ])('maps the prose reason %j', (message, expected) => {
    expect(normalizeFailureCode(message)).toBe(expected)
  })

  // An exact code is never second-guessed by a loose pattern: a provider that does send codes
  // must win over the prose matching.
  it('prefers an exact code over the prose patterns', () => {
    // Contains "not approved", which the CANCELLED pattern would otherwise claim.
    expect(normalizeFailureCode('PAYMENT_NOT_APPROVED')).toBe(FAILURE_CODES.CANCELLED)
    expect(normalizeFailureCode('PAYER_LIMIT_REACHED')).toBe(FAILURE_CODES.LIMIT_EXCEEDED)
  })

  // KPay publishes no closed list, so an unseen code must stay readable rather than be dropped:
  // UNKNOWN here, with the provider's own wording kept in failure_message.
  it('falls back to UNKNOWN for a code it has never seen', () => {
    expect(normalizeFailureCode('SOME_BRAND_NEW_CODE')).toBe(FAILURE_CODES.UNKNOWN)
    expect(normalizeFailureCode(null)).toBe(FAILURE_CODES.UNKNOWN)
    expect(normalizeFailureCode('')).toBe(FAILURE_CODES.UNKNOWN)
  })
})

describe('receiptUrlFor (§17.15)', () => {
  it('gives a paid payment its receipt', () => {
    expect(receiptUrlFor('abc', 'PAYE')).toBe('/api/pro/payments/abc/receipt')
  })

  // "un paiement en échec n'a pas de reçu" — and a pending one has nothing to receipt yet.
  it('withholds a receipt from anything not paid', () => {
    expect(receiptUrlFor('abc', 'ECHEC')).toBeNull()
    expect(receiptUrlFor('abc', 'PENDING')).toBeNull()
  })
})
