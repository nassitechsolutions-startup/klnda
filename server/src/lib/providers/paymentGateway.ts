/**
 * The Mobile Money gateway contract (klnda-spec.md §10.5).
 *
 * Routes and jobs depend on this interface, never on a provider's client, so the tests substitute
 * a recording double and a provider change touches one module. The only implementation is SasPay
 * (lib/providers/saspay.ts).
 */
import type { FailureCode } from '../payments.js'

/** Cameroon's two Mobile Money operators. The client maps them to the provider's network codes. */
export const MOBILE_OPERATORS = ['MTN', 'ORANGE'] as const
export type MobileOperator = (typeof MOBILE_OPERATORS)[number]

export interface CollectionRequest {
  /** Our own payments.id: the provider's idempotency key, and echoed back in its metadata. */
  externalId: string
  amountXaf: number
  /** The number to debit, in E.164. */
  msisdn: string
  operator: MobileOperator
  description: string
  /** The payer, required by the provider on every collection. */
  customer?: { email: string; fullName: string }
}

export type GatewayStatus = 'pending' | 'paid' | 'failed'

export interface CollectionResult {
  /** The provider's own payment id, stored in payments.provider_ref. */
  providerRef: string
  status: GatewayStatus
  failureCode?: FailureCode
  /**
   * A page the payer must open to approve the debit (Orange Money). Null when the request was
   * pushed to the handset. Always https.
   */
  checkoutUrl?: string | null
}

export interface PaymentSnapshot {
  providerRef: string | null
  status: GatewayStatus
  /** What the platform receives after the provider's fee. */
  netAmountXaf: number | null
  feeAmountXaf: number | null
  /** The gross amount the provider was asked to collect. Null when it does not report one. */
  requestedAmountXaf: number | null
  currency: string | null
  msisdn: string | null
  failureCode: FailureCode | null
  failureMessage: string | null
}

export interface PaymentGateway {
  /** Recorded in payments.provider, and what the reconciliation job selects its rows by. */
  readonly name: 'saspay'
  initiateCollection(request: CollectionRequest): Promise<CollectionResult>
  /** The provider's own current answer for a payment; null when it has no such payment. */
  getPayment(providerRef: string): Promise<PaymentSnapshot | null>
  /** The operator a number belongs to, or null when it cannot be routed. */
  operatorOf(msisdn: string): Promise<MobileOperator | null>
}

export class PaymentGatewayError extends Error {
  readonly status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'PaymentGatewayError'
    this.status = status
  }
}

/**
 * Whether the provider's own report of a payment carries the price we asked for, in XAF.
 *
 * One rule for the webhook and the reconciliation job, so the two settling paths cannot disagree
 * (CONTRIBUTING.md: a rule expressed twice drifts). A missing figure is a refusal: a paid status
 * alone is not enough to grant a period.
 */
export function snapshotMatchesAmount(snapshot: PaymentSnapshot, amountXaf: number): boolean {
  return snapshot.currency === 'XAF' && snapshot.requestedAmountXaf === amountXaf
}
