import { buildApp } from '../../src/app.js'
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

export function buildTestApp() {
  const otpProvider = new RecordingOtpProvider()
  const app = buildApp({ db: testDb(), otpProvider })
  return { app, otpProvider }
}

// light-my-request's inject() exposes parsed Set-Cookie values via response.cookies, but only
// the ones set by *that* response — chaining a login flow across several requests means pulling
// the session cookie out of one response and replaying it as the next request's Cookie header.
export function sessionCookieHeader(response: { cookies: { name: string; value: string }[] }): string {
  const cookie = response.cookies.find((c) => c.name === 'klnda_session')
  if (!cookie) throw new Error('Response did not set the session cookie')
  return `klnda_session=${cookie.value}`
}
