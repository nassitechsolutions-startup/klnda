import { AsyncLocalStorage } from 'node:async_hooks'
import type { Queryable } from '../../db.js'
import { recordInApp } from './inApp.js'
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
  /**
   * Extra fields for the bell only, never sent to a provider: the instant and the business's zone
   * of a slot, so the site shows it in the reader's language rather than the one stored.
   */
  inAppExtra?: Record<string, unknown>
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
    if (id) {
      queued.push({ id, channel, idempotencyKey: key })
      // Due now, and queued while answering a request: sent before that request answers
      // (worker.ts deliverNow), instead of waiting for the next run of the queue.
      const dueNow = !request.scheduledFor || request.scheduledFor.getTime() <= Date.now()
      if (dueNow) queuedThisRequest.getStore()?.push(id)
    }
  }


  // The bell in the person's space: once per event, whatever channels the preferences leave, and
  // only for news of now (a message scheduled ahead is not news yet). After the messages and never
  // in their way: a failure here is logged, and the WhatsApp and e-mail stay queued.
  const dueNow = !request.scheduledFor || request.scheduledFor.getTime() <= Date.now()
  if (route.inApp && request.recipientUserId && dueNow) {
    await recordInApp(db, { userId: request.recipientUserId, kind: request.templateKey, logicalKey: request.logicalKey, payload: { ...request.payload, ...request.inAppExtra } }).catch(
      (err: unknown) => console.error(JSON.stringify({ level: 'warn', msg: 'in-app notification not recorded', kind: request.templateKey, error: err instanceof Error ? err.message : String(err) })),
    )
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
 * How long a claim reserves a notification. Longer than the slowest run can take (a full batch of
 * 50, paced 1.2 s apart, each send allowed a 10 s timeout and a fallback), so a run never loses its
 * rows to the next one while still working through them. A run that dies leaves its unsent rows to
 * be claimed again once this has passed: late, never lost.
 */
export const CLAIM_LEASE_MINUTES = 30

/**
 * The notifications queued while the current request is being answered, due now. Set by the app
 * for each request (app.ts) and read when it answers: they are sent then (worker.ts deliverNow),
 * not up to 30 minutes later by the next run of the queue. Empty outside a request.
 */
export const queuedThisRequest = new AsyncLocalStorage<string[]>()

/**
 * Claims the given notifications, if they are still waiting and nobody else holds them, so a run of
 * the queue at the same moment cannot send them a second time. A short lease: the immediate sending
 * lasts seconds, and if the request dies midway the rows must not sit reserved for half an hour.
 */
export const IMMEDIATE_LEASE_MINUTES = 2

export async function claimByIds(db: Queryable, ids: readonly string[]): Promise<DueNotification[]> {
  if (ids.length === 0) return []
  const result = await db.query<DueNotification>(
    `WITH due AS MATERIALIZED (
         SELECT id
           FROM notifications
          WHERE id = ANY($1::uuid[]) AND status = 'queued' AND scheduled_for <= now()
            AND (claimed_until IS NULL OR claimed_until <= now())
          FOR UPDATE SKIP LOCKED
       )
     UPDATE notifications n
        SET claimed_until = now() + interval '${IMMEDIATE_LEASE_MINUTES} minutes'
       FROM due
      WHERE n.id = due.id
      RETURNING n.id, n.channel, n.template_key, n.to_address, n.locale, n.payload, n.idempotency_key,
                n.recipient_user_id, n.appointment_id, n.business_id`,
    [ids],
  )
  return result.rows
}

/**
 * Claims up to `limit` notifications that are due, reserving them for this run.
 *
 * One UPDATE, so the reservation is written in the same statement that picks the rows: a second
 * worker running at the same time finds them reserved (claimed_until in the future) and skips them.
 * `FOR UPDATE SKIP LOCKED` in the subquery covers the instant both pick at once: a row the other
 * statement is reserving is skipped rather than waited for. The locks alone, as a plain SELECT,
 * were not enough: they ended with the statement, before the first message was even sent, so two
 * overlapping workers (a deploy, or two schedulers) both claimed, and both sent, the same message.
 *
 * Ordered by `scheduled_for` so a backlog drains oldest-first, which matters for reminders: an
 * H-2 reminder that waits behind newer work is worthless.
 */
export async function claimDue(db: Queryable, limit: number): Promise<DueNotification[]> {
  const result = await db.query<DueNotification & { scheduled_for: Date }>(
    // The batch is chosen once, in a materialised CTE. As a subquery in UPDATE … FROM, Postgres may
    // run it more than once (a rescan of the join), each run skipping the rows the previous one
    // locked: more than `limit` rows were claimed (seen in CI, 3 for a limit of 2).
    `WITH due AS MATERIALIZED (
         SELECT id
           FROM notifications
          WHERE status = 'queued' AND scheduled_for <= now()
            AND (claimed_until IS NULL OR claimed_until <= now())
          ORDER BY scheduled_for ASC
          LIMIT $1
          FOR UPDATE SKIP LOCKED
       )
     UPDATE notifications n
        SET claimed_until = now() + interval '${CLAIM_LEASE_MINUTES} minutes'
       FROM due
      WHERE n.id = due.id
      RETURNING n.id, n.channel, n.template_key, n.to_address, n.locale, n.payload, n.idempotency_key,
                n.recipient_user_id, n.appointment_id, n.business_id, n.scheduled_for`,
    [limit],
  )
  // RETURNING keeps no order: put the oldest first again.
  return result.rows
    .sort((a, b) => new Date(a.scheduled_for).getTime() - new Date(b.scheduled_for).getTime())
    .map(({ scheduled_for: _scheduledFor, ...notification }) => notification)
}

/**
 * Hands claimed notifications back before their reservation lapses, so the next run takes them at
 * once: for a run that stops early on purpose (the process is shutting down).
 */
export async function releaseClaims(db: Queryable, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return
  await db.query(`UPDATE notifications SET claimed_until = NULL WHERE id = ANY($1::uuid[]) AND status = 'queued'`, [ids])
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

/** The current status of an appointment, or null when it no longer exists. */
export async function appointmentStatusOf(db: Queryable, appointmentId: string): Promise<string | null> {
  const result = await db.query<{ status: string }>('SELECT status FROM appointments WHERE id = $1', [appointmentId])
  return result.rows[0]?.status ?? null
}

/**
 * Cancels a claimed message its appointment has outgrown (relevance.ts): it is not sent, not
 * counted as a failure, and gets no fallback. The reason names the status, never the payload.
 * Only a row still queued is touched, so a message that did go out keeps its true history.
 */
export async function markOutdated(db: Queryable, id: string, appointmentStatus: string | null): Promise<void> {
  await db.query(
    `UPDATE notifications
        SET status = 'cancelled', claimed_until = NULL, error = $2
      WHERE id = $1 AND status = 'queued'`,
    [id, `outdated: appointment is ${appointmentStatus ?? 'gone'}`],
  )
}

/**
 * Records a failure.
 *
 * The error text is truncated: a provider can return a long body, and `error` is read by a human
 * looking at why something did not arrive, not parsed.
 */
export async function markFailed(db: Queryable, id: string, error: string): Promise<void> {
  // A failed row is never retried, so a credential in its payload has no further use, exactly as
  // after a send (markSent). Kept, an invitation that failed (an unfunded provider account) left a
  // working back-office password in the queue indefinitely. The SMS fallback, where one applies, is
  // built from the copy the worker already holds, not from this row.
  await db.query(
    `UPDATE notifications
        SET status = 'failed', error = $2,
            payload = CASE WHEN template_key = ANY($3::text[]) THEN '{}'::jsonb ELSE payload END
      WHERE id = $1`,
    [id, error.slice(0, 1000), SENSITIVE_PAYLOAD_TEMPLATES as readonly string[]],
  )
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
