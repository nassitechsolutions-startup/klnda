import { describe, expect, it } from 'vitest'
import { parseSmsEnabled } from '../../src/lib/messagingDelivery.js'
import { NOTIFICATION_MATRIX } from '../../src/lib/notifications/matrix.js'
import { WhatsAppOnlyOtpProvider } from '../../src/lib/providers/otpRouting.js'
import { MessagingError } from '../../src/lib/providers/types.js'
import { ZinduaClient } from '../../src/lib/providers/zindua.js'

describe('SMS_ENABLED', () => {
  it('is on unless set to false, and refuses anything else', () => {
    expect(parseSmsEnabled(undefined)).toBe(true)
    expect(parseSmsEnabled('true')).toBe(true)
    expect(parseSmsEnabled('false')).toBe(false)
    expect(() => parseSmsEnabled('no')).toThrow(/SMS_ENABLED/)
  })
})

// Decision of 2026-12-04: no SMS as a channel of its own. Business news goes WhatsApp + e-mail.
describe('the notification matrix without SMS', () => {
  it('sends nothing on SMS as a first channel', () => {
    for (const [key, route] of Object.entries(NOTIFICATION_MATRIX)) {
      expect(route.channels, key).not.toContain('sms')
    }
  })

  it.each(['appt_requested_business', 'appt_cancelled_business', 'appt_reschedule_requested', 'sub_trial_ending', 'sub_payment_failed', 'sub_past_due_reminder', 'sub_access_cut'] as const)(
    'tells the business by WhatsApp and e-mail: %s',
    (key) => {
      expect(NOTIFICATION_MATRIX[key].channels).toEqual(['whatsapp', 'email'])
    },
  )
})

describe('WhatsAppOnlyOtpProvider', () => {
  const request = { phoneE164: '+237655001001', code: '123456', locale: 'fr' as const, idempotencyKey: 'phone_otp:v1' }

  function provider(status: number) {
    const fetchImpl = async () => new Response(JSON.stringify(status < 300 ? { success: true } : { code: 'X' }), { status })
    const zindua = new ZinduaClient({ apiKey: 'zk', baseUrl: 'https://zindua.test', fetchImpl })
    return new WhatsAppOnlyOtpProvider({ zindua, whatsappTemplate: 'otp-verification', ttlMinutes: 10 })
  }

  it('sends the code on WhatsApp', async () => {
    await expect(provider(200).sendCode(request)).resolves.toEqual({ channel: 'whatsapp' })
  })

  // No fallback to try: even an error a fallback would normally follow is passed on, never swallowed.
  it('passes the failure on instead of falling back', async () => {
    await expect(provider(402).sendCode(request)).rejects.toBeInstanceOf(MessagingError)
  })
})
