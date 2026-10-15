/**
 * The payment state machine of klnda-spec.md §10.5, as pure functions.
 *
 * Kept out of the webhook route on purpose: these are the rules a paid or failed Mobile Money
 * collection has on a subscription, and they are the part that must be exhaustively tested. The
 * route's own job is narrower — verify a signature, find the payment, apply one of these, and be
 * idempotent about it.
 */

export type SubscriptionPlan = 'trial' | 'monthly' | 'yearly'
export type SubscriptionStatus = 'ESSAI' | 'ACTIF' | 'IMPAYE' | 'COUPE' | 'RESILIE' | 'EXPIRE'
export type PaymentStatus = 'PENDING' | 'PAYE' | 'ECHEC'

/** §10.5: "Deux prélèvements échoués ⇒ statut IMPAYE." */
export const FAILED_ATTEMPTS_BEFORE_UNPAID = 2

/**
 * Whether a webhook may still change this payment.
 *
 * Only a PENDING payment is waiting for an answer. A provider that redelivers a callback — which
 * every provider does, and which §119's idempotency requirement exists for — must not move a
 * settled payment, and must not be treated as an error either: redelivery is normal, so the right
 * answer is to accept and do nothing.
 */
export function isSettled(status: PaymentStatus): boolean {
  return status !== 'PENDING'
}

export interface SubscriptionFacts {
  status: SubscriptionStatus
  failedAttempts: number
}

export interface SuccessOutcome {
  status: 'ACTIF'
  failedAttempts: 0
  /** Cleared: the subscription is no longer late, nor cut, nor counting down to a cut. */
  clearPastDue: true
  periodStart: Date
  periodEnd: Date
  nextDueOn: Date
}

/**
 * §10.5: "Un paiement réussi depuis IMPAYE ou COUPE restaure ACTIF, remet failed_attempts = 0 et
 * recalcule next_due_on."
 *
 * The same shape applies to a first payment out of the trial, which is why there is no branch on
 * the previous status: a successful collection always means an active subscription paid up to the
 * end of the period it bought.
 */
export function outcomeOfSuccess(plan: 'monthly' | 'yearly', paidAt: Date): SuccessOutcome {
  const { periodStart, periodEnd } = periodFor(plan, paidAt)
  return {
    status: 'ACTIF',
    failedAttempts: 0,
    clearPastDue: true,
    periodStart,
    periodEnd,
    // "Prochaine échéance" is the day the paid period ends, as a date rather than an instant.
    nextDueOn: periodEnd,
  }
}

export interface FailureOutcome {
  status: SubscriptionStatus
  failedAttempts: number
  /** Set on the transition into IMPAYE, so the admin's "N jours de retard" counts from it. */
  pastDueSince: Date | null
}

/**
 * §10.5: a failed collection increments the counter, and the second one makes the subscription
 * IMPAYE. There is deliberately no automatic retry — §17 #43 is explicit that a new attempt comes
 * from the business pressing the button or from an admin reminder, never from a silent loop.
 *
 * A subscription already IMPAYE or COUPE stays where it is: the counter keeps rising (the admin
 * sees the attempts) but the status cannot regress, and the cut is the scheduled job's decision at
 * day 7, not this function's.
 */
export function outcomeOfFailure(subscription: SubscriptionFacts, failedAt: Date): FailureOutcome {
  const failedAttempts = subscription.failedAttempts + 1

  if (subscription.status === 'IMPAYE' || subscription.status === 'COUPE') {
    return { status: subscription.status, failedAttempts, pastDueSince: null }
  }

  if (failedAttempts >= FAILED_ATTEMPTS_BEFORE_UNPAID) {
    return { status: 'IMPAYE', failedAttempts, pastDueSince: failedAt }
  }

  // One failure is not yet an unpaid subscription: the business is still inside the period it has
  // paid for, and telling it otherwise would be wrong.
  return { status: subscription.status, failedAttempts, pastDueSince: null }
}

export interface Period {
  periodStart: Date
  periodEnd: Date
}

/**
 * The period a payment buys, measured from the moment it settled.
 *
 * UTC arithmetic throughout, and setUTCMonth/setUTCFullYear rather than adding a fixed number of
 * days: a month is not 30 days and a year is not 365, and a subscription paid on 31 January must
 * not land on an invented date.
 */
export function periodFor(plan: 'monthly' | 'yearly', from: Date): Period {
  const periodStart = new Date(from)
  const periodEnd = new Date(from)
  if (plan === 'yearly') periodEnd.setUTCFullYear(periodEnd.getUTCFullYear() + 1)
  else periodEnd.setUTCMonth(periodEnd.getUTCMonth() + 1)
  return { periodStart, periodEnd }
}

/**
 * §5.6: 'juil. 2026' for a monthly payment, '2026' for a yearly one.
 *
 * French regardless of the account's locale: it is a label stored on the payment row and shown in
 * the back-office and on the receipt, not UI copy that follows the reader.
 */
export function periodLabel(plan: 'monthly' | 'yearly', from: Date): string {
  if (plan === 'yearly') return String(from.getUTCFullYear())
  return from.toLocaleString('fr-FR', { month: 'short', year: 'numeric', timeZone: 'UTC' })
}

/**
 * §10.5: "un jeu de codes d'échec" — KPay aggregates MTN MoMo and Orange Money behind one set.
 *
 * Mapped to our own vocabulary rather than stored raw, so the pro and admin screens can explain a
 * failure without knowing which network it came from. An unrecognised code becomes UNKNOWN and the
 * provider's own value is kept in failure_message, so a code we have not seen yet is readable
 * instead of silently dropped.
 *
 * The aliases below include the codes KPay's own sandbox documents per test number
 * (PAYER_LIMIT_REACHED, PAYER_NOT_FOUND, PAYMENT_NOT_APPROVED, UNSPECIFIED_FAILURE,
 * RECIPIENT_NOT_FOUND), which are pawaPay's underlying vocabulary. KPay does not publish a closed
 * list, which is exactly why UNKNOWN exists rather than a type that pretends the set is complete.
 */
export const FAILURE_CODES = {
  INSUFFICIENT_FUNDS: 'INSUFFICIENT_FUNDS',
  WRONG_PIN: 'WRONG_PIN',
  TIMEOUT: 'TIMEOUT',
  CANCELLED: 'CANCELLED',
  SUBSCRIBER_NOT_FOUND: 'SUBSCRIBER_NOT_FOUND',
  LIMIT_EXCEEDED: 'LIMIT_EXCEEDED',
  PROVIDER_ERROR: 'PROVIDER_ERROR',
  UNKNOWN: 'UNKNOWN',
} as const

export type FailureCode = (typeof FAILURE_CODES)[keyof typeof FAILURE_CODES]

const FAILURE_CODE_ALIASES: Record<string, FailureCode> = {
  // KPay/pawaPay's documented sandbox codes.
  payer_limit_reached: FAILURE_CODES.LIMIT_EXCEEDED,
  payer_not_found: FAILURE_CODES.SUBSCRIBER_NOT_FOUND,
  recipient_not_found: FAILURE_CODES.SUBSCRIBER_NOT_FOUND,
  // The subscriber was asked and did not approve: a refusal, not a technical error.
  payment_not_approved: FAILURE_CODES.CANCELLED,
  unspecified_failure: FAILURE_CODES.PROVIDER_ERROR,

  insufficient_funds: FAILURE_CODES.INSUFFICIENT_FUNDS,
  insufficientfunds: FAILURE_CODES.INSUFFICIENT_FUNDS,
  low_balance: FAILURE_CODES.INSUFFICIENT_FUNDS,
  wrong_pin: FAILURE_CODES.WRONG_PIN,
  invalid_pin: FAILURE_CODES.WRONG_PIN,
  timeout: FAILURE_CODES.TIMEOUT,
  expired: FAILURE_CODES.TIMEOUT,
  cancelled: FAILURE_CODES.CANCELLED,
  canceled: FAILURE_CODES.CANCELLED,
  rejected: FAILURE_CODES.CANCELLED,
  subscriber_not_found: FAILURE_CODES.SUBSCRIBER_NOT_FOUND,
  limit_exceeded: FAILURE_CODES.LIMIT_EXCEEDED,
  amount_limit: FAILURE_CODES.LIMIT_EXCEEDED,
  provider_error: FAILURE_CODES.PROVIDER_ERROR,
  internal_error: FAILURE_CODES.PROVIDER_ERROR,
}

/**
 * Prose patterns, for the common case where the provider sends a sentence rather than a code.
 *
 * KPay's `failureReason` is English prose in practice, not the symbolic code its sandbox
 * documentation lists: a payer over their daily cap arrives as "The payment would exceed the
 * customers daily payments limit.", not as PAYER_LIMIT_REACHED. Measured against the sandbox.
 *
 * Matched only after an exact code lookup fails, so a provider that does send codes is never
 * second-guessed by a loose pattern. The provider's own wording is kept in failure_message either
 * way, so nothing is lost when none of these match.
 */
const FAILURE_MESSAGE_PATTERNS: readonly [RegExp, FailureCode][] = [
  [/exceed\w*\b.*\blimit|\blimit\b.*\bexceed/i, FAILURE_CODES.LIMIT_EXCEEDED],
  [/insufficient|\blow balance\b|\bnot enough\b/i, FAILURE_CODES.INSUFFICIENT_FUNDS],
  [/\bpin\b/i, FAILURE_CODES.WRONG_PIN],
  [/\b(timed out|timeout|timed-out|expired)\b/i, FAILURE_CODES.TIMEOUT],
  [/\b(cancell?ed|cancel|rejected|declined|refused|not approved)\b/i, FAILURE_CODES.CANCELLED],
  [
    /\b(no such|not found|unknown|does not exist)\b[^.]*\b(payer|recipient|subscriber|customer|account|number)\b|\b(payer|recipient|subscriber)\b[^.]*\bnot found\b/i,
    FAILURE_CODES.SUBSCRIBER_NOT_FOUND,
  ],
]

/**
 * Case- and separator-insensitive, since providers are not consistent about either.
 *
 * Tries an exact code first, then the prose patterns above, and falls back to UNKNOWN. UNKNOWN is
 * not a failure of this function: KPay publishes no closed list, so a reason we have never seen
 * must stay readable in failure_message rather than be forced into the wrong bucket.
 */
export function normalizeFailureCode(raw: string | null | undefined): FailureCode {
  if (!raw) return FAILURE_CODES.UNKNOWN
  const trimmed = raw.trim()
  const key = trimmed.toLowerCase().replace(/[\s-]+/g, '_')
  const exact = FAILURE_CODE_ALIASES[key]
  if (exact) return exact

  for (const [pattern, code] of FAILURE_MESSAGE_PATTERNS) {
    if (pattern.test(trimmed)) return code
  }
  return FAILURE_CODES.UNKNOWN
}

/**
 * §17.15: "un paiement en échec n'a pas de reçu".
 *
 * A single place for the rule, so the receipt endpoint and whatever writes the row cannot end up
 * disagreeing about whether a failed payment has one.
 */
export function receiptUrlFor(paymentId: string, status: PaymentStatus): string | null {
  return status === 'PAYE' ? `/api/pro/payments/${paymentId}/receipt` : null
}
