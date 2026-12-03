import { describe, expect, it } from 'vitest'
import { MessagingError, type FetchLike } from '../../../src/lib/providers/types.js'
import { toTemplateSlug, ZinduaClient } from '../../../src/lib/providers/zindua.js'
import { fakeFetch } from './fakeFetch.js'

function client(fetchImpl: FetchLike, timeoutMs = 10_000) {
  return new ZinduaClient({ apiKey: 'znd_test_key', baseUrl: 'https://zindua.test', fetchImpl, timeoutMs })
}

describe('ZinduaClient', () => {
  it('posts a WhatsApp send with the bearer key, template slug and language', async () => {
    const fetchImpl = fakeFetch([{ status: 202, body: { success: true, status: 'queued', logId: 'log-1' } }])

    const result = await client(fetchImpl).send({
      to: '+237655001001',
      channel: 'whatsapp',
      template: 'phone-otp',
      locale: 'fr',
      variables: { code: '123456' },
    })

    expect(result.logId).toBe('log-1')
    expect(fetchImpl.calls).toHaveLength(1)
    const call = fetchImpl.calls[0]!
    expect(call.url).toBe('https://zindua.test/api/v1/send')
    expect(call.method).toBe('POST')
    expect(call.headers.Authorization).toBe('Bearer znd_test_key')
    expect(call.body).toEqual({
      to: '+237655001001',
      channel: 'whatsapp',
      template: 'phone-otp',
      lang: 'fr',
      variables: { appName: 'klnda', code: '123456' },
    })
  })

  // Zindua's template editor offers appName as a built-in token and its stock models use it, so
  // a template can reference it without the server knowing. Supplying it centrally means a
  // subject line like "Réinitialiser votre mot de passe {{appName}}" renders instead of leaving
  // a blank.
  it('supplies the brand as appName on every send', async () => {
    const fetchImpl = fakeFetch([{ status: 202, body: { success: true } }])

    await client(fetchImpl).send({ to: '+237655001001', channel: 'whatsapp', template: 'otp-verification', locale: 'fr' })

    expect(fetchImpl.calls[0]!.body).toMatchObject({ variables: { appName: 'klnda' } })
  })

  it('lets a caller override appName', async () => {
    const fetchImpl = fakeFetch([{ status: 202, body: { success: true } }])

    await client(fetchImpl).send({
      to: '+237655001001',
      channel: 'whatsapp',
      template: 'otp-verification',
      locale: 'fr',
      variables: { appName: 'autre' },
    })

    expect(fetchImpl.calls[0]!.body).toMatchObject({ variables: { appName: 'autre' } })
  })

  it('drops replyTo on the WhatsApp channel and keeps it on e-mail', async () => {
    const fetchImpl = fakeFetch([
      { status: 202, body: { success: true } },
      { status: 202, body: { success: true } },
    ])
    const zindua = client(fetchImpl)

    await zindua.send({ to: '+237655001001', channel: 'whatsapp', template: 't', locale: 'fr', replyTo: 'a@b.cm' })
    await zindua.send({ to: 'user@example.cm', channel: 'email', template: 't', locale: 'en', replyTo: 'a@b.cm' })

    expect(fetchImpl.calls[0]!.body).not.toHaveProperty('replyTo')
    expect(fetchImpl.calls[1]!.body).toHaveProperty('replyTo', 'a@b.cm')
  })

  // The whole point of the fallbackEligible flag: 422 "WhatsApp not connected", 429, 403 and 402
  // (no credit left) are the other channel's cue, while a bad key or an unknown slug is our bug to fix (spec §15).
  it.each([
    [402, true],
    [403, true],
    [422, true],
    [429, true],
    [500, true],
    [400, false],
    [401, false],
    [404, false],
  ])('maps HTTP %i to fallbackEligible=%s', async (status, fallbackEligible) => {
    const fetchImpl = fakeFetch([{ status, body: { error: 'nope' } }])

    const err = await client(fetchImpl)
      .send({ to: '+237655001001', channel: 'whatsapp', template: 'phone-otp', locale: 'fr' })
      .catch((e: unknown) => e)

    expect(err).toBeInstanceOf(MessagingError)
    expect((err as MessagingError).status).toBe(status)
    expect((err as MessagingError).fallbackEligible).toBe(fallbackEligible)
  })

  it('reads retryAfterSec off a 429 so a caller can respect the provider rate limit', async () => {
    const fetchImpl = fakeFetch([{ status: 429, body: { retryAfterSec: 42 } }])

    const err = await client(fetchImpl)
      .send({ to: '+237655001001', channel: 'whatsapp', template: 'phone-otp', locale: 'fr' })
      .catch((e: unknown) => e as MessagingError)

    expect((err as MessagingError).retryAfterSeconds).toBe(42)
  })

  it('treats a 2xx carrying success:false as a failure rather than a success', async () => {
    const fetchImpl = fakeFetch([{ status: 202, body: { success: false, status: 'failed' } }])

    const err = await client(fetchImpl)
      .send({ to: '+237655001001', channel: 'whatsapp', template: 'phone-otp', locale: 'fr' })
      .catch((e: unknown) => e)

    expect(err).toBeInstanceOf(MessagingError)
    expect((err as MessagingError).fallbackEligible).toBe(true)
  })

  describe('provider error codes', () => {
    // All four shapes below were observed against the live API, not read from the docs. Zindua
    // answers with { code, error, hint }, not the { error: { code } } shape klnda's own API uses.
    it('carries the provider code on the error', async () => {
      const fetchImpl = fakeFetch([
        { status: 404, body: { code: 'TEMPLATE_NOT_FOUND', error: 'Template "otp" was not found in project "klnda".' } },
      ])

      const err = await client(fetchImpl)
        .send({ to: '+237655001001', channel: 'whatsapp', template: 'otp', locale: 'fr' })
        .catch((e: unknown) => e as MessagingError)

      expect((err as MessagingError).providerCode).toBe('TEMPLATE_NOT_FOUND')
      expect((err as MessagingError).message).toContain('TEMPLATE_NOT_FOUND')
    })

    // A known-permanent code beats the status. Without this, a provider that one day returned a
    // 503 for a missing template would turn a misconfiguration into an endless retry.
    it.each(['TEMPLATE_NOT_FOUND', 'INVALID_PHONE', 'EMAIL_SERVICE_NOT_CONFIGURED'])(
      'never falls back on %s, even behind a 5xx',
      async (code) => {
        const fetchImpl = fakeFetch([{ status: 503, body: { code } }])

        const err = await client(fetchImpl)
          .send({ to: '+237655001001', channel: 'whatsapp', template: 'phone-otp', locale: 'fr' })
          .catch((e: unknown) => e as MessagingError)

        expect((err as MessagingError).fallbackEligible).toBe(false)
      },
    )

    // The reason the channel has to be part of the decision: EMAIL_SERVICE_NOT_CONFIGURED comes
    // back as a 422, the same status that on WhatsApp legitimately means "fall back to SMS".
    // There is no second e-mail transport, so retrying would hammer a provider that cannot
    // deliver until a human connects one.
    it.each([403, 422, 429, 500])('never falls back on the email channel, including HTTP %i', async (status) => {
      const fetchImpl = fakeFetch([{ status, body: {} }])

      const err = await client(fetchImpl)
        .send({ to: 'user@example.cm', channel: 'email', template: 'password-reset', locale: 'fr' })
        .catch((e: unknown) => e as MessagingError)

      expect((err as MessagingError).fallbackEligible).toBe(false)
    })

    it('still falls back on the same statuses for whatsapp', async () => {
      const fetchImpl = fakeFetch([{ status: 422, body: { code: 'WHATSAPP_NOT_CONNECTED' } }])

      const err = await client(fetchImpl)
        .send({ to: '+237655001001', channel: 'whatsapp', template: 'phone-otp', locale: 'fr' })
        .catch((e: unknown) => e as MessagingError)

      expect((err as MessagingError).fallbackEligible).toBe(true)
      expect((err as MessagingError).providerCode).toBe('WHATSAPP_NOT_CONNECTED')
    })
  })

  it('accepts a 2xx whose body is not JSON', async () => {
    const fetchImpl = fakeFetch([{ status: 202, rawBody: 'accepted' }])

    await expect(
      client(fetchImpl).send({ to: 'user@example.cm', channel: 'email', template: 'password-reset', locale: 'fr' }),
    ).resolves.toEqual({ logId: undefined })
  })

  it('turns a transport error into a fallback-eligible MessagingError', async () => {
    const fetchImpl = fakeFetch([new Error('ECONNRESET')])

    const err = await client(fetchImpl)
      .send({ to: '+237655001001', channel: 'whatsapp', template: 'phone-otp', locale: 'fr' })
      .catch((e: unknown) => e)

    expect(err).toBeInstanceOf(MessagingError)
    expect((err as MessagingError).fallbackEligible).toBe(true)
  })

  it('aborts and reports a timeout when the provider never answers', async () => {
    // Never resolves on its own: only the client's own AbortController can end this call.
    const hang: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')))
      })

    const err = await client(hang, 10)
      .send({ to: '+237655001001', channel: 'whatsapp', template: 'phone-otp', locale: 'fr' })
      .catch((e: unknown) => e)

    expect(err).toBeInstanceOf(MessagingError)
    expect((err as MessagingError).fallbackEligible).toBe(true)
    expect((err as MessagingError).message).toContain('timed out')
  })

  it('refuses to construct without an API key', () => {
    expect(() => new ZinduaClient({ apiKey: '' })).toThrow(/API key/)
  })
})

describe('toTemplateSlug', () => {
  // §15's keys use underscores; Zindua's dashboard stores template names with hyphens — typing
  // `appt_requested_client` into its reference field saves `appt-requested-client`. Without the
  // translation every notification would answer TEMPLATE_NOT_FOUND with the key correct on our
  // side and the template present on theirs.
  it('turns a §15 template key into the dashboard slug', () => {
    expect(toTemplateSlug('appt_requested_client')).toBe('appt-requested-client')
    expect(toTemplateSlug('sub_past_due_reminder')).toBe('sub-past-due-reminder')
  })

  // The two templates configured by environment variable are already hyphenated, so they have to
  // pass through untouched.
  it('leaves an already-hyphenated slug alone', () => {
    expect(toTemplateSlug('otp-verification')).toBe('otp-verification')
    expect(toTemplateSlug('password-reset')).toBe('password-reset')
  })

  it('is applied to what the client actually sends', async () => {
    const fetchImpl = fakeFetch([{ status: 202, body: { success: true, status: 'queued', logId: 'log-1' } }])

    await client(fetchImpl).send({
      to: '+237655001001',
      channel: 'whatsapp',
      template: 'appt_confirmed_client',
      locale: 'fr',
      variables: {},
    })

    expect((fetchImpl.calls[0]!.body as { template: string }).template).toBe('appt-confirmed-client')
  })
})
