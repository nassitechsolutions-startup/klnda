import { describe, expect, it } from 'vitest'
import { ZinduaClient } from '../../../src/lib/providers/zindua.js'
import { ZinduaEmailProvider } from '../../../src/lib/providers/zinduaEmail.js'
import { fakeFetch } from './fakeFetch.js'

function build(fetchImpl: ReturnType<typeof fakeFetch>) {
  return new ZinduaEmailProvider({
    zindua: new ZinduaClient({ apiKey: 'znd_test', baseUrl: 'https://zindua.test', fetchImpl }),
    passwordResetTemplate: 'password-reset',
  })
}

describe('ZinduaEmailProvider', () => {
  it('sends the reset link as a template variable on the e-mail channel', async () => {
    const fetchImpl = fakeFetch([{ status: 202, body: { success: true, logId: 'log-1' } }])

    await build(fetchImpl).sendPasswordResetEmail({
      to: 'user@example.cm',
      resetUrl: 'https://klnda.cm/mot-de-passe-oublie?token=abc',
      locale: 'fr',
      ttlMinutes: 30,
    })

    expect(fetchImpl.calls[0]!.body).toEqual({
      to: 'user@example.cm',
      channel: 'email',
      template: 'password-reset',
      lang: 'fr',
      variables: { appName: 'klnda', resetUrl: 'https://klnda.cm/mot-de-passe-oublie?token=abc', ttlMinutes: '30' },
    })
  })

  it('passes the recipient locale through so the template picks its language version', async () => {
    const fetchImpl = fakeFetch([{ status: 202, body: { success: true } }])

    await build(fetchImpl).sendPasswordResetEmail({
      to: 'user@example.cm',
      resetUrl: 'https://klnda.cm/x',
      locale: 'en',
      ttlMinutes: 30,
    })

    expect(fetchImpl.calls[0]!.body).toMatchObject({ lang: 'en' })
  })

  // A failed reset e-mail must not be swallowed: the route's anti-enumeration response is
  // identical either way, so a silent failure would lock a user out with no trace at all.
  it('propagates a provider failure to the caller', async () => {
    const fetchImpl = fakeFetch([{ status: 500, body: {} }])

    await expect(
      build(fetchImpl).sendPasswordResetEmail({
        to: 'user@example.cm',
        resetUrl: 'https://klnda.cm/x',
        locale: 'fr',
        ttlMinutes: 30,
      }),
    ).rejects.toThrow(/Zindua/)
  })
})
