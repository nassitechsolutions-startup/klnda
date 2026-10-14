import { buildApp } from '../../src/app.js'
import type { EmailProvider, PasswordResetEmail } from '../../src/lib/email.js'
import type { OtpProvider, OtpSendRequest, OtpSendResult } from '../../src/lib/otp.js'
import { testDb } from './testDb.js'

export class RecordingOtpProvider implements OtpProvider {
  sent: OtpSendRequest[] = []
  /** Channel the fake reports back, so a test can exercise the SMS-fallback bookkeeping. */
  channel: OtpSendResult['channel'] = 'whatsapp'

  async sendCode(request: OtpSendRequest): Promise<OtpSendResult> {
    this.sent.push(request)
    return { channel: this.channel }
  }

  lastCode(): string {
    const last = this.sent.at(-1)
    if (!last) throw new Error('No code was sent')
    return last.code
  }
}

export class RecordingEmailProvider implements EmailProvider {
  sent: PasswordResetEmail[] = []

  async sendPasswordResetEmail(message: PasswordResetEmail): Promise<void> {
    this.sent.push(message)
  }

  lastResetToken(): string {
    const last = this.sent.at(-1)
    if (!last) throw new Error('No reset email was sent')
    const token = new URL(last.resetUrl).searchParams.get('token')
    if (!token) throw new Error('Reset URL had no token: ' + last.resetUrl)
    return token
  }
}

/** Known secrets so a test can produce a genuinely valid webhook signature. */
export const TEST_KPAY_WEBHOOK_SECRET = 'test-kpay-webhook-secret'
export const TEST_ZINDUA_WEBHOOK_SECRET = 'test-zindua-webhook-secret'

export function buildTestApp() {
  const otpProvider = new RecordingOtpProvider()
  const emailProvider = new RecordingEmailProvider()
  const app = buildApp({
    db: testDb(),
    otpProvider,
    emailProvider,
    webhookSecrets: { kpay: TEST_KPAY_WEBHOOK_SECRET, zindua: TEST_ZINDUA_WEBHOOK_SECRET },
  })
  return { app, otpProvider, emailProvider }
}

// light-my-request's inject() exposes parsed Set-Cookie values via response.cookies, but only
// the ones set by *that* response — chaining a login flow across several requests means pulling
// the session cookie out of one response and replaying it as the next request's Cookie header.
export function sessionCookieHeader(response: { cookies: { name: string; value: string }[] }): string {
  const cookie = response.cookies.find((c) => c.name === 'klnda_session')
  if (!cookie) throw new Error('Response did not set the session cookie')
  return `klnda_session=${cookie.value}`
}
