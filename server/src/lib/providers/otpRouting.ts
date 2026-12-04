// OTP delivery policy: WhatsApp first, automatic SMS fallback (spec §6.3.1, §15 routing rule).
//
// Two deliberate departures from the letter of §15, both forced by what the providers expose and
// both documented in providers/README.md:
//
//  1. §15 arms the SMS fallback on a WhatsApp delivery receipt that never arrives within 120
//     seconds. Zindua's webhook emits `email.delivered` / `email.failed` only — there is no
//     WhatsApp delivery event to wait for. The fallback therefore triggers on an API error, a
//     plan or rate limit, a 422 "WhatsApp not connected", or a request timeout. The guarantee
//     §15 point 3 actually cares about still holds: the client gets one message, never zero.
//  2. Zindua takes no idempotency header, so the per-channel idempotency key is only enforced
//     end-to-end on the SMS side. On the WhatsApp side the OTP resend lock in the database is
//     what prevents a duplicate send.

import type { OtpProvider, OtpSendRequest, OtpSendResult } from '../otp.js'
import type { MboaSmsClient } from './mboaSms.js'
import { MessagingError, type Locale } from './types.js'
import type { ZinduaClient } from './zindua.js'

export interface OtpLogger {
  warn(details: Record<string, unknown>, message: string): void
}

/**
 * SMS copy for the fallback. Kept here rather than in a provider template because MboaSMS has no
 * template concept: the body is sent inline. Plain ASCII-with-accents only — MboaSMS normalises
 * to the GSM 7-bit alphabet and strips emoji and the euro sign.
 */
export function otpSmsBody(locale: Locale, code: string, ttlMinutes: number): string {
  return locale === 'en'
    ? `klnda: your verification code is ${code}. It expires in ${ttlMinutes} minutes.`
    : `klnda : votre code de verification est ${code}. Il expire dans ${ttlMinutes} minutes.`
}

export interface WhatsAppFirstOtpProviderOptions {
  zindua: ZinduaClient
  sms: MboaSmsClient
  /** Zindua template slug carrying the 6-digit code — the spec's `phone_otp` template_key. */
  whatsappTemplate: string
  ttlMinutes: number
  logger?: OtpLogger
}

export class WhatsAppFirstOtpProvider implements OtpProvider {
  private readonly options: WhatsAppFirstOtpProviderOptions
  private logger?: OtpLogger

  constructor(options: WhatsAppFirstOtpProviderOptions) {
    this.options = options
    this.logger = options.logger
  }

  /**
   * Lets the caller attach Fastify's logger after the app has been built, so fallback warnings
   * join the server's own event stream instead of going to a second sink.
   */
  useLogger(logger: OtpLogger): void {
    this.logger = logger
  }

  async sendCode(request: OtpSendRequest): Promise<OtpSendResult> {
    const { zindua, sms, whatsappTemplate, ttlMinutes } = this.options
    const logger = this.logger

    try {
      await zindua.send({
        to: request.phoneE164,
        channel: 'whatsapp',
        template: whatsappTemplate,
        locale: request.locale,
        variables: { code: request.code, ttlMinutes: String(ttlMinutes) },
      })
      return { channel: 'whatsapp' }
    } catch (err) {
      const fallbackEligible = err instanceof MessagingError && err.fallbackEligible
      if (!fallbackEligible) throw err

      // Never surfaced to the user: §15 point 3 requires a WhatsApp failure to produce no
      // visible error. It is logged without the code, which must not reach the log stream.
      logger?.warn(
        { channel: 'whatsapp', status: err instanceof MessagingError ? err.status : undefined, idempotencyKey: request.idempotencyKey },
        'WhatsApp OTP delivery failed, falling back to SMS',
      )

      await sms.send({
        phoneNumbers: [request.phoneE164],
        message: otpSmsBody(request.locale, request.code, ttlMinutes),
        idempotencyKey: `${request.idempotencyKey}:sms`,
      })
      return { channel: 'sms' }
    }
  }
}

export interface WhatsAppOnlyOtpProviderOptions {
  zindua: ZinduaClient
  whatsappTemplate: string
  ttlMinutes: number
}

/**
 * WhatsApp with no fallback, for SMS_ENABLED=false (lib/notifications/matrix.ts): a number without
 * WhatsApp cannot receive the code, and the caller is told so rather than offered a weaker check.
 * The provider's error propagates; routes/auth.ts turns it into OTP_DELIVERY_FAILED.
 */
export class WhatsAppOnlyOtpProvider implements OtpProvider {
  private readonly options: WhatsAppOnlyOtpProviderOptions

  constructor(options: WhatsAppOnlyOtpProviderOptions) {
    this.options = options
  }

  async sendCode(request: OtpSendRequest): Promise<OtpSendResult> {
    const { zindua, whatsappTemplate, ttlMinutes } = this.options
    await zindua.send({
      to: request.phoneE164,
      channel: 'whatsapp',
      template: whatsappTemplate,
      locale: request.locale,
      variables: { code: request.code, ttlMinutes: String(ttlMinutes) },
    })
    return { channel: 'whatsapp' }
  }
}

export interface SmsOnlyOtpProviderOptions {
  sms: MboaSmsClient
  ttlMinutes: number
}

/**
 * Escape hatch for an environment where the WhatsApp channel is not connected yet. Selected by
 * `OTP_PRIMARY_CHANNEL=sms`, so switching back to the spec's WhatsApp-first routing is a config
 * change rather than a deploy of different code (Twelve-Factor, factor 3).
 */
export class SmsOnlyOtpProvider implements OtpProvider {
  private readonly options: SmsOnlyOtpProviderOptions

  constructor(options: SmsOnlyOtpProviderOptions) {
    this.options = options
  }

  async sendCode(request: OtpSendRequest): Promise<OtpSendResult> {
    await this.options.sms.send({
      phoneNumbers: [request.phoneE164],
      message: otpSmsBody(request.locale, request.code, this.options.ttlMinutes),
      idempotencyKey: `${request.idempotencyKey}:sms`,
    })
    return { channel: 'sms' }
  }
}
