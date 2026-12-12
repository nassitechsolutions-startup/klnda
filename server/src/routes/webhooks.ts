/**
 * Provider callbacks (klnda-spec.md §16).
 *
 *   POST /api/webhooks/mobile-money  -- KPay: signature verified, idempotent (§10.5)
 *   POST /api/webhooks/saspay        -- SasPay: signature + timestamp verified, then verify (§10.5)
 *   POST /api/webhooks/whatsapp      -- WhatsApp delivery statuses; arms the SMS fallback (§15)
 *
 * These are the only endpoints in the application that are both unauthenticated and able to change
 * money or notification state, so three properties matter more than anything else here:
 *
 *   1. They authenticate by signature over the exact bytes received, and fail closed — including
 *      when no secret is configured, since an unconfigured secret must not mean an open endpoint.
 *   2. They are idempotent. Every provider redelivers, and §119's own requirement is a unique
 *      idempotency key in the database. A redelivered callback is normal traffic, not an error.
 *   3. They answer 200 to a callback they have already handled or cannot act on. A provider that
 *      gets a 4xx/5xx retries, so returning an error for a condition that will never change buys
 *      an infinite redelivery loop and nothing else.
 *
 * They are also exempt from the global rate limit (lib/security.ts): a burst of payment callbacks
 * after an outage is exactly when every one of them must arrive.
 *
 * Note on KPay: its status webhooks are still "en cours d'intégration" per its own reference, so
 * today payments are settled by lib/jobs/reconcilePayments.ts polling the API. This endpoint is
 * what §16 requires and is ready for the day KPay delivers; both paths write through
 * lib/paymentsStore.ts, so whichever arrives first settles the payment and the other is a no-op.
 */
import { acceptsPaymentEvent, type PaymentsMode } from '../lib/paymentsMode.js'
import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { enqueueFallback, loadPreferences } from '../lib/notifications/queue.js'
import { fallbackAllowed, isTemplateKey, routeFor } from '../lib/notifications/matrix.js'
import { isSettled } from '../lib/payments.js'
import { applyPaymentFailure, applyPaymentSuccess, loadSettleablePayment } from '../lib/paymentsStore.js'
import { isPaymentEvent, KPAY_EVENT_HEADER, KPAY_SIGNATURE_HEADER, parseCallback, snapshotMatchesAmount, verifyWebhookSignature, type PaymentGateway } from '../lib/providers/kpay.js'
import {
  isSaspayTransactionEvent,
  parseSaspayEvent,
  SASPAY_EVENT_HEADER,
  SASPAY_SIGNATURE_HEADER,
  SASPAY_TIMESTAMP_HEADER,
  verifySaspaySignature,
} from '../lib/providers/saspay.js'

export interface WebhookRoutesOptions extends FastifyPluginOptions {
  db: Queryable
  /** SMS_ENABLED: when off, a failed WhatsApp delivery arms no SMS fallback (matrix.ts). */
  smsEnabled?: boolean
  /** PAYMENTS_MODE: which payment events may settle anything (lib/paymentsMode.ts). */
  paymentsMode?: PaymentsMode
  kpayWebhookSecret: string | undefined
  /** SASPAY_WEBHOOK_SECRET: the signing secret the SasPay dashboard showed once. */
  saspayWebhookSecret?: string | undefined
  /** The configured gateway. The SasPay webhook asks it for the payment's real status. */
  paymentGateway?: PaymentGateway | undefined
  whatsappWebhookSecret: string | undefined
  /**
   * Whether this deployment is production.
   *
   * KPay's sandbox and live environments share one base URL and one webhook endpoint, and every
   * transaction carries `isTest` through to the callback. A production deployment must therefore
   * refuse a test event: crediting a subscription from a simulated payment is a free subscription.
   */
  isProduction: boolean
}

/** Fastify discards the raw body once it has parsed JSON; HMAC needs the original bytes. */
interface RawBodyRequest extends FastifyRequest {
  rawBody?: string
}

interface NotificationRow {
  id: string
  idempotency_key: string
  template_key: string
  locale: string
  payload: Record<string, unknown>
  recipient_user_id: string | null
  appointment_id: string | null
  business_id: string | null
  to_address: string
  status: string
}

export async function webhookRoutes(fastify: FastifyInstance, opts: WebhookRoutesOptions) {
  const { db, kpayWebhookSecret, saspayWebhookSecret, paymentGateway, whatsappWebhookSecret, isProduction, smsEnabled = true, paymentsMode = 'live' } = opts

  // Keeps the body as received, for the signature. Re-serialising the parsed object would change
  // key order and whitespace and invalidate every signature. Scoped to this plugin, so the rest
  // of the API keeps Fastify's own parser.
  fastify.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    const raw = typeof body === 'string' ? body : body.toString('utf8')
    ;(request as RawBodyRequest).rawBody = raw
    if (raw.trim() === '') {
      done(null, {})
      return
    }
    try {
      done(null, JSON.parse(raw))
    } catch {
      // A body that is not JSON cannot be a legitimate callback and will not become one on
      // retry. Parsed as null so the route answers rather than Fastify returning a 400 the
      // provider would keep retrying.
      done(null, null)
    }
  })

  /**
   * §10.5 / §16: "KPay : idempotent, signature vérifiée".
   *
   * The signature is verified before anything is read out of the payload, because an unverified
   * payload is an unauthenticated stranger's input and this endpoint can mark a subscription paid.
   */
  fastify.post('/mobile-money', async (request: FastifyRequest, reply: FastifyReply) => {
    const rawBody = (request as RawBodyRequest).rawBody ?? ''

    // No secret configured means no request can be verified, so none is accepted. Failing closed
    // is the only safe reading: the alternative is an open endpoint that grants subscriptions
    // (ASVS L3 V13 — no insecure default).
    if (!kpayWebhookSecret) {
      request.log.error({ webhook: 'mobile-money' }, 'KPAY_WEBHOOK_SECRET is not configured; refusing the callback')
      reply.code(503).send({ error: { code: 'WEBHOOK_NOT_CONFIGURED' } })
      return
    }

    const signature = request.headers[KPAY_SIGNATURE_HEADER]
    if (!verifyWebhookSignature(rawBody, typeof signature === 'string' ? signature : undefined, kpayWebhookSecret)) {
      // 401 and nothing more. The response says nothing about what was wrong with the signature,
      // and the log carries no part of the payload — it is unauthenticated input (V14).
      request.log.warn({ webhook: 'mobile-money' }, 'Rejected a callback with an invalid signature')
      reply.code(401).send({ error: { code: 'INVALID_SIGNATURE' } })
      return
    }

    const eventHeader = request.headers[KPAY_EVENT_HEADER]
    const callback = parseCallback(request.body, typeof eventHeader === 'string' ? eventHeader : null)

    // payout.* and refund.* reach this endpoint whenever no type-specific callback URL is
    // configured in the dashboard. Neither settles a subscription payment, and acting on one
    // would move the wrong row. 200, because retrying will not change what the event is.
    if (!isPaymentEvent(callback.event)) {
      reply.code(200).send({ status: 'ignored', reason: 'not-a-payment-event' })
      return
    }

    // A simulated payment must never credit a real subscription, and in test mode (PAYMENTS_MODE=
    // test) a real one must not settle a test period either: each mode settles its own kind only
    // (lib/paymentsMode.ts). Outside production both are accepted, so the sandbox stays usable.
    if (!acceptsPaymentEvent(callback.isTest, paymentsMode, isProduction)) {
      request.log.error({ webhook: 'mobile-money', paymentsMode, isTest: callback.isTest }, 'Refused a payment event of the wrong kind for this mode')
      reply.code(200).send({ status: 'ignored', reason: paymentsMode === 'test' ? 'live-event' : 'test-event' })
      return
    }

    if (!callback.externalId && !callback.providerRef) {
      request.log.warn({ webhook: 'mobile-money' }, 'Signed callback carried no identifier')
      reply.code(200).send({ status: 'ignored' })
      return
    }

    const payment = await loadSettleablePayment(db, callback.externalId, callback.providerRef)
    if (!payment) {
      // Signed, so it is from KPay, but about a payment we do not have. 200: retrying will not
      // make the row appear, and a 404 would loop forever.
      request.log.warn({ webhook: 'mobile-money' }, 'Signed callback for an unknown payment')
      reply.code(200).send({ status: 'ignored' })
      return
    }

    // The raw body is always recorded — including for a redelivery and for a status not acted on
    // — so a provider-shape mismatch is diagnosable from the database instead of invisible.
    await db.query('UPDATE payments SET raw_callback = $1::jsonb WHERE id = $2', [rawBody || '{}', payment.id])

    if (isSettled(payment.status)) {
      // Money taken for a payment we already wrote off. The reconciliation job gives up on a
      // collection nobody approved after ABANDON_AFTER_HOURS and records it as ECHEC; if the
      // subscriber then approves it, KPay reports it paid and the row is no longer PENDING, so
      // nothing applies it. The business has paid and received nothing.
      //
      // This is deliberately not auto-settled: reversing a written-off payment hours later would
      // start a subscription period from the wrong instant, and the attempt has already been
      // counted against the two-strikes rule. It is logged at error level instead, because the
      // one thing that must not happen is for it to pass unnoticed — it needs a human to refund
      // or to credit the period.
      if (callback.status === 'paid' && payment.status === 'ECHEC') {
        request.log.error(
          { webhook: 'mobile-money', paymentId: payment.id, businessId: payment.business_id, amountXaf: payment.amount_xaf },
          'KPay settled a payment this deployment had already written off — needs manual reconciliation',
        )
        reply.code(200).send({ status: 'already-settled', reason: 'settled-after-write-off' })
        return
      }

      // Otherwise: redelivery of a callback already applied. Normal provider behaviour, accepted
      // and changing nothing. This is the idempotency §119 asks for.
      reply.code(200).send({ status: 'already-settled' })
      return
    }

    if (callback.status === 'pending') {
      reply.code(200).send({ status: 'pending' })
      return
    }

    if (callback.status === 'paid') {
      // The amount is checked against what was asked for, not taken on trust.
      //
      // The payload is signed, so this is not about a forged callback in the ordinary case — it is
      // defence in depth for the two ways the figures can still diverge: a leaked webhook secret
      // letting someone claim a token payment settles a yearly plan, and a provider-side error
      // reporting a partial collection as complete. Granting a full period for less than the full
      // amount is the kind of mistake that is only noticed at reconciliation.
      //
      // `amount` is the gross figure KPay was asked to collect, not the net it credits after its
      // commission, so it matches payments.amount_xaf exactly. A callback that omits it entirely
      // is accepted: there is nothing to disagree with.
      if (callback.amountXaf !== null && callback.amountXaf !== payment.amount_xaf) {
        request.log.error(
          { webhook: 'mobile-money', paymentId: payment.id, expected: payment.amount_xaf, reported: callback.amountXaf },
          'Refused a settlement whose amount does not match the payment',
        )
        // 200: retrying will not make the figures agree, and the payment stays PENDING so the
        // reconciliation job asks KPay directly rather than this being silently dropped.
        reply.code(200).send({ status: 'ignored', reason: 'amount-mismatch' })
        return
      }

      const applied = await applyPaymentSuccess(db, payment, { msisdn: callback.msisdn, providerRef: callback.providerRef })
      reply.code(200).send({ status: applied ? 'paid' : 'already-settled' })
      return
    }

    const applied = await applyPaymentFailure(db, payment, {
      code: callback.failureCode,
      message: callback.failureMessage,
      msisdn: callback.msisdn,
    })
    reply.code(200).send({ status: applied ? 'failed' : 'already-settled' })
  })

  /**
   * §10.5 / §16: SasPay's payment events.
   *
   * Authenticated twice. First the signature: an HMAC over `timestamp.rawBody`, with the timestamp
   * inside SasPay's 300-second window, so a captured callback cannot be replayed later. Then the
   * payload is not believed at all: it only names a payment, and its status and amount are read
   * back from SasPay's own verify endpoint with our API key. A leaked webhook secret therefore
   * cannot settle anything SasPay itself does not report as paid.
   *
   * That read-back is also why there is no isTest check here, unlike KPay: in production the API key
   * is a test key in test mode and a live key in live mode (lib/providers/gateways.ts refuses any
   * other pairing), and a payment that verify returns through that key belongs to that environment.
   * Outside production either key is accepted on purpose (the sandbox must stay usable), so a
   * staging deployment given a live key with PAYMENTS_MODE=test would record real payments as test
   * ones. Deliberately not guarded here: it needs a misconfigured non-production deployment, and
   * production cannot start that way.
   *
   * Answers: 503 when unconfigured or when SasPay cannot be asked (it retries), 401 on a bad
   * signature, and 200 for everything handled or that a retry would not change.
   */
  fastify.post('/saspay', async (request: FastifyRequest, reply: FastifyReply) => {
    const rawBody = (request as RawBodyRequest).rawBody ?? ''

    // Fail closed: no secret means no request can be verified, so none is accepted.
    if (!saspayWebhookSecret) {
      request.log.error({ webhook: 'saspay' }, 'SASPAY_WEBHOOK_SECRET is not configured; refusing the callback')
      reply.code(503).send({ error: { code: 'WEBHOOK_NOT_CONFIGURED' } })
      return
    }

    const signature = request.headers[SASPAY_SIGNATURE_HEADER]
    const timestamp = request.headers[SASPAY_TIMESTAMP_HEADER]
    if (
      !verifySaspaySignature(
        rawBody,
        typeof signature === 'string' ? signature : undefined,
        typeof timestamp === 'string' ? timestamp : undefined,
        saspayWebhookSecret,
      )
    ) {
      request.log.warn({ webhook: 'saspay' }, 'Rejected a callback with an invalid or expired signature')
      reply.code(401).send({ error: { code: 'INVALID_SIGNATURE' } })
      return
    }

    const eventHeader = request.headers[SASPAY_EVENT_HEADER]
    const event = parseSaspayEvent(request.body, typeof eventHeader === 'string' ? eventHeader : null)

    // The dashboard's test button. Signed, so it proves the secret matches; nothing to settle.
    if (event.event === 'webhook.test') {
      reply.code(200).send({ status: 'ok' })
      return
    }

    // settlement.*, wallet_transfer.* and transaction.created concern no subscription payment.
    if (!isSaspayTransactionEvent(event.event)) {
      reply.code(200).send({ status: 'ignored', reason: 'not-a-payment-event' })
      return
    }

    if (!event.paymentId) {
      request.log.warn({ webhook: 'saspay' }, 'Signed callback carried no payment id')
      reply.code(200).send({ status: 'ignored' })
      return
    }

    // SasPay rows only, by SasPay's id; or by our own id echoed in the metadata, for a row whose
    // collection timed out before SasPay's id was stored (and only then: a row that already has a
    // SasPay id is never matched to another one).
    const found = await db.query<{ id: string }>(
      `SELECT id FROM payments
        WHERE provider = 'saspay'
          AND (provider_ref = $1 OR ($2::uuid IS NOT NULL AND provider_ref IS NULL AND id = $2::uuid))
        LIMIT 1`,
      [event.paymentId, event.ourPaymentId],
    )
    const payment = found.rows[0] ? await loadSettleablePayment(db, found.rows[0].id, null) : null
    if (!payment) {
      // Signed, but about a payment we do not have (another integration on the same merchant).
      // Retrying will not make the row appear. A success is logged at error level: if it is ours,
      // money was taken for nothing we can see, and a human has to look.
      if (event.event === 'transaction.success') {
        request.log.error({ webhook: 'saspay', saspayPaymentId: event.paymentId }, 'SasPay reported a success for a payment this deployment cannot find')
      }
      reply.code(200).send({ status: 'ignored' })
      return
    }

    // Recorded only while the payment is open: a later event (a replay, a cancelled after a
    // success) must not overwrite the callback that actually settled it.
    await db.query("UPDATE payments SET raw_callback = $1::jsonb WHERE id = $2 AND status = 'PENDING'", [rawBody || '{}', payment.id])

    if (!paymentGateway || paymentGateway.name !== 'saspay') {
      // The status cannot be confirmed without the SasPay client. 503 so SasPay retries once the
      // deployment is configured; the reconciliation job does not cover this case either.
      request.log.error({ webhook: 'saspay', paymentId: payment.id }, 'SasPay callback received but SasPay is not the configured gateway')
      reply.code(503).send({ error: { code: 'PAYMENTS_NOT_CONFIGURED' } })
      return
    }

    let snapshot
    try {
      snapshot = await paymentGateway.getPayment(event.paymentId)
    } catch (err) {
      request.log.error({ webhook: 'saspay', paymentId: payment.id, error: err instanceof Error ? err.message : String(err) }, 'Could not verify a SasPay payment')
      reply.code(503).send({ error: { code: 'VERIFY_FAILED' } })
      return
    }

    if (!snapshot) {
      // Signed callback, yet verify does not know the id with our key: a callback from the other
      // environment (test vs live). It settles nothing here.
      request.log.error({ webhook: 'saspay', paymentId: payment.id }, 'SasPay verify does not know a payment its webhook reported')
      reply.code(200).send({ status: 'ignored', reason: 'not-verifiable' })
      return
    }

    if (isSettled(payment.status)) {
      if (snapshot.status === 'paid' && payment.status === 'ECHEC') {
        // Same case as KPay's: money taken for a payment already written off. Needs a human.
        request.log.error(
          { webhook: 'saspay', paymentId: payment.id, businessId: payment.business_id, amountXaf: payment.amount_xaf },
          'SasPay settled a payment this deployment had already written off — needs manual reconciliation',
        )
      }
      reply.code(200).send({ status: 'already-settled' })
      return
    }

    if (snapshot.status === 'pending') {
      reply.code(200).send({ status: 'pending' })
      return
    }

    if (snapshot.status === 'paid') {
      // DEDUCTED: the business pays exactly the price, so the requested amount must equal it, in XAF.
      // A paid status without the figures to check is not enough to grant a period.
      if (!snapshotMatchesAmount(snapshot, payment.amount_xaf)) {
        request.log.error(
          { webhook: 'saspay', paymentId: payment.id, expected: payment.amount_xaf, reported: snapshot.requestedAmountXaf, currency: snapshot.currency },
          'Refused a settlement whose amount or currency does not match the payment',
        )
        reply.code(200).send({ status: 'ignored', reason: 'amount-mismatch' })
        return
      }
      const applied = await applyPaymentSuccess(db, payment, {
        providerRef: snapshot.providerRef,
        netAmountXaf: snapshot.netAmountXaf,
        feeAmountXaf: snapshot.feeAmountXaf,
      })
      reply.code(200).send({ status: applied ? 'paid' : 'already-settled' })
      return
    }

    const applied = await applyPaymentFailure(db, payment, { code: snapshot.failureCode, message: snapshot.failureMessage })
    reply.code(200).send({ status: applied ? 'failed' : 'already-settled' })
  })

  /**
   * §15: WhatsApp delivery statuses. A `failed` or `undelivered` status is one of the four
   * triggers that arm the SMS fallback.
   *
   * Signed the same way and for the same reason — a forged callback here would not move money,
   * but it would let a stranger make the platform send SMS at our expense.
   */
  fastify.post('/whatsapp', async (request: FastifyRequest, reply: FastifyReply) => {
    const rawBody = (request as RawBodyRequest).rawBody ?? ''

    if (!whatsappWebhookSecret) {
      request.log.error({ webhook: 'whatsapp' }, 'WHATSAPP_WEBHOOK_SECRET is not configured; refusing the callback')
      reply.code(503).send({ error: { code: 'WEBHOOK_NOT_CONFIGURED' } })
      return
    }

    const signature = request.headers[ZINDUA_SIGNATURE_HEADER]
    if (!verifyWebhookSignature(rawBody, typeof signature === 'string' ? signature : undefined, whatsappWebhookSecret)) {
      request.log.warn({ webhook: 'whatsapp' }, 'Rejected a callback with an invalid signature')
      reply.code(401).send({ error: { code: 'INVALID_SIGNATURE' } })
      return
    }

    const event = parseWhatsAppCallback(request.body)

    // Zindua sends email failures through the same `email.failed` event, telling the two apart by
    // `data.channel`. An email that bounced must not arm a WhatsApp message's SMS fallback.
    if (event.channel !== null && event.channel.toLowerCase() !== 'whatsapp') {
      reply.code(200).send({ status: 'ignored', reason: 'not-whatsapp' })
      return
    }

    if (!event.providerRef && !event.idempotencyKey) {
      reply.code(200).send({ status: 'ignored' })
      return
    }

    const notification = await loadNotification(db, event.providerRef, event.idempotencyKey)
    if (!notification) {
      reply.code(200).send({ status: 'ignored' })
      return
    }

    if (event.status === 'delivered') {
      // §5.8: delivered_at is what the 120-second rule reads. Recording it is what stops the
      // fallback firing for a message that did arrive.
      await db.query("UPDATE notifications SET delivered_at = COALESCE(delivered_at, now()), status = 'sent' WHERE id = $1", [
        notification.id,
      ])
      reply.code(200).send({ status: 'delivered' })
      return
    }

    if (event.status !== 'failed') {
      reply.code(200).send({ status: 'ignored' })
      return
    }

    await db.query('UPDATE notifications SET status = $1, error = $2 WHERE id = $3', [
      'failed',
      event.reason ?? 'whatsapp delivery failed',
      notification.id,
    ])

    const fallbackQueued = smsEnabled ? await armSmsFallback(db, notification) : false
    reply.code(200).send({ status: 'failed', fallbackQueued })
  })
}

interface WhatsAppEvent {
  providerRef: string | null
  idempotencyKey: string | null
  status: 'delivered' | 'failed' | 'unknown'
  /** Zindua's own channel field. An email failure must not arm an SMS fallback. */
  channel: string | null
  reason: string | null
}

export const ZINDUA_SIGNATURE_HEADER = 'x-zindua-signature'

/**
 * Reads a Zindua delivery-status callback.
 *
 * Zindua's event vocabulary is `email.delivered` and `email.failed`, and — this is the part worth
 * knowing — **`email.failed` also carries WhatsApp delivery errors**, distinguished by
 * `data.channel === 'whatsapp'`. So the event name alone is not enough: the channel decides whether
 * an event concerns a WhatsApp message at all.
 *
 * §15 lists `failed` and `undelivered` as the statuses that arm the SMS fallback, so a bare
 * `status` field is accepted too, for the same event delivered in a flatter shape.
 *
 * Anything unrecognised is 'unknown' and changes nothing. Guessing 'failed' would send an SMS for
 * a message that may well have arrived — at our cost and to the recipient's confusion.
 */
export function parseWhatsAppCallback(body: unknown): WhatsAppEvent {
  const payload = (body ?? {}) as Record<string, unknown>
  const data = (typeof payload.data === 'object' && payload.data !== null ? payload.data : payload) as Record<string, unknown>

  const event = stringOrNull(payload.event) ?? stringOrNull(data.event)
  const rawStatus = (stringOrNull(data.status) ?? '').toLowerCase()

  const status: WhatsAppEvent['status'] = event
    ? event.toLowerCase().endsWith('.delivered')
      ? 'delivered'
      : event.toLowerCase().endsWith('.failed')
        ? 'failed'
        : 'unknown'
    : rawStatus === 'delivered' || rawStatus === 'read'
      ? 'delivered'
      : rawStatus === 'failed' || rawStatus === 'undelivered'
        ? 'failed'
        : 'unknown'

  return {
    providerRef: stringOrNull(data.messageId) ?? stringOrNull(data.message_id) ?? stringOrNull(data.id),
    idempotencyKey: stringOrNull(data.idempotency_key) ?? stringOrNull(data.idempotencyKey),
    status,
    channel: stringOrNull(data.channel) ?? stringOrNull(payload.channel),
    reason: stringOrNull(data.reason) ?? stringOrNull(data.error) ?? stringOrNull(data.message),
  }
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

async function loadNotification(db: Queryable, providerRef: string | null, idempotencyKey: string | null): Promise<NotificationRow | null> {
  const result = await db.query<NotificationRow>(
    `SELECT id, idempotency_key, template_key, locale, payload, recipient_user_id,
            appointment_id, business_id, to_address, status
       FROM notifications
      WHERE (($1::text IS NOT NULL AND provider_ref = $1) OR ($2::text IS NOT NULL AND idempotency_key = $2))
        AND channel = 'whatsapp'
      LIMIT 1`,
    [providerRef, idempotencyKey],
  )
  return result.rows[0] ?? null
}

/**
 * §15: the SMS fallback, armed by a failed delivery status.
 *
 * The same gates as the worker's own fallback path, for the same reasons: the template must be one
 * we know (a stale row must not crash this), its route must allow a fallback, and the recipient
 * must not have turned SMS off. enqueueFallback is itself idempotent — the ':sms' key is UNIQUE —
 * so a redelivered failure cannot queue a second SMS.
 */
async function armSmsFallback(db: Queryable, notification: NotificationRow): Promise<boolean> {
  if (!isTemplateKey(notification.template_key)) return false
  const route = routeFor(notification.template_key)
  const preferences = await loadPreferences(db, notification.recipient_user_id)
  if (!fallbackAllowed(route, preferences)) return false

  const queued = await enqueueFallback(db, notification, {
    toAddress: notification.to_address,
    recipientUserId: notification.recipient_user_id,
    appointmentId: notification.appointment_id,
    businessId: notification.business_id,
  })
  return queued !== null
}
