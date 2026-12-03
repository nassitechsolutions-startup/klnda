import { describe, expect, it, vi } from 'vitest'
import { MboaSmsClient } from '../../../src/lib/providers/mboaSms.js'
import { otpSmsBody, SmsOnlyOtpProvider, WhatsAppFirstOtpProvider } from '../../../src/lib/providers/otpRouting.js'
import { MessagingError } from '../../../src/lib/providers/types.js'
import { ZinduaClient } from '../../../src/lib/providers/zindua.js'
import { fakeFetch, type FakeResponse } from './fakeFetch.js'

const ACCEPTED: FakeResponse = { status: 202, body: { success: true } }
const SMS_ACCEPTED: FakeResponse = { status: 200, body: { requestId: 'req-1', status: 'ACCEPTED', success: true } }

function build(whatsapp: (FakeResponse | Error)[], sms: (FakeResponse | Error)[]) {
  const whatsappFetch = fakeFetch(whatsapp)
  const smsFetch = fakeFetch(sms)
  const provider = new WhatsAppFirstOtpProvider({
    zindua: new ZinduaClient({ apiKey: 'znd_test', baseUrl: 'https://zindua.test', fetchImpl: whatsappFetch }),
    sms: new MboaSmsClient({ apiKey: 'mboa_test', baseUrl: 'https://mboa.test', fetchImpl: smsFetch }),
    whatsappTemplate: 'phone-otp',
    ttlMinutes: 10,
  })
  return { provider, whatsappFetch, smsFetch }
}

const REQUEST = { phoneE164: '+237655001001', code: '123456', locale: 'fr' as const, idempotencyKey: 'phone_otp:v1' }

describe('WhatsAppFirstOtpProvider', () => {
  it('sends on WhatsApp and does not touch SMS when WhatsApp succeeds', async () => {
    const { provider, whatsappFetch, smsFetch } = build([ACCEPTED], [])

    await expect(provider.sendCode(REQUEST)).resolves.toEqual({ channel: 'whatsapp' })
    expect(whatsappFetch.calls).toHaveLength(1)
    expect(whatsappFetch.calls[0]!.body).toMatchObject({
      channel: 'whatsapp',
      template: 'phone-otp',
      lang: 'fr',
      variables: { code: '123456', ttlMinutes: '10' },
    })
    expect(smsFetch.calls).toHaveLength(0)
  })

  // spec §15 point 3: the client receives one message in the normal case and never zero in the
  // degraded one. 422 is Zindua's "WhatsApp not connected", the exact state of a fresh account.
  it.each([403, 422, 429, 500])('falls back to SMS when WhatsApp answers %i', async (status) => {
    const { provider, smsFetch } = build([{ status, body: {} }], [SMS_ACCEPTED])

    await expect(provider.sendCode(REQUEST)).resolves.toEqual({ channel: 'sms' })
    expect(smsFetch.calls).toHaveLength(1)
    expect(smsFetch.calls[0]!.body).toMatchObject({ phoneNumbers: ['+237655001001'] })
  })

  it('suffixes the idempotency key per channel on the fallback', async () => {
    const { provider, smsFetch } = build([{ status: 422, body: {} }], [SMS_ACCEPTED])

    await provider.sendCode(REQUEST)

    expect(smsFetch.calls[0]!.headers['Idempotency-Key']).toBe('phone_otp:v1:sms')
  })

  it('carries the code into the SMS body in the user locale', async () => {
    const { provider, smsFetch } = build([{ status: 422, body: {} }], [SMS_ACCEPTED])

    await provider.sendCode({ ...REQUEST, locale: 'en' })

    expect(smsFetch.calls[0]!.body).toMatchObject({ message: otpSmsBody('en', '123456', 10) })
  })

  // Found in production: an empty Zindua account answered 402 and the sign-up stopped at the phone
  // step with a generic error, although MboaSMS could have delivered the code.
  it('falls back to SMS when the WhatsApp account is out of credit (HTTP 402)', async () => {
    const { provider, smsFetch } = build([{ status: 402, body: { code: 'PAYMENT_REQUIRED' } }], [SMS_ACCEPTED])

    await expect(provider.sendCode(REQUEST)).resolves.toEqual({ channel: 'sms' })
    expect(smsFetch.calls).toHaveLength(1)
  })

  it('falls back when the WhatsApp request fails at the transport level', async () => {
    const { provider, smsFetch } = build([new Error('ECONNRESET')], [SMS_ACCEPTED])

    await expect(provider.sendCode(REQUEST)).resolves.toEqual({ channel: 'sms' })
    expect(smsFetch.calls).toHaveLength(1)
  })

  // A bad key or an unknown template slug is a misconfiguration. Silently routing around it would
  // leave WhatsApp permanently dead while everything looked healthy.
  it.each([400, 401, 404])('does not fall back on HTTP %i and surfaces the error', async (status) => {
    const { provider, smsFetch } = build([{ status, body: {} }], [])

    const err = await provider.sendCode(REQUEST).catch((e: unknown) => e)

    expect(err).toBeInstanceOf(MessagingError)
    expect(smsFetch.calls).toHaveLength(0)
  })

  it('logs the fallback without ever writing the code to the log stream', async () => {
    const { provider, whatsappFetch } = build([{ status: 422, body: {} }], [SMS_ACCEPTED])
    const warn = vi.fn()
    provider.useLogger({ warn })

    await provider.sendCode(REQUEST)

    expect(warn).toHaveBeenCalledTimes(1)
    const logged = JSON.stringify(warn.mock.calls[0])
    expect(logged).toContain('phone_otp:v1')
    expect(logged).not.toContain('123456')
    expect(whatsappFetch.calls).toHaveLength(1)
  })

  it('propagates an SMS failure when both channels are down', async () => {
    const { provider } = build([{ status: 422, body: {} }], [{ status: 402, body: {} }])

    await expect(provider.sendCode(REQUEST)).rejects.toBeInstanceOf(MessagingError)
  })
})

describe('SmsOnlyOtpProvider', () => {
  it('sends straight to SMS and reports the channel', async () => {
    const smsFetch = fakeFetch([SMS_ACCEPTED])
    const provider = new SmsOnlyOtpProvider({
      sms: new MboaSmsClient({ apiKey: 'mboa_test', baseUrl: 'https://mboa.test', fetchImpl: smsFetch }),
      ttlMinutes: 10,
    })

    await expect(provider.sendCode(REQUEST)).resolves.toEqual({ channel: 'sms' })
    expect(smsFetch.calls[0]!.headers['Idempotency-Key']).toBe('phone_otp:v1:sms')
  })
})

describe('otpSmsBody', () => {
  // MboaSMS normalises to the GSM 7-bit alphabet and strips emoji and the euro sign, so the copy
  // has to survive that pass unchanged rather than silently losing characters.
  it('stays within the GSM 7-bit alphabet and one SMS segment', () => {
    for (const locale of ['fr', 'en'] as const) {
      const body = otpSmsBody(locale, '123456', 10)
      expect(body).toContain('123456')
      expect(body.length).toBeLessThanOrEqual(160)
      expect(body).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{20AC}]/u)
    }
  })
})
