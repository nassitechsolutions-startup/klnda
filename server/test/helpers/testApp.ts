import { buildApp } from '../../src/app.js'
import type { EmailProvider } from '../../src/lib/email.js'
import type { OtpProvider } from '../../src/lib/otp.js'
import { testDb } from './testDb.js'

export class RecordingOtpProvider implements OtpProvider {
  sent: { phoneE164: string; code: string }[] = []

  async sendCode(phoneE164: string, code: string): Promise<void> {
    this.sent.push({ phoneE164, code })
  }

  lastCode(): string {
    const last = this.sent.at(-1)
    if (!last) throw new Error('No code was sent')
    return last.code
  }
}

export class RecordingEmailProvider implements EmailProvider {
  sent: { to: string; resetUrl: string }[] = []

  async sendPasswordResetEmail(to: string, resetUrl: string): Promise<void> {
    this.sent.push({ to, resetUrl })
  }

  lastResetToken(): string {
    const last = this.sent.at(-1)
    if (!last) throw new Error('No reset email was sent')
    const token = new URL(last.resetUrl).searchParams.get('token')
    if (!token) throw new Error('Reset URL had no token: ' + last.resetUrl)
    return token
  }
}

export function buildTestApp() {
  const otpProvider = new RecordingOtpProvider()
  const emailProvider = new RecordingEmailProvider()
  const app = buildApp({ db: testDb(), otpProvider, emailProvider })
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
