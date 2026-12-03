import { describe, expect, it } from 'vitest'
import { MBOASMS_MAX_IDEMPOTENCY_KEY_LENGTH, MBOASMS_MAX_RECIPIENTS, MboaSmsClient, mboaSmsFailureReason } from '../../../src/lib/providers/mboaSms.js'
import { MessagingError } from '../../../src/lib/providers/types.js'
import { fakeFetch } from './fakeFetch.js'

function client(fetchImpl: ReturnType<typeof fakeFetch>, senderId?: string) {
  return new MboaSmsClient({ apiKey: 'mboa_test_key', baseUrl: 'https://mboa.test', senderId, fetchImpl })
}

const ACCEPTED = { status: 200, body: { requestId: 'req-1', status: 'ACCEPTED', success: true, remainingCredit: 500 } }

describe('MboaSmsClient', () => {
  it('posts the send with the API key header and the recipient list', async () => {
    const fetchImpl = fakeFetch([ACCEPTED])

    const result = await client(fetchImpl, 'KLNDA').send({
      phoneNumbers: ['+237655001001'],
      message: 'klnda : votre code est 123456.',
    })

    expect(result.requestId).toBe('req-1')
    const call = fetchImpl.calls[0]!
    expect(call.url).toBe('https://mboa.test/api/v1/developer/sms/send')
    expect(call.headers['X-API-Key']).toBe('mboa_test_key')
    expect(call.body).toEqual({
      phoneNumbers: ['+237655001001'],
      message: 'klnda : votre code est 123456.',
      senderId: 'KLNDA',
    })
  })

  it('omits senderId when none is configured, letting the account default apply', async () => {
    const fetchImpl = fakeFetch([ACCEPTED])

    await client(fetchImpl).send({ phoneNumbers: ['+237655001001'], message: 'hello' })

    expect(fetchImpl.calls[0]!.body).not.toHaveProperty('senderId')
  })

  // spec §15: "jamais deux envois pour le même idempotency_key". MboaSMS enforces this upstream
  // when the header is present, which is why the queue's per-channel key is passed through.
  it('forwards the idempotency key as a header', async () => {
    const fetchImpl = fakeFetch([ACCEPTED])

    await client(fetchImpl).send({
      phoneNumbers: ['+237655001001'],
      message: 'hello',
      idempotencyKey: 'phone_otp:abc:sms',
    })

    expect(fetchImpl.calls[0]!.headers['Idempotency-Key']).toBe('phone_otp:abc:sms')
  })

  it('rejects an idempotency key over the provider limit before sending', async () => {
    const fetchImpl = fakeFetch([])

    await expect(
      client(fetchImpl).send({
        phoneNumbers: ['+237655001001'],
        message: 'hello',
        idempotencyKey: 'x'.repeat(MBOASMS_MAX_IDEMPOTENCY_KEY_LENGTH + 1),
      }),
    ).rejects.toThrow(/character limit/)
    expect(fetchImpl.calls).toHaveLength(0)
  })

  it('rejects an empty or oversized recipient list before sending', async () => {
    const fetchImpl = fakeFetch([])

    await expect(client(fetchImpl).send({ phoneNumbers: [], message: 'hello' })).rejects.toThrow(/at least one recipient/)
    await expect(
      client(fetchImpl).send({ phoneNumbers: Array(MBOASMS_MAX_RECIPIENTS + 1).fill('+237655001001'), message: 'hello' }),
    ).rejects.toThrow(/at most 100 recipients/)
    expect(fetchImpl.calls).toHaveLength(0)
  })

  it('accepts a 202 PENDING as queued rather than failed', async () => {
    const fetchImpl = fakeFetch([{ status: 202, body: { requestId: 'req-2', status: 'PENDING', success: true } }])

    await expect(client(fetchImpl).send({ phoneNumbers: ['+237655001001'], message: 'hello' })).resolves.toEqual({
      requestId: 'req-2',
    })
  })

  // Production showed only "no recipient was queued": the reason the provider gave was dropped.
  it('carries the provider reason of a FAILED send, without the number or the message', async () => {
    const fetchImpl = fakeFetch([
      {
        status: 200,
        body: {
          requestId: 'req-9',
          status: 'FAILED',
          success: false,
          failedCount: 1,
          remainingCredit: 0,
          results: [{ phoneNumber: '+237655001001', status: 'FAILED', errorMessage: 'Insufficient credit' }],
        },
      },
    ])

    const err = (await client(fetchImpl)
      .send({ phoneNumbers: ['+237655001001'], message: 'code 123456' })
      .catch((e: unknown) => e)) as MessagingError

    expect(err.message).toContain('Insufficient credit')
    expect(err.message).toContain('remainingCredit=0')
    expect(err.message).toContain('req-9')
    expect(err.message).not.toContain('655001001')
    expect(err.message).not.toContain('123456')
  })

  it('carries the error code of a rejected send', async () => {
    const fetchImpl = fakeFetch([
      { status: 400, body: { success: false, message: 'Invalid request', error: { code: 'INVALID_PHONE_NUMBER', details: 'One or more phone numbers are invalid' } } },
    ])

    const err = (await client(fetchImpl)
      .send({ phoneNumbers: ['+237655001001'], message: 'hello' })
      .catch((e: unknown) => e)) as MessagingError

    expect(err.providerCode).toBe('INVALID_PHONE_NUMBER')
    expect(err.message).toContain('One or more phone numbers are invalid')
  })

  it('masks a number a provider text happens to quote', () => {
    expect(mboaSmsFailureReason({ errorMessage: 'Number 237655001001 is blacklisted' })).toBe('Number <digits> is blacklisted')
  })

  it('treats a FAILED status on a 2xx as an error', async () => {
    const fetchImpl = fakeFetch([{ status: 200, body: { requestId: 'req-3', status: 'FAILED', success: false, failedCount: 1 } }])

    const err = await client(fetchImpl)
      .send({ phoneNumbers: ['+237655001001'], message: 'hello' })
      .catch((e: unknown) => e)

    expect(err).toBeInstanceOf(MessagingError)
    expect((err as MessagingError).channel).toBe('sms')
  })

  // 402 is an empty account and 409 a replayed key with different content. Neither is cured by a
  // retry, and both need a human, so they must not be reported as transient.
  it.each([
    [429, true],
    [503, true],
    [401, false],
    [402, false],
    [409, false],
  ])('maps HTTP %i to fallbackEligible=%s', async (status, fallbackEligible) => {
    const fetchImpl = fakeFetch([{ status, body: {} }])

    const err = await client(fetchImpl)
      .send({ phoneNumbers: ['+237655001001'], message: 'hello' })
      .catch((e: unknown) => e as MessagingError)

    expect((err as MessagingError).fallbackEligible).toBe(fallbackEligible)
  })

  it('refuses to construct without an API key', () => {
    expect(() => new MboaSmsClient({ apiKey: '' })).toThrow(/API key/)
  })
})
