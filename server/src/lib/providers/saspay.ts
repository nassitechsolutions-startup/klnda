/**
 * SasPay — the Mobile Money aggregator (klnda-spec.md §10.5).
 *
 * Written against SasPay's published OpenAPI reference (https://docs.saspay.me/api-reference/
 * openapi.json; live API https://api.saspay.me/api/v1, sandbox https://sandbox-api.saspay.me/api/v1).
 * What shapes the code below:
 *
 *  1. **One bearer key, server-side only.** `sk_test_…` is the sandbox, `sk_live_…` production.
 *     The key never leaves this module: not in a log line, not in an error message.
 *  2. **Amounts are decimal strings** ("5000.00"). XAF has no minor unit in practice, so the
 *     amount we send is always a whole number of francs rendered with two decimals.
 *  3. **`network` is required and there is no operator lookup endpoint**:
 *     Cameroon's operator is read from the number's prefix (operatorFromCameroonMsisdn below).
 *  4. **Orange Money answers with a `checkout_url`**: no push is sent, the payer has to open that
 *     page to approve the debit. The URL is returned to the caller, which hands it to the browser.
 *  5. **`Idempotency-Key`** is sent on the collection, set to our own payments.id: a network retry
 *     answers with the original response instead of starting a second real debit.
 *  6. **Status comes from `GET /payments/{id}/verify/`**, which SasPay documents as re-checking the
 *     gateway whenever the stored status is PENDING. The webhook is only a trigger: the route calls
 *     verify before settling anything (routes/webhooks.ts).
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { normalizeFailureCode } from '../payments.js'
import {
  PaymentGatewayError,
  type CollectionRequest,
  type CollectionResult,
  type GatewayStatus,
  type MobileOperator,
  type PaymentGateway,
  type PaymentSnapshot,
} from './paymentGateway.js'

export const SASPAY_LIVE_BASE_URL = 'https://api.saspay.me/api/v1'
export const SASPAY_SANDBOX_BASE_URL = 'https://sandbox-api.saspay.me/api/v1'

/**
 * SasPay's sandbox and live environments are separate servers, and each knows only its own keys:
 * an sk_test_ key is "invalid" on the live API. The key therefore picks the server, so the two can
 * never be paired wrongly by configuration. Anything that is not an sk_test_ key goes to the live
 * API, where an unknown key is refused (401) rather than ever reaching the sandbox.
 */
export function saspayBaseUrlFor(apiKey: string): string {
  return apiKey.startsWith('sk_test_') ? SASPAY_SANDBOX_BASE_URL : SASPAY_LIVE_BASE_URL
}
export const SASPAY_SIGNATURE_HEADER = 'x-webhook-signature'
export const SASPAY_TIMESTAMP_HEADER = 'x-webhook-timestamp'
export const SASPAY_EVENT_HEADER = 'x-webhook-event'

/** SasPay's documented replay window: a webhook older or newer than this is refused. */
export const SASPAY_WEBHOOK_TOLERANCE_SECONDS = 300

/**
 * Who pays SasPay's fee. DEDUCTED: the business is charged exactly the subscription price and the
 * fee comes out of what the platform receives. Decided by the user on 2026-12-12 (a commercial
 * choice, not a technical one), and sent on every collection rather than left to the merchant's
 * dashboard default, so a change in the dashboard cannot silently change what a business pays.
 */
export const SASPAY_FEE_CHARGE_MODE = 'DEDUCTED'

/** Our operator identifiers mapped to SasPay's network codes for Cameroon (docs: formats). */
const NETWORK_BY_OPERATOR: Record<MobileOperator, string> = {
  MTN: 'mtn_cm',
  ORANGE: 'orange_cm',
}

export interface SaspayClientOptions {
  apiKey: string
  baseUrl?: string
  timeoutMs?: number
}

const DEFAULT_TIMEOUT_MS = 20_000

interface SaspayBody {
  id?: string
  reference?: string
  status?: string
  checkout_url?: string | null
  requested_amount?: string | null
  net_amount?: string | null
  client_fee?: string | null
  currency?: string | null
  message?: string
  code?: string
  failure_reason?: string | null
  error?: { message?: string; code?: string } | string
}

export class SaspayClient implements PaymentGateway {
  readonly name = 'saspay' as const
  private readonly apiKey: string
  private readonly baseUrl: string
  private readonly timeoutMs: number

  constructor(options: SaspayClientOptions) {
    this.apiKey = options.apiKey
    this.baseUrl = (options.baseUrl ?? saspayBaseUrlFor(options.apiKey)).replace(/\/+$/, '')
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  }

  async initiateCollection(request: CollectionRequest): Promise<CollectionResult> {
    if (!Number.isInteger(request.amountXaf) || request.amountXaf <= 0) {
      throw new PaymentGatewayError('A Mobile Money collection must be a whole, positive amount of XAF')
    }
    if (!request.customer) {
      // SasPay requires the payer's e-mail and name; sending an invented one would put a false
      // identity on a financial record.
      throw new PaymentGatewayError('SasPay needs the payer e-mail and name to start a collection')
    }
    const name = splitName(request.customer.fullName)
    if (!name) throw new PaymentGatewayError('SasPay needs the payer name to start a collection')
    const { first, last } = name
    const { status, body } = await this.request(
      'POST',
      '/payments/softpay/',
      {
        amount: toDecimalString(request.amountXaf),
        currency: 'XAF',
        country: 'CM',
        network: NETWORK_BY_OPERATOR[request.operator],
        description: request.description,
        fee_charge_mode: SASPAY_FEE_CHARGE_MODE,
        customer: {
          email: request.customer.email,
          first_name: first,
          last_name: last,
          phone: toE164(request.msisdn),
        },
        // Lets a payment found in SasPay's dashboard be traced back to our row.
        metadata: { payment_id: request.externalId },
      },
      { idempotencyKey: request.externalId },
    )

    if (!body.id) {
      // Without SasPay's id nothing can ever verify the payment, so it would stay PENDING forever.
      throw new PaymentGatewayError(`SasPay accepted the collection (HTTP ${status}) without returning an id`, status)
    }

    const gatewayStatus = normalizeSaspayStatus(body.status)
    const checkoutUrl = safeCheckoutUrl(body.checkout_url)
    return {
      providerRef: body.id,
      status: gatewayStatus,
      checkoutUrl,
      ...(gatewayStatus === 'failed' ? { failureCode: normalizeFailureCode(body.failure_reason ?? body.message) } : {}),
    }
  }

  /** GET /payments/{id}/verify/. 404 is an answer (SasPay has no such payment), not an error. */
  async getPayment(paymentId: string): Promise<PaymentSnapshot | null> {
    // SasPay ids are UUIDs. Anything else cannot exist there, and must not be put in a URL path.
    if (!UUID.test(paymentId)) return null
    const { status, body } = await this.request('GET', `/payments/${paymentId}/verify/`, undefined, { tolerate: [404] })
    if (status === 404) return null
    const gatewayStatus = normalizeSaspayStatus(body.status)
    const failureMessage = gatewayStatus === 'failed' ? (body.failure_reason ?? null) : null
    return {
      providerRef: body.id ?? paymentId,
      status: gatewayStatus,
      netAmountXaf: amountOf(body.net_amount),
      feeAmountXaf: amountOf(body.client_fee),
      requestedAmountXaf: amountOf(body.requested_amount),
      currency: body.currency ?? null,
      msisdn: null,
      failureCode: gatewayStatus === 'failed' ? normalizeFailureCode(failureMessage) : null,
      failureMessage,
    }
  }

  /** SasPay has no lookup: Cameroon's operator is read from the number (see below). */
  async operatorOf(msisdn: string): Promise<MobileOperator | null> {
    return operatorFromCameroonMsisdn(msisdn)
  }

  private async request(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    options: { idempotencyKey?: string; tolerate?: readonly number[] } = {},
  ): Promise<{ status: number; body: SaspayBody }> {
    const controller = new AbortController()
    // The business is watching a screen; the webhook or the reconciliation job settles the
    // payment anyway, so a hanging provider must not hold our own request open.
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: controller.signal,
      })

      const text = await response.text()
      let parsed: SaspayBody = {}
      try {
        const raw = text ? (JSON.parse(text) as Record<string, unknown>) : {}
        // Some answers come wrapped as { success, data, code }, others flat (the OpenAPI examples).
        parsed = (typeof raw.data === 'object' && raw.data !== null && !Array.isArray(raw.data) ? raw.data : raw) as SaspayBody
        if (!response.ok && raw.error && typeof raw.error === 'object') parsed.error = raw.error as SaspayBody['error']
      } catch {
        if (response.ok) throw new PaymentGatewayError('SasPay returned a body that is not JSON', response.status)
      }

      if (!response.ok && !(options.tolerate ?? []).includes(response.status)) {
        // Only SasPay's error *code* is kept (e.g. invalid_method, no_route_available): the body
        // can carry the payer's number and e-mail, and this message reaches the logs (V14).
        throw new PaymentGatewayError(`SasPay refused the request (HTTP ${response.status}${errorCodeOf(parsed)})`, response.status)
      }

      return { status: response.status, body: parsed }
    } catch (err) {
      if (err instanceof PaymentGatewayError) throw err
      if (err instanceof Error && err.name === 'AbortError') {
        throw new PaymentGatewayError(`SasPay did not answer within ${this.timeoutMs}ms`)
      }
      throw new PaymentGatewayError(err instanceof Error ? err.message : String(err))
    } finally {
      clearTimeout(timer)
    }
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * SasPay's statuses mapped onto ours. Documented: PENDING, SUCCESS, FAILED; CANCELLED is
 * "not reachable today" but listed, and is treated as a non-successful terminal state.
 *
 * Anything unrecognised is 'pending': it grants nothing and leaves the decision to a later verify.
 * Guessing 'paid' on a status we do not understand would hand out a subscription.
 */
export function normalizeSaspayStatus(raw: string | undefined | null): GatewayStatus {
  switch (raw?.trim().toUpperCase()) {
    case 'SUCCESS':
      return 'paid'
    case 'FAILED':
    case 'CANCELLED':
    case 'CANCELED':
      return 'failed'
    default:
      return 'pending'
  }
}

/**
 * Cameroon's operator from a mobile number.
 *
 * Needed because SasPay requires the network and offers no lookup. Cameroon has no mobile number
 * portability in service, so the prefix decides the operator. Ranges (9-digit national number):
 *   MTN    — 67x, 650–654, 680–684
 *   Orange — 69x, 655–659, 685–689, 640
 * Anything else (Nexttel 66x, Camtel 62x, a landline, a foreign number) is null, and the caller
 * refuses the payment with a field error rather than sending the debit down a guessed rail.
 */
export function operatorFromCameroonMsisdn(msisdn: string): MobileOperator | null {
  const digits = msisdn.replace(/\D/g, '')
  const national = digits.startsWith('237') && digits.length === 12 ? digits.slice(3) : digits
  if (!/^6\d{8}$/.test(national)) return null
  const p2 = national.slice(0, 2)
  const p3 = Number(national.slice(0, 3))
  if (p2 === '67' || (p3 >= 650 && p3 <= 654) || (p3 >= 680 && p3 <= 684)) return 'MTN'
  if (p2 === '69' || (p3 >= 655 && p3 <= 659) || (p3 >= 685 && p3 <= 689) || p3 === 640) return 'ORANGE'
  return null
}

/**
 * Verifies a SasPay webhook: `X-Webhook-Signature` is the lowercase hex HMAC-SHA256 of
 * `${timestamp}.${rawBody}`, keyed by the webhook's signing secret, and `X-Webhook-Timestamp`
 * must be within SASPAY_WEBHOOK_TOLERANCE_SECONDS of our clock (replay protection).
 *
 * `rawBody` must be the bytes as received: re-serialising the parsed JSON changes them. The
 * comparison is constant-time, and every malformed input is a plain `false`.
 */
export function verifySaspaySignature(
  rawBody: string,
  signature: string | undefined,
  timestamp: string | undefined,
  secret: string,
  nowMs: number = Date.now(),
): boolean {
  if (!secret || !signature || !timestamp) return false
  if (!/^\d{1,12}$/.test(timestamp.trim())) return false
  const ts = Number(timestamp.trim())
  if (Math.abs(nowMs / 1000 - ts) > SASPAY_WEBHOOK_TOLERANCE_SECONDS) return false

  const provided = signature.trim().replace(/^sha256=/i, '').toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(provided)) return false

  const expected = createHmac('sha256', secret).update(`${timestamp.trim()}.${rawBody}`, 'utf8').digest('hex')
  return timingSafeEqual(Buffer.from(provided, 'hex'), Buffer.from(expected, 'hex'))
}

export interface SaspayEvent {
  event: string | null
  /** SasPay's payment id: our payments.provider_ref. */
  paymentId: string | null
  /**
   * Our own payments.id, from the metadata sent with the collection, when SasPay echoes it. Finds
   * the row when the collection timed out on our side before SasPay's id was stored.
   */
  ourPaymentId: string | null
}

/** Reads only what the route needs to find the payment; its status is then fetched from verify. */
export function parseSaspayEvent(body: unknown, eventHeader?: string | null): SaspayEvent {
  const payload = (body ?? {}) as Record<string, unknown>
  const data = (typeof payload.data === 'object' && payload.data !== null ? payload.data : {}) as Record<string, unknown>
  const metadata = (typeof data.metadata === 'object' && data.metadata !== null ? data.metadata : {}) as Record<string, unknown>
  const ours = stringOf(metadata.payment_id)
  return {
    event: stringOf(eventHeader) ?? stringOf(payload.event),
    paymentId: stringOf(data.id),
    ourPaymentId: ours && UUID.test(ours) ? ours : null,
  }
}

/** The transaction events that can change a collection. Anything else is acknowledged and ignored. */
export function isSaspayTransactionEvent(event: string | null): boolean {
  return event === 'transaction.success' || event === 'transaction.failed' || event === 'transaction.cancelled'
}

/** Refuses a checkout URL that is not https: it is about to be handed to a browser as a redirect. */
function safeCheckoutUrl(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null
  try {
    const url = new URL(raw.trim())
    return url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

function toDecimalString(amountXaf: number): string {
  return `${amountXaf}.00`
}

/** "5000.00" → 5000. Null for anything that is not a plain decimal number. */
function amountOf(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string' || !/^\d+(\.\d+)?$/.test(raw.trim())) return null
  return Number(raw.trim())
}

function toE164(msisdn: string): string {
  return `+${msisdn.replace(/\D/g, '')}`
}

/**
 * SasPay wants a first and a last name; a single-word name is used for both. A blank name is null,
 * and the collection is refused rather than sent under an invented identity.
 */
export function splitName(fullName: string): { first: string; last: string } | null {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return null
  if (parts.length === 1) return { first: parts[0]!, last: parts[0]! }
  return { first: parts[0]!, last: parts.slice(1).join(' ') }
}

function errorCodeOf(body: SaspayBody): string {
  const code = typeof body.error === 'object' && body.error ? body.error.code : body.code
  return typeof code === 'string' && /^[a-z0-9_]{1,64}$/i.test(code) ? `, ${code}` : ''
}

function stringOf(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}
