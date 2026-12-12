import { createHmac } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PaymentGatewayError, snapshotMatchesAmount, type PaymentSnapshot } from '../../../src/lib/providers/paymentGateway.js'
import {
  SASPAY_LIVE_BASE_URL,
  SASPAY_SANDBOX_BASE_URL,
  saspayBaseUrlFor,
  isSaspayTransactionEvent,
  normalizeSaspayStatus,
  operatorFromCameroonMsisdn,
  parseSaspayEvent,
  SaspayClient,
  splitName,
  verifySaspaySignature,
} from '../../../src/lib/providers/saspay.js'

const SECRET = 'a-saspay-signing-secret'
const NOW_MS = 1_800_000_000_000
const NOW_S = String(NOW_MS / 1000)

function sign(timestamp: string, body: string, secret = SECRET): string {
  return createHmac('sha256', secret).update(`${timestamp}.${body}`, 'utf8').digest('hex')
}

describe('verifySaspaySignature', () => {
  const body = JSON.stringify({ event: 'transaction.success', data: { id: 'abc' } })

  it('accepts a correct signature over timestamp.body', () => {
    expect(verifySaspaySignature(body, sign(NOW_S, body), NOW_S, SECRET, NOW_MS)).toBe(true)
  })

  it('rejects a signature made with another secret', () => {
    expect(verifySaspaySignature(body, sign(NOW_S, body, 'other'), NOW_S, SECRET, NOW_MS)).toBe(false)
  })

  it('rejects a body changed after signing, even by whitespace', () => {
    expect(verifySaspaySignature(`${body} `, sign(NOW_S, body), NOW_S, SECRET, NOW_MS)).toBe(false)
  })

  // The timestamp is inside the signed input, so it cannot be moved without breaking the signature;
  // and an old, correctly signed request is a replay.
  it('rejects a replay older than five minutes, and a timestamp from the future', () => {
    const old = String(NOW_MS / 1000 - 301)
    const future = String(NOW_MS / 1000 + 301)
    expect(verifySaspaySignature(body, sign(old, body), old, SECRET, NOW_MS)).toBe(false)
    expect(verifySaspaySignature(body, sign(future, body), future, SECRET, NOW_MS)).toBe(false)
    const edge = String(NOW_MS / 1000 - 299)
    expect(verifySaspaySignature(body, sign(edge, body), edge, SECRET, NOW_MS)).toBe(true)
  })

  it('rejects a signature whose timestamp header was swapped', () => {
    const other = String(NOW_MS / 1000 - 10)
    expect(verifySaspaySignature(body, sign(NOW_S, body), other, SECRET, NOW_MS)).toBe(false)
  })

  it('fails closed on a missing secret, header or timestamp, and on malformed values', () => {
    const good = sign(NOW_S, body)
    expect(verifySaspaySignature(body, good, NOW_S, '', NOW_MS)).toBe(false)
    expect(verifySaspaySignature(body, undefined, NOW_S, SECRET, NOW_MS)).toBe(false)
    expect(verifySaspaySignature(body, good, undefined, SECRET, NOW_MS)).toBe(false)
    expect(verifySaspaySignature(body, good, 'not-a-number', SECRET, NOW_MS)).toBe(false)
    expect(verifySaspaySignature(body, 'zz', NOW_S, SECRET, NOW_MS)).toBe(false)
    expect(verifySaspaySignature(body, good.slice(0, 63), NOW_S, SECRET, NOW_MS)).toBe(false)
  })
})

describe('operatorFromCameroonMsisdn', () => {
  it.each([
    ['+237670000000', 'MTN'],
    ['237650123456', 'MTN'],
    ['683123456', 'MTN'],
    ['+237690000000', 'ORANGE'],
    ['+237655000000', 'ORANGE'],
    ['+237686000000', 'ORANGE'],
  ])('%s is %s', (msisdn, operator) => {
    expect(operatorFromCameroonMsisdn(msisdn)).toBe(operator)
  })

  // A guessed rail would send the debit to the wrong operator: an unknown number is refused.
  it.each(['+237660000000', '+237222000000', '+33612345678', '+23767000000', ''])('%s has no operator', (msisdn) => {
    expect(operatorFromCameroonMsisdn(msisdn)).toBeNull()
  })
})

describe('normalizeSaspayStatus', () => {
  it('maps the documented statuses', () => {
    expect(normalizeSaspayStatus('SUCCESS')).toBe('paid')
    expect(normalizeSaspayStatus('FAILED')).toBe('failed')
    expect(normalizeSaspayStatus('CANCELLED')).toBe('failed')
    expect(normalizeSaspayStatus('PENDING')).toBe('pending')
  })

  // An unknown status must grant nothing.
  it('treats anything unrecognised as pending, never paid', () => {
    expect(normalizeSaspayStatus('COMPLETED')).toBe('pending')
    expect(normalizeSaspayStatus(undefined)).toBe('pending')
    expect(normalizeSaspayStatus('')).toBe('pending')
  })
})

describe('parseSaspayEvent and isSaspayTransactionEvent', () => {
  it('reads the event from the header first, and the payment id from data', () => {
    expect(parseSaspayEvent({ event: 'transaction.failed', data: { id: 'p1' } }, 'transaction.success')).toEqual({
      event: 'transaction.success',
      paymentId: 'p1',
      ourPaymentId: null,
    })
    expect(parseSaspayEvent(null)).toEqual({ event: null, paymentId: null, ourPaymentId: null })
  })

  it('reads our own id from the metadata, and only a uuid', () => {
    const ours = '11111111-2222-4333-8444-555555555555'
    expect(parseSaspayEvent({ data: { id: 'p1', metadata: { payment_id: ours } } }).ourPaymentId).toBe(ours)
    expect(parseSaspayEvent({ data: { id: 'p1', metadata: { payment_id: "1' OR 1=1" } } }).ourPaymentId).toBeNull()
  })

  it('acts only on transaction outcomes', () => {
    expect(isSaspayTransactionEvent('transaction.success')).toBe(true)
    expect(isSaspayTransactionEvent('transaction.failed')).toBe(true)
    expect(isSaspayTransactionEvent('transaction.created')).toBe(false)
    expect(isSaspayTransactionEvent('settlement.success')).toBe(false)
    expect(isSaspayTransactionEvent(null)).toBe(false)
  })
})

describe('splitName', () => {
  it('splits on the first space and never invents a name', () => {
    expect(splitName('Aïcha Ngo Bassa')).toEqual({ first: 'Aïcha', last: 'Ngo Bassa' })
    expect(splitName('  Mbarga ')).toEqual({ first: 'Mbarga', last: 'Mbarga' })
    expect(splitName('   ')).toBeNull()
  })
})

describe('SaspayClient', () => {
  const PAYMENT_ID = '9c3f2a10-4b7e-4f1a-9d2e-9b6a7c1e4a02'
  const OUR_ID = '11111111-2222-4333-8444-555555555555'

  afterEach(() => vi.unstubAllGlobals())

  function stubFetch(status: number, body: unknown) {
    const calls: { url: string; init: RequestInit }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init })
        return new Response(JSON.stringify(body), { status })
      }),
    )
    return calls
  }

  const request = {
    externalId: OUR_ID,
    amountXaf: 5000,
    msisdn: '+237670000000',
    operator: 'MTN' as const,
    description: 'klnda — abonnement mensuel',
    customer: { email: 'owner@example.com', fullName: 'Aïcha Ngo' },
  }

  it('sends a softpay with the bearer key, an idempotency key, a decimal amount and DEDUCTED fees', async () => {
    const calls = stubFetch(201, { message: 'Payment pushed successfully', id: PAYMENT_ID, status: 'PENDING', checkout_url: '' })
    const client = new SaspayClient({ apiKey: 'sk_test_x', baseUrl: 'https://saspay.test/api/v1' })

    const result = await client.initiateCollection(request)

    expect(result).toMatchObject({ providerRef: PAYMENT_ID, status: 'pending', checkoutUrl: null })
    expect(calls[0]!.url).toBe('https://saspay.test/api/v1/payments/softpay/')
    const headers = calls[0]!.init.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer sk_test_x')
    expect(headers['Idempotency-Key']).toBe(OUR_ID)
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({
      amount: '5000.00',
      currency: 'XAF',
      country: 'CM',
      network: 'mtn_cm',
      fee_charge_mode: 'DEDUCTED',
      customer: { email: 'owner@example.com', first_name: 'Aïcha', last_name: 'Ngo', phone: '+237670000000' },
      metadata: { payment_id: OUR_ID },
    })
  })

  it('returns an Orange Money checkout URL, but only an https one', async () => {
    stubFetch(201, { id: PAYMENT_ID, status: 'PENDING', checkout_url: 'https://pay.saspay.me/c/abc' })
    const client = new SaspayClient({ apiKey: 'sk_test_x' })
    expect((await client.initiateCollection({ ...request, operator: 'ORANGE' })).checkoutUrl).toBe('https://pay.saspay.me/c/abc')

    stubFetch(201, { id: PAYMENT_ID, status: 'PENDING', checkout_url: 'javascript:alert(1)' })
    expect((await client.initiateCollection(request)).checkoutUrl).toBeNull()
  })

  it('refuses an accepted collection without an id, and surfaces only the error code of a refusal', async () => {
    stubFetch(201, { status: 'PENDING' })
    const client = new SaspayClient({ apiKey: 'sk_test_x' })
    await expect(client.initiateCollection(request)).rejects.toBeInstanceOf(PaymentGatewayError)

    stubFetch(422, { message: 'Réseau inconnu: +237670000000', code: 'invalid_method' })
    const err = await client.initiateCollection(request).then(
      () => new Error('expected a rejection'),
      (e: unknown) => e as Error,
    )
    expect(err.message).toContain('invalid_method')
    expect(err.message).not.toContain('+237670000000')
  })

  it('refuses to start without a payer or with a non-whole amount, before any network call', async () => {
    const calls = stubFetch(201, {})
    const client = new SaspayClient({ apiKey: 'sk_test_x' })
    await expect(client.initiateCollection({ ...request, customer: undefined })).rejects.toBeInstanceOf(PaymentGatewayError)
    await expect(client.initiateCollection({ ...request, amountXaf: 49.5 })).rejects.toBeInstanceOf(PaymentGatewayError)
    await expect(client.initiateCollection({ ...request, customer: { email: 'a@b.c', fullName: ' ' } })).rejects.toBeInstanceOf(PaymentGatewayError)
    expect(calls).toHaveLength(0)
  })

  it('verifies a payment and reads its amounts', async () => {
    const calls = stubFetch(200, {
      id: PAYMENT_ID,
      status: 'SUCCESS',
      requested_amount: '5000.00',
      net_amount: '4900.00',
      client_fee: '100.00',
      currency: 'XAF',
    })
    const client = new SaspayClient({ apiKey: 'sk_test_x', baseUrl: 'https://saspay.test/api/v1' })
    const snapshot = await client.getPayment(PAYMENT_ID)
    expect(calls[0]!.url).toBe(`https://saspay.test/api/v1/payments/${PAYMENT_ID}/verify/`)
    expect(snapshot).toMatchObject({ status: 'paid', requestedAmountXaf: 5000, netAmountXaf: 4900, currency: 'XAF' })
  })

  it('reads a wrapped { success, data } answer the same way', async () => {
    stubFetch(200, { success: true, data: { id: PAYMENT_ID, status: 'FAILED', failure_reason: 'Insufficient balance' }, code: 200 })
    const snapshot = await new SaspayClient({ apiKey: 'sk_test_x' }).getPayment(PAYMENT_ID)
    expect(snapshot).toMatchObject({ status: 'failed', failureCode: 'INSUFFICIENT_FUNDS' })
  })

  it('answers null for an unknown payment, and never puts a non-uuid in the path', async () => {
    const calls = stubFetch(404, { message: 'Transaction introuvable.', code: 'not_found' })
    const client = new SaspayClient({ apiKey: 'sk_test_x' })
    expect(await client.getPayment(PAYMENT_ID)).toBeNull()
    expect(await client.getPayment('../../wallet')).toBeNull()
    expect(calls).toHaveLength(1)
  })
})

describe('snapshotMatchesAmount', () => {
  const base: PaymentSnapshot = { providerRef: 'x', status: 'paid', netAmountXaf: 4900, feeAmountXaf: 100, requestedAmountXaf: null, currency: null, msisdn: null, failureCode: null, failureMessage: null }

  it('accepts a SasPay report of exactly the price, in XAF', () => {
    expect(snapshotMatchesAmount({ ...base, requestedAmountXaf: 5000, currency: 'XAF' }, 5000)).toBe(true)
  })

  it('refuses another amount, another currency, or a missing amount', () => {
    expect(snapshotMatchesAmount({ ...base, requestedAmountXaf: 4999, currency: 'XAF' }, 5000)).toBe(false)
    expect(snapshotMatchesAmount({ ...base, requestedAmountXaf: 5000, currency: 'XOF' }, 5000)).toBe(false)
    expect(snapshotMatchesAmount({ ...base, requestedAmountXaf: null, currency: 'XAF' }, 5000)).toBe(false)
  })

  // A paid status alone is not enough to grant a period.
  it('refuses a report that carries no figures at all', () => {
    expect(snapshotMatchesAmount(base, 5000)).toBe(false)
  })
})

// SasPay's sandbox and live APIs are separate servers that each know only their own keys: a test
// key sent to the live API is answered "invalid key". The key picks the server.
describe('SaspayClient server', () => {
  const PAYMENT_ID = '9c3f2a10-4b7e-4f1a-9d2e-9b6a7c1e4a02'
  afterEach(() => vi.unstubAllGlobals())

  it('sends a test key to the sandbox and a live key to the live API', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { calls.push(url); return new Response('{}', { status: 404 }) }))
    await new SaspayClient({ apiKey: 'sk_test_x' }).getPayment(PAYMENT_ID)
    await new SaspayClient({ apiKey: 'sk_live_x' }).getPayment(PAYMENT_ID)
    expect(calls[0]).toBe(`${SASPAY_SANDBOX_BASE_URL}/payments/${PAYMENT_ID}/verify/`)
    expect(calls[1]).toBe(`${SASPAY_LIVE_BASE_URL}/payments/${PAYMENT_ID}/verify/`)
  })

  it('never sends anything but an sk_test_ key to the sandbox', () => {
    expect(saspayBaseUrlFor('sk_test_abc')).toBe('https://sandbox-api.saspay.me/api/v1')
    for (const key of ['sk_live_abc', 'SK_TEST_abc', 'abc', '']) expect(saspayBaseUrlFor(key)).toBe('https://api.saspay.me/api/v1')
  })
})
