import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { FAILURE_CODES } from '../../../src/lib/payments.js'
import {
  isKpayProvider,
  isPaymentEvent,
  KPAY_MIN_AMOUNT_XAF,
  KpayClient,
  normalizeGatewayStatus,
  parseCallback,
  PaymentGatewayError,
  toKpayPhone,
  verifyWebhookSignature,
} from '../../../src/lib/providers/kpay.js'

const SECRET = 'a-webhook-secret'

function sign(body: string, secret = SECRET): string {
  return createHmac('sha256', secret).update(body, 'utf8').digest('hex')
}

describe('verifyWebhookSignature', () => {
  const body = JSON.stringify({ event: 'payment.completed', externalId: 'abc' })

  it('accepts a correct digest', () => {
    expect(verifyWebhookSignature(body, sign(body), SECRET)).toBe(true)
  })

  // Providers differ on the prefix and it carries no secret, so both forms are accepted. Zindua
  // documents the `sha256=` form explicitly.
  it('accepts the sha256= prefix and ignores case', () => {
    expect(verifyWebhookSignature(body, `sha256=${sign(body)}`, SECRET)).toBe(true)
    expect(verifyWebhookSignature(body, sign(body).toUpperCase(), SECRET)).toBe(true)
  })

  it('rejects a digest computed with another secret', () => {
    expect(verifyWebhookSignature(body, sign(body, 'not-the-secret'), SECRET)).toBe(false)
  })

  // The signature covers the exact bytes. This is why the route keeps the raw body instead of
  // re-serialising the parsed object: the same JSON with different key order is a different string.
  it('rejects a body that changed by a single character', () => {
    expect(verifyWebhookSignature(`${body} `, sign(body), SECRET)).toBe(false)
  })

  it('rejects the same fields re-serialised in another order', () => {
    const reordered = JSON.stringify({ externalId: 'abc', event: 'payment.completed' })
    expect(verifyWebhookSignature(reordered, sign(body), SECRET)).toBe(false)
  })

  // Fails closed: an unsigned request can never pass, whatever else is true of it.
  it('rejects a missing or empty header', () => {
    expect(verifyWebhookSignature(body, undefined, SECRET)).toBe(false)
    expect(verifyWebhookSignature(body, '', SECRET)).toBe(false)
  })

  // An unconfigured secret must not mean an open endpoint (ASVS L3 V13 — no insecure default).
  it('rejects everything when no secret is configured', () => {
    expect(verifyWebhookSignature(body, sign(body), '')).toBe(false)
  })

  // timingSafeEqual throws on a length mismatch, and a non-hex digest would throw in Buffer.from.
  // Both have to be refused rather than crash the route, which would be a 500 a provider retries.
  it('refuses a malformed digest instead of throwing', () => {
    expect(verifyWebhookSignature(body, 'abc123', SECRET)).toBe(false)
    expect(verifyWebhookSignature(body, 'zzzz', SECRET)).toBe(false)
    expect(verifyWebhookSignature(body, `${sign(body)}00`, SECRET)).toBe(false)
  })
})

describe('normalizeGatewayStatus', () => {
  it('settles only on COMPLETED', () => {
    expect(normalizeGatewayStatus('COMPLETED')).toBe('paid')
  })

  // A subscriber who declined the push has made an attempt that did not pay, which §10.5 counts.
  it.each(['FAILED', 'CANCELLED'])('treats %s as a failure', (raw) => {
    expect(normalizeGatewayStatus(raw)).toBe('failed')
  })

  // SUBMITTED is real: one of KPay's Cameroon test numbers stays there on purpose.
  it.each(['PENDING', 'PROCESSING', 'SUBMITTED'])('leaves %s pending', (raw) => {
    expect(normalizeGatewayStatus(raw)).toBe('pending')
  })

  // The only safe default. Guessing 'paid' on a status we did not understand would hand out a
  // subscription; guessing 'failed' would count an attempt that may yet succeed.
  it('treats anything unrecognised as pending, never paid', () => {
    expect(normalizeGatewayStatus('SOMETHING_NEW')).toBe('pending')
    expect(normalizeGatewayStatus(undefined)).toBe('pending')
    expect(normalizeGatewayStatus(null)).toBe('pending')
  })
})

describe('isPaymentEvent', () => {
  it.each(['payment.completed', 'payment.failed', 'payment.cancelled'])('acts on %s', (event) => {
    expect(isPaymentEvent(event)).toBe(true)
  })

  // These reach the same endpoint whenever no type-specific callback URL is configured. Neither
  // settles a subscription payment, and acting on one would move the wrong row.
  it.each(['payout.completed', 'refund.completed', 'refund.failed'])('ignores %s', (event) => {
    expect(isPaymentEvent(event)).toBe(false)
  })

  // The payload's own status decides; refusing on a missing header would make us depend on a
  // detail KPay could legitimately change.
  it('allows an absent event header', () => {
    expect(isPaymentEvent(null)).toBe(true)
    expect(isPaymentEvent(undefined)).toBe(true)
  })
})

describe('parseCallback', () => {
  // KPay's documented webhook payload.
  const completed = {
    event: 'payment.completed',
    paymentId: 'pay_abc123',
    reference: 'KPAY-20260514-ABC123',
    status: 'COMPLETED',
    amount: 5000,
    phoneNumber: '237653456789',
    externalId: '11111111-1111-4111-8111-111111111111',
    completedAt: '2026-05-14T10:02:30.000Z',
    failedAt: null,
    failureReason: null,
    timestamp: '2026-05-14T10:02:31.000Z',
  }

  it('reads a completed payment', () => {
    const callback = parseCallback(completed, 'payment.completed')

    expect(callback.status).toBe('paid')
    expect(callback.externalId).toBe('11111111-1111-4111-8111-111111111111')
    expect(callback.providerRef).toBe('KPAY-20260514-ABC123')
    expect(callback.kpayId).toBe('pay_abc123')
    expect(callback.msisdn).toBe('237653456789')
    expect(callback.amountXaf).toBe(5000)
    expect(callback.failureCode).toBeNull()
  })

  it('reads a failure and maps its reason', () => {
    const callback = parseCallback({ ...completed, status: 'FAILED', failureReason: 'PAYER_LIMIT_REACHED' }, 'payment.failed')

    expect(callback.status).toBe('failed')
    expect(callback.failureCode).toBe(FAILURE_CODES.LIMIT_EXCEEDED)
    // The provider's own wording is kept, so a code we do not recognise stays readable.
    expect(callback.failureMessage).toBe('PAYER_LIMIT_REACHED')
  })

  // Both environments share one base URL and one webhook endpoint, so a sandbox event can reach a
  // production deployment. The route refuses it there; this just has to surface the flag.
  it('surfaces the isTest flag, and only when it is explicitly true', () => {
    expect(parseCallback({ ...completed, isTest: true }).isTest).toBe(true)
    expect(parseCallback({ ...completed, isTest: false }).isTest).toBe(false)
    // Absent is null, not false: "we were not told" is not the same as "this is live".
    expect(parseCallback(completed).isTest).toBeNull()
  })

  it('unwraps a payload nested under data', () => {
    const callback = parseCallback({ event: 'payment.completed', data: completed })

    expect(callback.status).toBe('paid')
    expect(callback.externalId).toBe('11111111-1111-4111-8111-111111111111')
  })

  // A shape mismatch has to be a diagnosable no-op, not an unpaid subscription.
  it('returns pending for an empty or unrecognised body', () => {
    expect(parseCallback({}).status).toBe('pending')
    expect(parseCallback(null).status).toBe('pending')
    expect(parseCallback({ status: 'WHATEVER' }).status).toBe('pending')
  })

  // The header wins when present, since it is KPay's own statement of what the event is.
  it('prefers the event header over a field in the body', () => {
    expect(parseCallback({ ...completed, event: 'payment.failed' }, 'payment.completed').event).toBe('payment.completed')
  })
})

describe('toKpayPhone', () => {
  // We store E.164; KPay documents 9, 10 or 12 digits, so dropping the '+' gives the 12-digit form.
  it('strips everything that is not a digit', () => {
    expect(toKpayPhone('+237653456789')).toBe('237653456789')
    expect(toKpayPhone('+237 6 53 45 67 89')).toBe('237653456789')
  })
})

describe('isKpayProvider', () => {
  it('accepts Cameroon rails and refuses anything else', () => {
    expect(isKpayProvider('MTN_MOMO_CMR')).toBe(true)
    expect(isKpayProvider('ORANGE_CMR')).toBe(true)
    expect(isKpayProvider('MTN_MOMO_UGA')).toBe(false)
    expect(isKpayProvider('nonsense')).toBe(false)
  })
})

describe('KpayClient', () => {
  function clientWith(handler: (url: string, init: RequestInit) => Promise<Response>) {
    const calls: { url: string; init: RequestInit }[] = []
    const originalFetch = globalThis.fetch
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} })
      return handler(String(input), init ?? {})
    }) as typeof fetch
    const client = new KpayClient({ apiKey: 'kpay_test_x', secretKey: 'a'.repeat(64) })
    return { client, calls, restore: () => void (globalThis.fetch = originalFetch) }
  }

  function jsonResponse(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  }

  // Both headers, every call. KPay answers 401 to a request carrying only the API key.
  it('authenticates with X-API-Key and X-Secret-Key', async () => {
    const { client, calls, restore } = clientWith(async () =>
      jsonResponse(201, { id: 'pay_1', reference: 'KPAY-1', status: 'PENDING' }),
    )
    try {
      await client.initiateCollection({
        externalId: 'ext-1',
        amountXaf: 5000,
        msisdn: '+237653456789',
        provider: 'MTN_MOMO_CMR',
        description: 'klnda',
      })
      const headers = calls[0]?.init.headers as Record<string, string>
      expect(headers['X-API-Key']).toBe('kpay_test_x')
      expect(headers['X-Secret-Key']).toBe('a'.repeat(64))
    } finally {
      restore()
    }
  })

  // There is no `currency` field on this endpoint: KPay deduces it from `provider`. Sending an
  // amount without the provider is how you charge the wrong unit.
  it('sends the provider and no currency, and normalizes the number', async () => {
    const { client, calls, restore } = clientWith(async () =>
      jsonResponse(201, { id: 'pay_1', reference: 'KPAY-1', status: 'PENDING' }),
    )
    try {
      await client.initiateCollection({
        externalId: 'ext-1',
        amountXaf: 5000,
        msisdn: '+237653456789',
        provider: 'ORANGE_CMR',
        description: 'klnda',
      })
      const body = JSON.parse(String(calls[0]?.init.body)) as Record<string, unknown>
      expect(body.provider).toBe('ORANGE_CMR')
      expect(body.phoneNumber).toBe('237653456789')
      expect(body.externalId).toBe('ext-1')
      expect(body).not.toHaveProperty('currency')
    } finally {
      restore()
    }
  })

  it('returns the reference and leaves the payment pending', async () => {
    const { client, restore } = clientWith(async () =>
      jsonResponse(201, { id: 'pay_abc', reference: 'KPAY-20260514-ABC', status: 'PENDING' }),
    )
    try {
      const result = await client.initiateCollection({
        externalId: 'ext-1',
        amountXaf: 5000,
        msisdn: '+237653456789',
        provider: 'MTN_MOMO_CMR',
        description: 'klnda',
      })
      expect(result.providerRef).toBe('KPAY-20260514-ABC')
      expect(result.kpayId).toBe('pay_abc')
      expect(result.status).toBe('pending')
      expect(result.alreadyExists).toBe(false)
    } finally {
      restore()
    }
  })

  // 409 is KPay's idempotent answer to a repeated externalId, not a failure. Treating it as one
  // would strand a collection that is really in flight.
  it('reports a duplicate externalId as alreadyExists rather than throwing', async () => {
    const { client, restore } = clientWith(async () =>
      jsonResponse(409, { statusCode: 409, message: 'Transaction with this externalId already exists' }),
    )
    try {
      const result = await client.initiateCollection({
        externalId: 'ext-1',
        amountXaf: 5000,
        msisdn: '+237653456789',
        provider: 'MTN_MOMO_CMR',
        description: 'klnda',
      })
      expect(result.alreadyExists).toBe(true)
      expect(result.status).toBe('pending')
    } finally {
      restore()
    }
  })

  // Measured against the sandbox: a 400 from /payments/init is a refusal, not a meaningful answer.
  // Swallowing it produced a CollectionResult with an empty reference and a PENDING payment row
  // nothing could ever settle.
  it('throws on a refused collection instead of reporting it pending', async () => {
    const { client, restore } = clientWith(async () =>
      jsonResponse(400, {
        statusCode: 400,
        code: 'BAD_REQUEST',
        message: 'Le montant minimum autorise pour un paiement est de 100 XAF',
      }),
    )
    try {
      await expect(
        client.initiateCollection({
          externalId: 'ext-1',
          amountXaf: 5000,
          msisdn: '+237653456789',
          provider: 'MTN_MOMO_CMR',
          description: 'klnda',
        }),
      ).rejects.toThrow(PaymentGatewayError)
    } finally {
      restore()
    }
  })

  // A 2xx that names no transaction leaves nothing to reconcile against, so it is a failure rather
  // than a PENDING row that can never settle.
  it('throws when an accepted collection carries no reference', async () => {
    const { client, restore } = clientWith(async () => jsonResponse(201, { status: 'PENDING' }))
    try {
      await expect(
        client.initiateCollection({
          externalId: 'ext-1',
          amountXaf: 5000,
          msisdn: '+237653456789',
          provider: 'MTN_MOMO_CMR',
          description: 'klnda',
        }),
      ).rejects.toThrow(/without returning a reference/)
    } finally {
      restore()
    }
  })

  // Caught before the request: KPay answers 400, which would leave a PENDING row with no
  // counterpart at the provider. The minimum is 100 XAF, measured — its reference says 50.
  it('refuses an amount below the Mobile Money minimum without calling out', async () => {
    const { client, calls, restore } = clientWith(async () => jsonResponse(201, {}))
    try {
      await expect(
        client.initiateCollection({
          externalId: 'ext-1',
          amountXaf: KPAY_MIN_AMOUNT_XAF - 1,
          msisdn: '+237653456789',
          provider: 'MTN_MOMO_CMR',
          description: 'klnda',
        }),
      ).rejects.toThrow(PaymentGatewayError)
      expect(calls).toHaveLength(0)
    } finally {
      restore()
    }
  })

  it('reads a completed payment snapshot with its net amount', async () => {
    const { client, restore } = clientWith(async () =>
      jsonResponse(200, {
        id: 'pay_abc',
        reference: 'KPAY-1',
        status: 'COMPLETED',
        amount: 5000,
        netAmount: 4900,
        feeAmount: 100,
        phoneNumber: '237653456789',
      }),
    )
    try {
      const snapshot = await client.getPayment('KPAY-1')
      expect(snapshot?.status).toBe('paid')
      // The platform receives the net, not the amount: KPay's commission comes off the top.
      expect(snapshot?.netAmountXaf).toBe(4900)
      expect(snapshot?.feeAmountXaf).toBe(100)
    } finally {
      restore()
    }
  })

  // 404 is an answer, not an error: KPay has no such payment, and the caller decides what that
  // means for a row of ours.
  it('returns null for a payment KPay does not have', async () => {
    const { client, restore } = clientWith(async () => jsonResponse(404, { statusCode: 404, message: 'Transaction not found' }))
    try {
      expect(await client.getPayment('KPAY-missing')).toBeNull()
    } finally {
      restore()
    }
  })

  it('throws on an authentication failure', async () => {
    const { client, restore } = clientWith(async () => jsonResponse(401, { statusCode: 401, message: 'Invalid API credentials' }))
    try {
      await expect(client.getPayment('KPAY-1')).rejects.toThrow(PaymentGatewayError)
    } finally {
      restore()
    }
  })

  // The thrown message must not carry the response body: it can contain the subscriber's number
  // and this message reaches the logs (ASVS L3 V14).
  it('does not put the response body in the error message', async () => {
    const { client, restore } = clientWith(async () => jsonResponse(500, { message: 'failed for 237653456789' }))
    try {
      await expect(client.getPayment('KPAY-1')).rejects.toThrow(/HTTP 500/)
      await expect(client.getPayment('KPAY-1')).rejects.not.toThrow(/237653456789/)
    } finally {
      restore()
    }
  })

  it('predicts the provider for a number', async () => {
    const { client, restore } = clientWith(async () => jsonResponse(201, { country: 'CMR', provider: 'MTN_MOMO_CMR' }))
    try {
      expect(await client.predictProvider('+237670000001')).toBe('MTN_MOMO_CMR')
    } finally {
      restore()
    }
  })

  // Null rather than a throw, so the caller can refuse the payment with a field error instead of
  // a 500 — and so a provider outside Cameroon is never routed to.
  it('returns null for an unrecognised number or a foreign rail', async () => {
    const unrecognised = clientWith(async () => jsonResponse(400, { statusCode: 400, message: 'Invalid number' }))
    try {
      expect(await unrecognised.client.predictProvider('+1555')).toBeNull()
    } finally {
      unrecognised.restore()
    }

    const foreign = clientWith(async () => jsonResponse(201, { country: 'UGA', provider: 'MTN_MOMO_UGA' }))
    try {
      expect(await foreign.client.predictProvider('+256700000000')).toBeNull()
    } finally {
      foreign.restore()
    }
  })
})
