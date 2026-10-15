import { randomInt } from 'node:crypto'
import type { Locale } from './providers/types.js'

export function generateOtpCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0')
}

export interface OtpSendRequest {
  phoneE164: string
  code: string
  locale: Locale
  /**
   * The notification's logical key (spec §15), e.g. `phone_otp:<verification id>`. Providers
   * suffix it with their own channel before handing it to the upstream API, so a WhatsApp attempt
   * and its SMS fallback never collide on the same idempotency key.
   */
  idempotencyKey: string
}

export interface OtpSendResult {
  /** The channel the code actually left on, so the caller can record it (`phone_verification_codes.channel`). */
  channel: 'whatsapp' | 'sms'
}

// spec §6.3.1 / §15: WhatsApp first, SMS fallback on delivery failure. Implementations live in
// lib/providers/ — Zindua for WhatsApp, MboaSMS for the fallback — and are wired in server.ts.
export interface OtpProvider {
  sendCode(request: OtpSendRequest): Promise<OtpSendResult>
}

// Dev-only stand-in: logs the code server-side instead of delivering it. Never used when
// env.isProduction is true — server.ts refuses to start without a real provider then.
export class ConsoleOtpProvider implements OtpProvider {
  async sendCode(request: OtpSendRequest): Promise<OtpSendResult> {
    console.log(`[dev otp] would send ${request.code} to ${request.phoneE164} via WhatsApp/SMS`)
    return { channel: 'whatsapp' }
  }
}
