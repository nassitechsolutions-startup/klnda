import { describe, expect, it } from 'vitest'
import { NOTIFICATION_MATRIX, type TemplateKey } from '../../../src/lib/notifications/matrix.js'
import { smsCopyFor } from '../../../src/lib/notifications/smsCopy.js'

const APPOINTMENT_VARS = {
  clientName: 'Aïcha Ngo',
  businessName: 'Salon Éclat',
  businessAddress: 'Rue Njo-Njo, Bonapriso, Douala',
  serviceName: 'Tresses',
  slot: 'lundi 1 mars à 10:00',
  proposedSlot: 'lundi 1 mars à 14:00',
  currentSlot: 'lundi 1 mars à 10:00',
  declineReason: 'Nous sommes complets',
  reason: 'Entreprise bannie',
  publicRef: 'KLN-4821',
  amountXaf: '12000',
  daysBefore: '3',
}

describe('smsCopyFor', () => {
  // The bug this replaces: with no smsText in the payload the worker fell back to the template
  // key, so a client received a message reading "appt_reminder_h2".
  it('never returns the template key as wording', () => {
    for (const locale of ['fr', 'en'] as const) {
      for (const key of Object.keys(NOTIFICATION_MATRIX) as TemplateKey[]) {
        const text = smsCopyFor(key, locale, APPOINTMENT_VARS)
        if (text !== null) expect(text).not.toBe(key)
      }
    }
  })

  /**
   * The invariant that matters: every template SMS can actually reach has wording in both
   * languages. A missing one is not a cosmetic gap — it is a client receiving a template key.
   */
  it('covers every template that can be delivered by SMS, in both languages', () => {
    const smsRoutable = (Object.keys(NOTIFICATION_MATRIX) as TemplateKey[]).filter((key) => {
      const route = NOTIFICATION_MATRIX[key]
      return route.channels.includes('sms') || route.smsFallback
    })

    for (const key of smsRoutable) {
      // phone_otp never reaches the queue — it goes straight through otpProvider, which composes
      // its own message — so it is the one exception.
      if (key === 'phone_otp') continue
      expect(smsCopyFor(key, 'fr', APPOINTMENT_VARS), `${key} has no French SMS copy`).toBeTruthy()
      expect(smsCopyFor(key, 'en', APPOINTMENT_VARS), `${key} has no English SMS copy`).toBeTruthy()
    }
  })

  // An admin password or a KYC decision has no business in an SMS, so these deliberately have no
  // wording — and the matrix routes them by e-mail only, which this cross-checks.
  it.each(['admin_invite', 'kyc_approved', 'kyc_rejected', 'biz_banned', 'sub_receipt'])('has no SMS wording for %s', (key) => {
    expect(smsCopyFor(key, 'fr', APPOINTMENT_VARS)).toBeNull()
  })

  it('returns null for a key it has never heard of', () => {
    expect(smsCopyFor('not_a_template', 'fr', {})).toBeNull()
  })

  describe('content', () => {
    it('puts the address in a confirmation — the client is travelling to it', () => {
      const text = smsCopyFor('appt_confirmed_client', 'fr', APPOINTMENT_VARS)
      expect(text).toContain('Salon Éclat')
      expect(text).toContain('Rue Njo-Njo')
      expect(text).toContain('10:00')
    })

    // §7.4 makes the reason mandatory precisely so a refusal is never silent.
    it('puts the reason in a refusal', () => {
      expect(smsCopyFor('appt_declined_client', 'fr', APPOINTMENT_VARS)).toContain('Nous sommes complets')
    })

    it('says so when a refusal has no reason rather than trailing off', () => {
      const text = smsCopyFor('appt_declined_client', 'fr', { ...APPOINTMENT_VARS, declineReason: '' })
      expect(text).toContain('non précisé')
    })

    it('formats the amount as whole XAF', () => {
      expect(smsCopyFor('sub_past_due_reminder', 'fr', { amountXaf: '12000' })).toContain('12 000 FCFA')
    })

    // Better to say nothing about the sum than something wrong about it.
    it('omits the amount entirely rather than printing NaN', () => {
      const text = smsCopyFor('sub_payment_failed', 'fr', { amountXaf: 'not-a-number' })
      expect(text).not.toMatch(/NaN|undefined/)
      expect(text).toContain('a échoué')
    })

    it('agrees the plural on the trial countdown', () => {
      expect(smsCopyFor('sub_trial_ending', 'fr', { daysBefore: '1' })).toContain('1 jour.')
      expect(smsCopyFor('sub_trial_ending', 'fr', { daysBefore: '3' })).toContain('3 jours')
    })

    it('answers in English for an English recipient', () => {
      const text = smsCopyFor('appt_reminder_h2', 'en', APPOINTMENT_VARS)
      expect(text).toContain('in 2 hours')
      expect(text).not.toContain('dans 2 h')
    })

    // An optional variable missing still leaves a usable message: the client's name is nice to
    // have, the service and the slot are what the business acts on.
    it('degrades to a readable sentence when an optional variable is missing', () => {
      const text = smsCopyFor('appt_requested_business', 'fr', { serviceName: 'Tresses', slot: 'lundi 10:00' })
      expect(text).not.toMatch(/undefined|null/)
      expect(text).toContain('Tresses')
      expect(text).toContain('un client')
    })

    // A load-bearing variable missing is different: the composer would still produce a sentence
    // ("klnda — dans 2 h : chez .") and sending that looks like a broken product. Returning null
    // lets the worker fall back to the template key, which is a visible bug rather than a message
    // the client has to interpret.
    it('refuses to compose when a required variable is missing', () => {
      expect(smsCopyFor('appt_reminder_h2', 'fr', {})).toBeNull()
      expect(smsCopyFor('appt_reminder_h2', 'fr', { businessName: 'Salon Éclat' })).toBeNull()
      expect(smsCopyFor('appt_confirmed_client', 'fr', { slot: 'lundi 10:00' })).toBeNull()
    })
  })

  describe('length', () => {
    // An SMS segment is 160 characters, 70 once an accent forces UCS-2, and each extra segment is
    // billed. These are not hard limits — a long business name can push any of them over — but a
    // template that is already over before the variables arrive is a mistake, not bad luck.
    it('keeps every message within three segments on realistic data', () => {
      for (const locale of ['fr', 'en'] as const) {
        for (const key of Object.keys(NOTIFICATION_MATRIX) as TemplateKey[]) {
          const text = smsCopyFor(key, locale, APPOINTMENT_VARS)
          if (text) expect(text.length, `${key} (${locale}) is ${text.length} characters`).toBeLessThanOrEqual(210)
        }
      }
    })

    it('collapses whitespace so an absent trailing variable leaves no gap', () => {
      const text = smsCopyFor('appt_cancelled_client', 'fr', { ...APPOINTMENT_VARS, reason: '' })
      expect(text).not.toMatch(/\s{2,}/)
      expect(text?.endsWith(' ')).toBe(false)
    })
  })
})
