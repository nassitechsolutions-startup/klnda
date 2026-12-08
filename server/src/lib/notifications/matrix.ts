// The notification matrix of spec §15, as data.
//
// Every row of that table is here, keyed by `template_key`. Keeping it as one structure rather
// than scattering channel choices across the routes that fire them means the matrix can be
// checked against the spec in one place, and a test can assert that no key is missing.
//
// Departure from §15, decided by the client on 2026-12-04: no SMS as a channel of its own. An SMS
// sender ID needs a registered company (RCCM) the client does not have yet, so everything the spec
// sent by SMS goes by WhatsApp, and business news also by e-mail. SMS survives only as the automatic
// fallback of a failed WhatsApp send, and only where SMS_ENABLED turns it on (env.ts): off in
// production until a sender ID is approved, one setting to bring it back.

export type NotificationChannel = 'whatsapp' | 'sms' | 'email'
export type Recipient = 'client' | 'business' | 'admin' | 'user'

export interface TemplateRoute {
  recipient: Recipient
  /**
   * Channels to enqueue immediately, in order.
   *
   * A WhatsApp entry means "WhatsApp first": its SMS counterpart is NOT enqueued up front but
   * created by the worker only if WhatsApp fails (§15 point 2), which is what keeps a client
   * from receiving the same message twice.
   */
  channels: NotificationChannel[]
  /** True when a failed WhatsApp send must produce an SMS fallback. */
  smsFallback: boolean
  /**
   * True when the event also shows in the person's space, under the bell (lib/notifications/
   * inApp.ts), beside the WhatsApp and e-mail messages. Not a channel of the queue: written once
   * per event and person when the messages are queued.
   *
   * Off for what is not news to show there: a login code, a password-reset link or an admin
   * invitation (secrets, and for someone not yet able to sign in), and the reminders, queued days
   * ahead for a time that has not come yet.
   */
  inApp: boolean
}

/**
 * §15's routing rule for anything client-facing about an appointment: WhatsApp first, automatic
 * SMS fallback.
 */
const WHATSAPP_FIRST: Omit<TemplateRoute, 'recipient'> = { channels: ['whatsapp'], smsFallback: true, inApp: true }

/** The same, for what must not show under the bell (a code, a reminder queued ahead). */
const WHATSAPP_FIRST_NO_INAPP: Omit<TemplateRoute, 'recipient'> = { ...WHATSAPP_FIRST, inApp: false }

/** Business-facing appointment news: WhatsApp + e-mail + in-app (§15 point 6 said SMS, see above). */
const BUSINESS_WHATSAPP_EMAIL_INAPP: Omit<TemplateRoute, 'recipient'> = {
  channels: ['whatsapp', 'email'],
  smsFallback: true,
  inApp: true,
}

/** Account, KYC and subscription subjects stay e-mail only (§15 point 6). */
const EMAIL_ONLY: Omit<TemplateRoute, 'recipient'> = { channels: ['email'], smsFallback: false, inApp: true }

/** E-mail that carries a secret or reaches someone who cannot sign in yet: never under the bell. */
const EMAIL_ONLY_NO_INAPP: Omit<TemplateRoute, 'recipient'> = { ...EMAIL_ONLY, inApp: false }

/** Subscription warnings that need to arrive even if an inbox is ignored: WhatsApp + e-mail. */
const WHATSAPP_AND_EMAIL: Omit<TemplateRoute, 'recipient'> = { channels: ['whatsapp', 'email'], smsFallback: true, inApp: true }

export const NOTIFICATION_MATRIX = {
  // --- Appointments -----------------------------------------------------------------------------
  appt_requested_business: { recipient: 'business', ...BUSINESS_WHATSAPP_EMAIL_INAPP },
  appt_requested_client: { recipient: 'client', ...WHATSAPP_FIRST },
  appt_confirmed_client: { recipient: 'client', ...WHATSAPP_FIRST },
  appt_proposed_client: { recipient: 'client', ...WHATSAPP_FIRST },
  appt_declined_client: { recipient: 'client', ...WHATSAPP_FIRST },
  appt_cancelled_business: { recipient: 'business', ...BUSINESS_WHATSAPP_EMAIL_INAPP },
  appt_cancelled_client: { recipient: 'client', ...WHATSAPP_FIRST },
  appt_reschedule_requested: { recipient: 'business', ...BUSINESS_WHATSAPP_EMAIL_INAPP },
  appt_reminder_24h: { recipient: 'client', ...WHATSAPP_FIRST_NO_INAPP },
  appt_reminder_h2: { recipient: 'client', ...WHATSAPP_FIRST_NO_INAPP },

  // --- Account ----------------------------------------------------------------------------------
  phone_otp: { recipient: 'client', ...WHATSAPP_FIRST_NO_INAPP },
  password_reset: { recipient: 'user', ...EMAIL_ONLY_NO_INAPP },
  admin_invite: { recipient: 'admin', ...EMAIL_ONLY_NO_INAPP },

  // --- Business file ----------------------------------------------------------------------------
  // The owner sees the confirmation screen; and this is re-sent (deduplicated) each time the
  // verification page is opened, which would bring a bell entry back after its retention.
  kyc_submitted: { recipient: 'business', ...EMAIL_ONLY_NO_INAPP },
  kyc_approved: { recipient: 'business', ...EMAIL_ONLY },
  kyc_rejected: { recipient: 'business', ...EMAIL_ONLY },
  biz_suspended: { recipient: 'business', ...EMAIL_ONLY },
  biz_banned: { recipient: 'business', ...EMAIL_ONLY },
  gcal_sync_error: { recipient: 'business', ...EMAIL_ONLY },

  // --- Subscription -----------------------------------------------------------------------------
  sub_trial_ending: { recipient: 'business', ...WHATSAPP_AND_EMAIL },
  sub_payment_failed: { recipient: 'business', ...WHATSAPP_AND_EMAIL },
  sub_past_due_reminder: { recipient: 'business', ...WHATSAPP_AND_EMAIL },
  sub_access_cut: { recipient: 'business', ...WHATSAPP_AND_EMAIL },
  sub_receipt: { recipient: 'business', ...EMAIL_ONLY },
} as const satisfies Record<string, TemplateRoute>

export type TemplateKey = keyof typeof NOTIFICATION_MATRIX

export function routeFor(templateKey: TemplateKey): TemplateRoute {
  return NOTIFICATION_MATRIX[templateKey]
}

export function isTemplateKey(value: string): value is TemplateKey {
  return value in NOTIFICATION_MATRIX
}

export interface NotificationPreferences {
  smsEnabled: boolean
  emailEnabled: boolean
}

/** Default when a recipient has no preferences row: everything on (§5.8 column defaults). */
export const DEFAULT_PREFERENCES: NotificationPreferences = { smsEnabled: true, emailEnabled: true }

/**
 * Channels left after applying the recipient's preferences (§15 point 4).
 *
 * `sms_enabled` governs the WhatsApp and SMS pair together: there is deliberately no separate
 * WhatsApp setting, so turning it off silences both. Switching it off therefore also disables the
 * fallback, which is the point — a fallback that ignored the preference would be a way around it.
 */
export function allowedChannels(route: TemplateRoute, preferences: NotificationPreferences): NotificationChannel[] {
  return route.channels.filter((channel) => {
    if (channel === 'email') return preferences.emailEnabled
    return preferences.smsEnabled
  })
}

/** Whether a failed WhatsApp send may fall back to SMS for this recipient. */
export function fallbackAllowed(route: TemplateRoute, preferences: NotificationPreferences): boolean {
  return route.smsFallback && preferences.smsEnabled
}

/**
 * The per-channel idempotency key (§5.8, §15).
 *
 * The logical key identifies the event, e.g. `appt:<id>:reminder_h2`, and the channel suffix
 * makes a WhatsApp attempt and its SMS fallback two distinct rows that can both exist without
 * either being a duplicate. The column is UNIQUE, so an enqueue that collides is a no-op rather
 * than a second send.
 */
/**
 * Templates whose payload is a credential, and must not outlive its delivery.
 *
 * `admin_invite` carries a working back-office password and `password_reset` a reset token.
 * Each has to be in the payload to be rendered into a message, and neither has any reason to
 * still be readable in a queue row afterwards, so the worker clears it once the message is sent
 * (ASVS L3 V14 — keep sensitive data no longer than needed).
 *
 * Both are EMAIL_ONLY, and that is a condition rather than a coincidence. The SMS fallback of
 * §15 copies the original payload into the new row, so clearing the payload of a template that
 * can fall back would send an SMS with nothing in it — an OTP without its code. The invariant is
 * asserted in the tests, so adding a credential-bearing template with a fallback fails there
 * rather than silently sending empty messages.
 *
 * Clearing it does not weaken the queue: a sent row is never re-rendered, and it is the
 * idempotency key, not the payload, that prevents a duplicate.
 */
export const SENSITIVE_PAYLOAD_TEMPLATES: readonly TemplateKey[] = ['admin_invite', 'password_reset']

export function hasSensitivePayload(templateKey: string): boolean {
  return (SENSITIVE_PAYLOAD_TEMPLATES as readonly string[]).includes(templateKey)
}

export function idempotencyKey(logicalKey: string, channel: NotificationChannel): string {
  return `${logicalKey}:${channel}`
}
