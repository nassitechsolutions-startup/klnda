import { describe, expect, it } from 'vitest'
import {
  allowedChannels,
  DEFAULT_PREFERENCES,
  fallbackAllowed,
  idempotencyKey,
  isTemplateKey,
  hasSensitivePayload,
  SENSITIVE_PAYLOAD_TEMPLATES,
  NOTIFICATION_MATRIX,
  routeFor,
  type TemplateKey,
} from '../../../src/lib/notifications/matrix.js'

/** Every template_key the §15 table names. Transcribed from the spec, not from the matrix. */
const SPEC_TEMPLATE_KEYS = [
  'appt_requested_business',
  'appt_requested_client',
  'appt_confirmed_client',
  'appt_proposed_client',
  'appt_declined_client',
  'appt_cancelled_business',
  'appt_cancelled_client',
  'appt_reschedule_requested',
  'appt_reminder_24h',
  'appt_reminder_h2',
  'phone_otp',
  'gcal_sync_error',
  'kyc_submitted',
  'kyc_approved',
  'kyc_rejected',
  'biz_suspended',
  'biz_banned',
  'sub_trial_ending',
  'sub_payment_failed',
  'sub_past_due_reminder',
  'sub_access_cut',
  'sub_receipt',
  'admin_invite',
  'password_reset',
]

describe('NOTIFICATION_MATRIX', () => {
  // The whole point of holding the matrix as data: the spec's table and the code can be compared
  // mechanically rather than by eye.
  it('covers every template_key of §15 and adds none', () => {
    expect(Object.keys(NOTIFICATION_MATRIX).sort()).toEqual([...SPEC_TEMPLATE_KEYS].sort())
  })

  it('gives every template at least one channel', () => {
    for (const key of Object.keys(NOTIFICATION_MATRIX) as TemplateKey[]) {
      expect(routeFor(key).channels.length).toBeGreaterThan(0)
    }
  })

  // §15's routing rule, and the reason a client never gets the same message twice: the SMS
  // counterpart is created by the worker on failure, never queued alongside the WhatsApp one.
  it('never queues SMS alongside WhatsApp', () => {
    for (const key of Object.keys(NOTIFICATION_MATRIX) as TemplateKey[]) {
      const route = routeFor(key)
      if (route.channels.includes('whatsapp')) {
        expect(route.channels).not.toContain('sms')
        expect(route.smsFallback).toBe(true)
      }
    }
  })

  it('offers a fallback only where WhatsApp is used', () => {
    for (const key of Object.keys(NOTIFICATION_MATRIX) as TemplateKey[]) {
      const route = routeFor(key)
      if (route.smsFallback) expect(route.channels).toContain('whatsapp')
    }
  })

  // §15: WhatsApp covers the OTP, the confirmation, the change, the refusal and the two
  // reminders. These are the client-facing appointment messages, and they are the ones a
  // Cameroonian client actually reads.
  it.each([
    'appt_requested_client',
    'appt_confirmed_client',
    'appt_proposed_client',
    'appt_declined_client',
    'appt_cancelled_client',
    'appt_reminder_24h',
    'appt_reminder_h2',
    'phone_otp',
  ] as TemplateKey[])('routes %s WhatsApp-first with an SMS fallback', (key) => {
    expect(routeFor(key)).toMatchObject({ recipient: expect.stringMatching(/client/), channels: ['whatsapp'], smsFallback: true })
  })

  // §15 point 6: account, KYC and subscription subjects stay e-mail.
  it.each([
    'kyc_submitted',
    'kyc_approved',
    'kyc_rejected',
    'biz_suspended',
    'biz_banned',
    'gcal_sync_error',
    'sub_receipt',
    'admin_invite',
    'password_reset',
  ] as TemplateKey[])('routes %s by e-mail only', (key) => {
    expect(routeFor(key).channels).toEqual(['email'])
  })

  // These have to arrive even if an inbox is never opened, because the consequence is losing
  // access. §15 said SMS + e-mail; without an SMS sender (decision of 2026-12-04), WhatsApp + e-mail,
  // with the SMS fallback wherever SMS is turned on.
  it.each(['sub_trial_ending', 'sub_payment_failed', 'sub_past_due_reminder', 'sub_access_cut'] as TemplateKey[])(
    'routes %s by WhatsApp and e-mail',
    (key) => {
      expect(routeFor(key)).toMatchObject({ channels: ['whatsapp', 'email'], smsFallback: true })
    },
  )

  // §15 point 6 said SMS + e-mail + in-app for business appointment news; same departure.
  it.each(['appt_requested_business', 'appt_cancelled_business', 'appt_reschedule_requested'] as TemplateKey[])(
    'routes %s by WhatsApp and e-mail, with an in-app badge',
    (key) => {
      expect(routeFor(key)).toMatchObject({ recipient: 'business', channels: ['whatsapp', 'email'], smsFallback: true, inApp: true })
    },
  )

  // `notif_channel` has no in-app value: those badges are derived live from the data they count,
  // so a queued row would be a second source of truth that could disagree.
  // Every event shows under the bell of the person concerned, except what is a secret, reaches
  // someone who cannot sign in yet, or is queued ahead for a time that has not come.
  it('marks in-app every event but codes, reset links, invitations and reminders, never as a channel', () => {
    const keys = Object.keys(NOTIFICATION_MATRIX) as TemplateKey[]
    const notInApp = keys.filter((key) => !routeFor(key).inApp)
    const inApp = keys.filter((key) => routeFor(key).inApp)

    expect(notInApp.sort()).toEqual(['admin_invite', 'appt_reminder_24h', 'appt_reminder_h2', 'password_reset', 'phone_otp'])
    for (const key of inApp) {
      expect(routeFor(key).channels).not.toContain('in_app')
    }
  })
})

describe('isTemplateKey', () => {
  it('accepts a known key and rejects anything else', () => {
    expect(isTemplateKey('appt_reminder_h2')).toBe(true)
    expect(isTemplateKey('appt_reminder_1h')).toBe(false)
    expect(isTemplateKey('')).toBe(false)
  })
})

describe('allowedChannels', () => {
  it('keeps everything when both preferences are on', () => {
    expect(allowedChannels(routeFor('sub_trial_ending'), DEFAULT_PREFERENCES)).toEqual(['whatsapp', 'email'])
  })

  // §15 point 4: there is deliberately no separate WhatsApp setting, so sms_enabled governs the
  // pair and turning it off silences both.
  it('silences WhatsApp as well as SMS when sms is off', () => {
    const preferences = { smsEnabled: false, emailEnabled: true }

    expect(allowedChannels(routeFor('appt_confirmed_client'), preferences)).toEqual([])
    expect(allowedChannels(routeFor('sub_trial_ending'), preferences)).toEqual(['email'])
  })

  it('drops e-mail when email is off', () => {
    expect(allowedChannels(routeFor('sub_trial_ending'), { smsEnabled: true, emailEnabled: false })).toEqual(['whatsapp'])
    expect(allowedChannels(routeFor('kyc_approved'), { smsEnabled: true, emailEnabled: false })).toEqual([])
  })
})

describe('fallbackAllowed', () => {
  it('allows the fallback by default where the route has one', () => {
    expect(fallbackAllowed(routeFor('appt_confirmed_client'), DEFAULT_PREFERENCES)).toBe(true)
    expect(fallbackAllowed(routeFor('kyc_approved'), DEFAULT_PREFERENCES)).toBe(false)
  })

  // A fallback that ignored the preference would be a way around it.
  it('refuses the fallback when the recipient turned SMS off', () => {
    expect(fallbackAllowed(routeFor('appt_confirmed_client'), { smsEnabled: false, emailEnabled: true })).toBe(false)
  })
})

describe('idempotencyKey', () => {
  // §5.8's own example, verbatim.
  it('suffixes the logical key with the channel', () => {
    expect(idempotencyKey('appt:abc:reminder_h2', 'whatsapp')).toBe('appt:abc:reminder_h2:whatsapp')
    expect(idempotencyKey('appt:abc:reminder_h2', 'sms')).toBe('appt:abc:reminder_h2:sms')
  })

  // The suffix is what lets a WhatsApp attempt and its fallback both exist without either being
  // a duplicate of the other.
  it('gives a WhatsApp send and its fallback distinct keys', () => {
    expect(idempotencyKey('k', 'whatsapp')).not.toBe(idempotencyKey('k', 'sms'))
  })
})

describe('SENSITIVE_PAYLOAD_TEMPLATES', () => {
  // The invariant that makes clearing a payload safe at all.
  //
  // §15's SMS fallback copies the original row's payload into the new one, so clearing the payload
  // of a template that can fall back would send an SMS with nothing in it — an OTP without its
  // code. Adding a credential-bearing template that falls back must fail here rather than quietly
  // sending empty messages in production.
  it('only lists templates that cannot fall back to SMS', () => {
    for (const templateKey of SENSITIVE_PAYLOAD_TEMPLATES) {
      expect(routeFor(templateKey).smsFallback, `${templateKey} may fall back, so its payload must not be cleared`).toBe(false)
    }
  })

  it('covers the templates that actually carry a credential', () => {
    expect(hasSensitivePayload('admin_invite')).toBe(true)
    expect(hasSensitivePayload('password_reset')).toBe(true)
  })

  // An ordinary notification keeps its payload: it is not a credential, and a human looking at the
  // queue to understand what went out would want to read it.
  it('does not claim an ordinary template is sensitive', () => {
    expect(hasSensitivePayload('kyc_approved')).toBe(false)
    expect(hasSensitivePayload('appt_confirmed_client')).toBe(false)
    expect(hasSensitivePayload('not-a-template')).toBe(false)
  })
})
