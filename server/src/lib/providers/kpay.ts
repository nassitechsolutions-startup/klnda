/**
 * KPay — the Mobile Money aggregator (klnda-spec.md §10.5, §18.12: fixed by the signed contract).
 *
 * Written against KPay's published OpenAPI reference (KPAY · API Paiements · v1.0.0,
 * https://admin.kpay.site). Three things in that reference shape everything below:
 *
 *  1. **Authentication is two headers**, `X-API-Key` and `X-Secret-Key` — not a bearer token.
 *     Both are required on every call.
 *  2. **There is no `currency` field.** The currency is *deduced* from `provider`, never declared.
 *     `MTN_MOMO_CMR` and `ORANGE_CMR` both imply XAF. Sending an amount without knowing which
 *     rail it is going down is how you charge 5000 of the wrong unit, so `provider` is required
 *     here too rather than optional.
 *  3. **Collections are asynchronous and the webhook is not live yet** — the reference states
 *     status webhooks are "en cours d'intégration". KPay polls the provider itself for 90 seconds
 *     after init, and recommends a webhook endpoint over aggressive polling. So the signed webhook
 *     exists (§16 requires it) *and* `getPayment` is here for the reconciliation job that settles
 *     payments until the webhook is delivered. Relying on the webhook alone today would leave
 *     every payment PENDING forever.
 *
 * `externalId` is our own `payments.id`. It is KPay's idempotency key: a second init with the same
 * value answers 409 rather than debiting twice, which is exactly the behaviour we want on a retry.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { normalizeFailureCode, type FailureCode } from '../payments.js'

export const KPAY_SIGNATURE_HEADER = 'x-kpay-signature'
/** KPay names the event here, e.g. 'payment.completed'. Fastify lowercases header names. */
export const KPAY_EVENT_HEADER = 'x-kpay-event'
export const KPAY_DEFAULT_BASE_URL = 'https://admin.kpay.site'

/** Cameroon's two Mobile Money rails, as KPay names them. The country and currency follow. */
export const KPAY_PROVIDERS_CM = ['MTN_MOMO_CMR', 'ORANGE_CMR'] as const
export type KpayProvider = (typeof KPAY_PROVIDERS_CM)[number]

/**
 * The smallest collection KPay accepts, in XAF.
 *
 * 100, not the 50 its reference states for /payments/init: a 50 XAF request is answered
 * `400 "Le montant minimum autorisé pour un paiement est de 100 XAF"`. Measured against the
 * sandbox, because the documented figure was wrong and a rejected init would otherwise leave a
 * PENDING payment with no counterpart at the provider.
 */
export const KPAY_MIN_AMOUNT_XAF = 100

/**
 * Verifies a webhook signature.
 *
 * `rawBody` must be the bytes as received. Re-serialising the parsed JSON would change key order
 * and whitespace and break every signature — which is why the webhook route installs its own
 * content-type parser to keep the original string.
 *
 * This matches KPay's documented scheme exactly: an HMAC-SHA256 hex digest of the raw JSON body
 * in `X-KPAY-Signature`, keyed by KPAY_WEBHOOK_SECRET, compared in constant time. KPay's own
 * documentation says not to re-serialise the body and to compare in constant time, and notes that
 * this signature is distinct from the gateway return-URL one.
 *
 * KPay documents no timestamp in the signed input and therefore no replay window; the mitigation
 * it prescribes is idempotent processing keyed on paymentId/externalId, which is what
 * lib/paymentsStore.ts enforces in SQL.
 *
 * Accepts a bare hex digest or one prefixed `sha256=`, since providers differ and the prefix
 * carries no secret. Everything else is refused: a missing or empty header, a digest of the wrong
 * length, a non-hex digest.
 *
 * The comparison is `timingSafeEqual`, not `===`. A comparison that returns on the first differing
 * byte leaks, through its own timing, how much of a guess was right — enough to recover a valid
 * signature one byte at a time.
 */
export function verifyWebhookSignature(rawBody: string, header: string | undefined, secret: string): boolean {
  if (!secret) return false
  if (!header) return false

  const provided = header.trim().replace(/^sha256=/i, '').toLowerCase()
  if (!/^[0-9a-f]+$/.test(provided)) return false

  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')
  // Length is not a secret, and timingSafeEqual throws on a length mismatch, so it is checked
  // first rather than guarded against.
  if (provided.length !== expected.length) return false

  return timingSafeEqual(Buffer.from(provided, 'hex'), Buffer.from(expected, 'hex'))
}

export interface CollectionRequest {
  /** Our own payments.id. KPay's idempotency key — a repeat answers 409, never a second debit. */
  externalId: string
  amountXaf: number
  /** The number to debit. Accepts our stored E.164; normalized below. */
  msisdn: string
  /** Required: KPay deduces the country and the currency from it, and never guesses. */
  provider: KpayProvider
  description: string
  /** The payer, for providers that require one on the collection (SasPay). KPay ignores it. */
  customer?: { email: string; fullName: string }
}

export type GatewayStatus = 'pending' | 'paid' | 'failed'

export interface CollectionResult {
  /** KPay's `reference`, e.g. 'KPAY-20260514-ABC123' — stored in payments.provider_ref. */
  providerRef: string
  /** KPay's own `id`, accepted by GET /payments/{id} alongside the reference. */
  kpayId: string | null
  status: GatewayStatus
  /**
   * True when KPay answered 409: a payment with this externalId already exists. Not an error —
   * it is the idempotent answer to a retry, and the caller should reconcile rather than re-init.
   */
  alreadyExists: boolean
  failureCode?: FailureCode
  /**
   * A page the payer must open to approve the debit (SasPay on Orange Money). Null when the
   * request was pushed to the handset. Always https.
   */
  checkoutUrl?: string | null
}

export interface PaymentSnapshot {
  providerRef: string | null
  kpayId: string | null
  status: GatewayStatus
  /** KPay's net of its commission. The platform receives this, not `amount` — see §10.5 notes. */
  netAmountXaf: number | null
  feeAmountXaf: number | null
  /** The gross amount the provider was asked to collect, when it reports one (SasPay). */
  requestedAmountXaf?: number | null
  /** The currency the provider reports, when it reports one (SasPay). */
  currency?: string | null
  msisdn: string | null
  failureCode: FailureCode | null
  failureMessage: string | null
}

/** Implemented by the real client and by the test double, so routes depend on neither. */
export interface PaymentGateway {
  /** Recorded in payments.provider, and what the reconciliation job selects its rows by. */
  readonly name: 'kpay' | 'saspay'
  initiateCollection(request: CollectionRequest): Promise<CollectionResult>
  getPayment(idOrReference: string): Promise<PaymentSnapshot | null>
  predictProvider(msisdn: string): Promise<KpayProvider | null>
}

/**
 * Whether a provider's own report of a payment carries the price we asked for, in XAF.
 *
 * One rule for the webhook and the reconciliation job, so the two settling paths cannot disagree
 * (CONTRIBUTING.md: a rule expressed twice drifts). A provider that reports the gross amount
 * (SasPay: requestedAmountXaf is always present, null when missing) must report exactly the price;
 * a missing figure is a refusal, since a paid status alone is not enough to grant a period. A
 * provider whose snapshot has no such field (KPay's GET) is not checked here; the KPay webhook
 * checks its own payload's amount.
 */
export function snapshotMatchesAmount(snapshot: PaymentSnapshot, amountXaf: number): boolean {
  if (!('requestedAmountXaf' in snapshot)) return true
  return snapshot.currency === 'XAF' && snapshot.requestedAmountXaf === amountXaf
}

export class PaymentGatewayError extends Error {
  readonly status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'PaymentGatewayError'
    this.status = status
  }
}

export interface KpayClientOptions {
  apiKey: string
  /** The X-Secret-Key header. Required by every endpoint; a call without it answers 401. */
  secretKey: string
  baseUrl?: string
  timeoutMs?: number
}

const DEFAULT_TIMEOUT_MS = 20_000

interface KpayPaymentBody {
  id?: string
  reference?: string
  providerReference?: string | null
  status?: string
  amount?: number
  netAmount?: number | null
  feeAmount?: number | null
  phoneNumber?: string | null
  externalId?: string
  failureReason?: string | null
  message?: string
}

export class KpayClient implements PaymentGateway {
  readonly name = 'kpay' as const
  private readonly apiKey: string
  private readonly secretKey: string
  private readonly baseUrl: string
  private readonly timeoutMs: number

  constructor(options: KpayClientOptions) {
    this.apiKey = options.apiKey
    this.secretKey = options.secretKey
    this.baseUrl = (options.baseUrl ?? KPAY_DEFAULT_BASE_URL).replace(/\/+$/, '')
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  }

  async initiateCollection(request: CollectionRequest): Promise<CollectionResult> {
    if (!Number.isInteger(request.amountXaf) || request.amountXaf < KPAY_MIN_AMOUNT_XAF) {
      // Caught here rather than sent: KPay answers 400, and a rejected collection would leave a
      // PENDING row with no counterpart at the provider.
      throw new PaymentGatewayError(`A Mobile Money collection must be a whole amount of at least ${KPAY_MIN_AMOUNT_XAF} XAF`)
    }

    // 409 only: it is the idempotent answer to a repeated externalId. A 400 here is a refusal
    // and must surface as an error.
    const { status, body } = await this.request(
      'POST',
      '/api/v1/payments/init',
      {
        amount: request.amountXaf,
        provider: request.provider,
        phoneNumber: toKpayPhone(request.msisdn),
        externalId: request.externalId,
        description: request.description,
      },
      [409],
    )

    if (status === 409) {
      // Idempotent retry: the payment already exists. The caller reconciles with getPayment
      // instead of treating this as a failure, which would strand a real collection.
      return { providerRef: '', kpayId: null, status: 'pending', alreadyExists: true }
    }

    // KPay's own documented 201 carries both `id` and `reference`. A success that names neither
    // leaves us unable to reconcile the payment afterwards, so it is a failure rather than a
    // PENDING row nothing can ever settle.
    if (!body.reference && !body.id) {
      throw new PaymentGatewayError(`KPay accepted the collection (HTTP ${status}) without returning a reference`, status)
    }

    const gatewayStatus = normalizeGatewayStatus(body.status)
    return {
      providerRef: body.reference ?? '',
      kpayId: body.id ?? null,
      status: gatewayStatus,
      alreadyExists: false,
      ...(gatewayStatus === 'failed' ? { failureCode: normalizeFailureCode(body.failureReason ?? body.message) } : {}),
    }
  }

  async getPayment(idOrReference: string): Promise<PaymentSnapshot | null> {
    // 404 is an answer: KPay has no such payment.
    const { status, body } = await this.request('GET', `/api/v1/payments/${encodeURIComponent(idOrReference)}`, undefined, [404])
    // 404 is a real answer, not an error: KPay has no such payment. The caller decides what that
    // means for a row of ours.
    if (status === 404) return null
    return toSnapshot(body)
  }

  /**
   * POST /api/v1/payments/predict-provider.
   *
   * KPay's reference is explicit that the result is a suggestion and that the caller stays
   * responsible for the provider sent to init. It is used anyway because the alternative —
   * inferring the rail from the number's prefix — is wrong the moment a number is ported, and
   * getting it wrong means routing a debit down the other operator's rail.
   *
   * Returns null rather than throwing on an unrecognised number, so the caller can refuse the
   * payment with a field error instead of a 500.
   */
  async predictProvider(msisdn: string): Promise<KpayProvider | null> {
    // 400 is an answer here: the number is not one KPay can route.
    const { status, body } = await this.request('POST', '/api/v1/payments/predict-provider', { phoneNumber: toKpayPhone(msisdn) }, [400])
    if (status === 400) return null
    const provider = (body as { provider?: string }).provider
    return provider && isKpayProvider(provider) ? provider : null
  }

  /**
   * @param tolerate statuses that are a meaningful answer rather than a failure, and are returned
   * for the caller to interpret instead of thrown. Which ones those are depends on the endpoint:
   * a 400 from predict-provider means "this number is not routable", while a 400 from
   * /payments/init means the collection was refused — swallowing that one would leave a PENDING
   * payment with nothing behind it.
   */
  private async request(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    tolerate: readonly number[] = [],
  ): Promise<{ status: number; body: KpayPaymentBody }> {
    const controller = new AbortController()
    // A hanging payment request must not hold our own HTTP request open: the subscriber is
    // watching a screen, and the webhook or the reconciliation job is what actually settles this.
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'X-API-Key': this.apiKey,
          'X-Secret-Key': this.secretKey,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: controller.signal,
      })

      const text = await response.text()
      let parsed: KpayPaymentBody = {}
      try {
        parsed = text ? (JSON.parse(text) as KpayPaymentBody) : {}
      } catch {
        if (response.ok) throw new PaymentGatewayError('KPay returned a body that is not JSON', response.status)
      }

      if (!response.ok && !tolerate.includes(response.status)) {
        // The response body is deliberately not included: it can carry the subscriber's number,
        // and this message reaches the logs (ASVS L3 V14 — no sensitive data in logs).
        throw new PaymentGatewayError(`KPay refused the request (HTTP ${response.status})`, response.status)
      }

      return { status: response.status, body: parsed }
    } catch (err) {
      if (err instanceof PaymentGatewayError) throw err
      if (err instanceof Error && err.name === 'AbortError') {
        throw new PaymentGatewayError(`KPay did not answer within ${this.timeoutMs}ms`)
      }
      throw new PaymentGatewayError(err instanceof Error ? err.message : String(err))
    } finally {
      clearTimeout(timer)
    }
  }
}

export function isKpayProvider(value: string): value is KpayProvider {
  return (KPAY_PROVIDERS_CM as readonly string[]).includes(value)
}

/**
 * KPay accepts 9 digits, 10 with a leading 0, or 12 with the country code. We store E.164
 * (`+237XXXXXXXXX`), so dropping the '+' gives the 12-digit form it documents.
 */
export function toKpayPhone(msisdn: string): string {
  return msisdn.replace(/\D/g, '')
}

/**
 * KPay's status vocabulary mapped onto ours.
 *
 * Documented live statuses are PENDING, PROCESSING, COMPLETED, FAILED and CANCELLED; SUBMITTED
 * additionally appears in the sandbox (one test number stays there on purpose). COMPLETED, FAILED
 * and CANCELLED are terminal.
 *
 * CANCELLED maps to 'failed' rather than its own state: §10.5 counts attempts, and a subscriber
 * who declined the push has made an attempt that did not pay.
 *
 * Anything unrecognised becomes 'pending' — never 'paid' and never 'failed'. Pending is the only
 * safe default: it grants nothing, settles nothing, and leaves the webhook or the reconciliation
 * job to decide. Guessing 'paid' on a status we did not understand would hand out a subscription.
 */
export function normalizeGatewayStatus(raw: string | undefined | null): GatewayStatus {
  switch (raw?.trim().toUpperCase()) {
    case 'COMPLETED':
      return 'paid'
    case 'FAILED':
    case 'CANCELLED':
      return 'failed'
    case 'PENDING':
    case 'PROCESSING':
    case 'SUBMITTED':
      return 'pending'
    default:
      return 'pending'
  }
}

function toSnapshot(body: KpayPaymentBody): PaymentSnapshot {
  const status = normalizeGatewayStatus(body.status)
  return {
    providerRef: body.reference ?? null,
    kpayId: body.id ?? null,
    status,
    netAmountXaf: body.netAmount ?? null,
    feeAmountXaf: body.feeAmount ?? null,
    msisdn: body.phoneNumber ?? null,
    failureCode: status === 'failed' ? normalizeFailureCode(body.failureReason) : null,
    failureMessage: status === 'failed' ? (body.failureReason ?? null) : null,
  }
}

/** The event names KPay sends in X-KPAY-Event. Only the payment.* family concerns this API. */
export const KPAY_PAYMENT_EVENTS = ['payment.completed', 'payment.failed', 'payment.cancelled'] as const

/**
 * Whether an event name is one the Mobile Money webhook should act on.
 *
 * KPay sends payout.* and refund.* to the same endpoint when no type-specific callback URL is
 * configured. Those concern withdrawals from our own wallet and refunds, neither of which settles
 * a subscription payment, so acting on them would move the wrong row. An absent header is allowed:
 * the payload's own status is what decides, and refusing on a missing header would make us
 * dependent on a detail KPay could legitimately change.
 */
export function isPaymentEvent(event: string | null | undefined): boolean {
  if (!event) return true
  return (KPAY_PAYMENT_EVENTS as readonly string[]).includes(event.trim().toLowerCase())
}

export interface KpayCallback {
  /** X-KPAY-Event, when present. */
  event: string | null
  /** Our payments.id, echoed back in externalId. */
  externalId: string | null
  /** KPay's own reference (KPAY-…), stored in payments.provider_ref. */
  providerRef: string | null
  /** KPay's transaction id. */
  kpayId: string | null
  status: GatewayStatus
  msisdn: string | null
  amountXaf: number | null
  failureCode: FailureCode | null
  failureMessage: string | null
  /**
   * KPay carries `isTest` through to webhooks so test events can be told from live ones.
   *
   * This matters more than it looks: both environments share one base URL and one webhook
   * endpoint, so a sandbox event can reach a production deployment. Crediting a subscription from
   * a simulated payment would be a free subscription, so the route refuses a test event in
   * production. Null when absent — only an explicit true is treated as a test event.
   */
  isTest: boolean | null
}

/**
 * Reads a status callback (KPay's documented webhook payload).
 *
 * Documented fields: event, paymentId, reference, status, amount, phoneNumber, externalId,
 * metadata, completedAt, failedAt, failureReason, timestamp.
 *
 * Lenient about *names* — a `data` wrapper and a couple of plausible spellings cost nothing to
 * accept — and strict about *meaning*: an unrecognised status is 'pending', so the route does
 * nothing, the payment stays PENDING, and the whole body is kept in payments.raw_callback. A shape
 * mismatch is then a diagnosable no-op rather than an unpaid subscription.
 */
export function parseCallback(body: unknown, eventHeader?: string | null): KpayCallback {
  const payload = (body ?? {}) as Record<string, unknown>
  // Some providers wrap the resource in `data`; unwrapping costs nothing and saves a silent miss.
  const data = (typeof payload.data === 'object' && payload.data !== null ? payload.data : payload) as Record<string, unknown>

  const status = normalizeGatewayStatus(stringOf(data.status))
  const failureMessage = stringOf(data.failureReason) ?? stringOf(data.message)

  return {
    event: stringOf(eventHeader) ?? stringOf(data.event),
    externalId: stringOf(data.externalId),
    providerRef: stringOf(data.reference),
    kpayId: stringOf(data.paymentId) ?? stringOf(data.id),
    status,
    msisdn: stringOf(data.phoneNumber),
    amountXaf: numberOf(data.amount),
    failureCode: status === 'failed' ? normalizeFailureCode(failureMessage) : null,
    failureMessage: status === 'failed' ? failureMessage : null,
    isTest: typeof data.isTest === 'boolean' ? data.isTest : null,
  }
}

function stringOf(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function numberOf(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}
