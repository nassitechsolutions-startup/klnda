import type { Queryable } from '../../db.js'
import {
  allowedChannels,
  DEFAULT_PREFERENCES,
  idempotencyKey,
  routeFor,
  SENSITIVE_PAYLOAD_TEMPLATES,
  type NotificationChannel,
  type NotificationPreferences,
  type TemplateKey,
} from './matrix.js'

export interface EnqueueRequest {
  templateKey: TemplateKey
  /** Event identity without a channel suffix, e.g. `appt:<id>:reminder_h2` (§15). */
  logicalKey: string
  recipientUserId: string | null
  /** MSISDN for sms and whatsapp, e-mail address for email. */
  addresses: Partial<Record<NotificationChannel, string>>
  locale: 'fr' | 'en'
  appointmentId?: string | null
  businessId?: string | null
  payload?: Record<string, unknown>
  /** Defaults to now; set for the J-1 and H-2 reminders of §15. */
  scheduledFor?: Date
}

export interface EnqueuedNotification {
  id: string
  channel: NotificationChannel
  idempotencyKey: string
}

/**
 * Loads a recipient's preferences, falling back to everything-on when the row is absent.
 *
 * §19.1 removed the editing UI from V1, so no row will ever differ from the defaults for now.
 * Reading it anyway keeps §15 point 4 honoured the day that UI exists, and costs one query.
 */
export async function loadPreferences(db: Queryable, userId: string | null): Promise<NotificationPreferences> {
  if (!userId) return DEFAULT_PREFERENCES
  const result = await db.query<{ sms_enabled: boolean; email_enabled: boolean }>(
    'SELECT sms_enabled, email_enabled FROM notification_preferences WHERE user_id = $1',
    [userId],
  )
  const row = result.rows[0]
  if (!row) return DEFAULT_PREFERENCES
  return { smsEnabled: row.sms_enabled, emailEnabled: row.email_enabled }
}

/**
 * Queues a notification on every channel its template calls for (§15).
 *
 * Nothing is sent here. The row is the commitment; a worker drains it. That split is what makes
 * the whole thing idempotent: enqueueing twice for the same event is a no-op because
 * `idempotency_key` is UNIQUE and the insert uses ON CONFLICT DO NOTHING, so a retried request or
 * a double-fired trigger cannot produce a second message.
 *
 * A channel with no address is skipped rather than queued to fail: a client with no e-mail on
 * file is not an error, it is simply unreachable that way.
 */
export async function enqueue(db: Queryable, request: EnqueueRequest): Promise<EnqueuedNotification[]> {
  const route = routeFor(request.templateKey)
  const preferences = await loadPreferences(db, request.recipientUserId)
  const channels = allowedChannels(route, preferences)

  const queued: EnqueuedNotification[] = []
  for (const channel of channels) {
    const address = request.addresses[channel]
    if (!address) continue

    const key = idempotencyKey(request.logicalKey, channel)
    const inserted = await db.query<{ id: string }>(
      `INSERT INTO notifications (
         channel, template_key, recipient_user_id, to_address, locale,
         appointment_id, business_id, payload, scheduled_for, idempotency_key
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::timestamptz, now()), $10)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING id`,
      [
        channel,
        request.templateKey,
        request.recipientUserId,
        address,
        request.locale,
        request.appointmentId ?? null,
        request.businessId ?? null,
        JSON.stringify(request.payload ?? {}),
        request.scheduledFor?.toISOString() ?? null,
        key,
      ],
    )

    const id = inserted.rows[0]?.id
    // No row means the key already existed, which is a successful no-op rather than a failure.
    if (id) queued.push({ id, channel, idempotencyKey: key })
  }

  return queued
}

export interface DueNotification {
  id: string
  channel: NotificationChannel
  template_key: string
  to_address: string
  locale: string
  payload: Record<string, unknown>
  idempotency_key: string
  recipient_user_id: string | null
  appointment_id: string | null
  business_id: string | null
}

/**
 * Claims up to `limit` notifications that are due.
 *
 * `FOR UPDATE SKIP LOCKED` is what makes more than one worker safe: a row another worker is
 * already holding is skipped rather than waited for, so two processes never send the same
 * message and neither blocks on the other. Without it, horizontal scaling (Twelve-Factor, factor
 * 8) would mean duplicate messages to real people.
 *
 * Ordered by `scheduled_for` so a backlog drains oldest-first, which matters for reminders: an
 * H-2 reminder that waits behind newer work is worthless.
 */
export async function claimDue(db: Queryable, limit: number): Promise<DueNotification[]> {
  const result = await db.query<DueNotification>(
    `SELECT id, channel, template_key, to_address, locale, payload, idempotency_key,
            recipient_user_id, appointment_id, business_id
       FROM notifications
      WHERE status = 'queued' AND scheduled_for <= now()
      ORDER BY scheduled_for ASC
      LIMIT $1
      FOR UPDATE SKIP LOCKED`,
    [limit],
  )
  return result.rows
}

/**
 * Records a successful send, and clears the payload when it held a credential.
 *
 * One statement, so the payload cannot survive a crash between marking the row sent and wiping it.
 * The condition is in SQL rather than at the call site because every caller would otherwise have
 * to remember to pass the template key and apply the rule — and the one that forgot would leave a
 * working back-office password sitting in a queue row (see SENSITIVE_PAYLOAD_TEMPLATES).
 *
 * A sent row is never re-rendered, and it is the idempotency key rather than the payload that
 * prevents a duplicate, so nothing downstream needs what is being removed.
 */
export async function markSent(db: Queryable, id: string, providerRef: string | null): Promise<void> {
  await db.query(
    `UPDATE notifications
        SET status = 'sent', sent_at = now(), provider_ref = $2,
            payload = CASE WHEN template_key = ANY($3::text[]) THEN '{}'::jsonb ELSE payload END
      WHERE id = $1`,
    [id, providerRef, SENSITIVE_PAYLOAD_TEMPLATES as readonly string[]],
  )
}

/**
 * Records a failure.
 *
 * The error text is truncated: a provider can return a long body, and `error` is read by a human
 * looking at why something did not arrive, not parsed.
 */
export async function markFailed(db: Queryable, id: string, error: string): Promise<void> {
  await db.query("UPDATE notifications SET status = 'failed', error = $2 WHERE id = $1", [id, error.slice(0, 1000)])
}

/**
 * Cancels queued notifications for an appointment.
 *
 * §15: "annulation des rappels programmés si le rendez-vous change de statut", and reminders are
 * not sent for an appointment that is cancelled, declined, finished or a no-show. Only `queued`
 * rows are touched, so something already sent is left alone — the history of what went out must
 * stay true.
 */
export async function cancelForAppointment(db: Queryable, appointmentId: string, templateKeys?: TemplateKey[]): Promise<number> {
  const result = await db.query(
    `UPDATE notifications
        SET status = 'cancelled'
      WHERE appointment_id = $1
        AND status = 'queued'
        AND ($2::text[] IS NULL OR template_key = ANY($2::text[]))`,
    [appointmentId, templateKeys ?? null],
  )
  return result.rowCount ?? 0
}

/**
 * Queues the SMS fallback for a WhatsApp send that failed (§15 point 2).
 *
 * `fallback_of` links the two so the trail shows why an SMS exists, and the idempotency key
 * carries the `:sms` suffix of the same logical key, which means a retried fallback cannot double
 * up. The address is passed in rather than reused from the WhatsApp row because they happen to be
 * the same MSISDN today and that is a coincidence, not a rule.
 */
export async function enqueueFallback(
  db: Queryable,
  original: { id: string; idempotency_key: string; template_key: string; locale: string; payload: Record<string, unknown> },
  params: { toAddress: string; recipientUserId: string | null; appointmentId: string | null; businessId: string | null },
): Promise<string | null> {
  const logicalKey = original.idempotency_key.replace(/:whatsapp$/, '')
  const inserted = await db.query<{ id: string }>(
    `INSERT INTO notifications (
       channel, template_key, recipient_user_id, to_address, locale,
       appointment_id, business_id, payload, idempotency_key, fallback_of
     )
     VALUES ('sms', $1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id`,
    [
      original.template_key,
      params.recipientUserId,
      params.toAddress,
      original.locale,
      params.appointmentId,
      params.businessId,
      JSON.stringify(original.payload ?? {}),
      idempotencyKey(logicalKey, 'sms'),
      original.id,
    ],
  )
  return inserted.rows[0]?.id ?? null
}
