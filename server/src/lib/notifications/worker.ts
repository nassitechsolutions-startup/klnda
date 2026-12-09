import type { Queryable } from '../../db.js'
import type { EmailProvider } from '../email.js'
import type { MboaSmsClient } from '../providers/mboaSms.js'
import { smsCopyFor } from './smsCopy.js'
import { MessagingError } from '../providers/types.js'
import type { ZinduaClient } from '../providers/zindua.js'
import { fallbackAllowed, isTemplateKey, routeFor } from './matrix.js'
import {
  appointmentStatusOf,
  claimByIds,
  claimDue,
  enqueueFallback,
  loadPreferences,
  markFailed,
  markOutdated,
  markSent,
  releaseClaims,
  type DueNotification,
} from './queue.js'
import { isAppointmentTemplate, stillRelevant } from './relevance.js'

/**
 * Drains the notification queue (spec §15).
 *
 * The queue decides *what* to send and guarantees it is sent once; this decides *how* and records
 * the outcome. Keeping the two apart is what lets the matrix be tested without a network and the
 * delivery be tested without a database.
 */

export interface WorkerLogger {
  info(details: Record<string, unknown>, message: string): void
  warn(details: Record<string, unknown>, message: string): void
  error(details: Record<string, unknown>, message: string): void
}

export interface WorkerDeps {
  db: Queryable
  zindua: ZinduaClient
  /**
   * Absent when SMS is turned off (SMS_ENABLED=false): no SMS is sent, and a failed WhatsApp send
   * gets no SMS fallback. One place decides, so no path can send an SMS the configuration forbids.
   */
  sms?: MboaSmsClient
  email: EmailProvider
  logger?: WorkerLogger
  /**
   * Aborted when the process is shutting down. Checked between sends, never during one: a message
   * already handed to a provider is always recorded, and the rows not reached yet are handed back
   * (releaseClaims) for the next run, instead of waiting out their reservation.
   */
  signal?: AbortSignal
  /**
   * Pause between sends, in milliseconds.
   *
   * Zindua's dashboard marks an anti-ban Guardian as required and states that bursts are blocked.
   * A queue that drained as fast as it could would look exactly like a burst, and the penalty is
   * the WhatsApp line being suspended — which costs far more than a slow drain. Spacing is
   * therefore a correctness requirement here, not a politeness.
   */
  pacingMs?: number
  /** Ceiling per run, so one invocation cannot run unboundedly long. */
  batchSize?: number
}

export const DEFAULT_PACING_MS = 1200
export const DEFAULT_BATCH_SIZE = 50

export interface WorkerResult {
  claimed: number
  sent: number
  failed: number
  fellBackToSms: number
  /** Handed back unsent because the run was stopped (WorkerDeps.signal). */
  released?: number
  /** Cancelled unsent: their appointment had moved on (relevance.ts). */
  outdated?: number
}

/**
 * Cancels a claimed message about an appointment that has since moved on (relevance.ts), checked
 * just before the send rather than when it was queued, since the delay in between is the whole
 * problem. True when it was cancelled. A status changing in the milliseconds between this check
 * and the send can still let one through; closing that would mean holding a lock on the
 * appointment across a provider call, which costs more than the rare late message.
 */
async function cancelIfOutdated(deps: WorkerDeps, notification: DueNotification): Promise<boolean> {
  if (!notification.appointment_id || !isAppointmentTemplate(notification.template_key)) return false
  const status = await appointmentStatusOf(deps.db, notification.appointment_id)
  if (stillRelevant(notification.template_key, status)) return false
  await markOutdated(deps.db, notification.id, status)
  deps.logger?.info(
    { id: notification.id, templateKey: notification.template_key, appointmentStatus: status },
    'notification cancelled unsent: its appointment has moved on',
  )
  return true
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Sends one notification on its own channel.
 *
 * Returns the provider reference when there is one, so the row records what the provider called
 * this send and a support question can be answered later.
 */
/**
 * A payload key, never sent to the provider, after which the message is pointless: an ISO instant.
 * The password-reset e-mail carries its link's expiry. A send that failed at once is retried by the
 * next run of the queue, up to thirty minutes later, and a link that is dead on arrival only
 * confuses its reader: the row fails instead, and the person asks for a new link.
 */
export const SEND_BEFORE_KEY = 'sendBefore'

export function expiredBeforeSending(payload: Record<string, unknown>, now = Date.now()): boolean {
  const sendBefore = payload[SEND_BEFORE_KEY]
  if (typeof sendBefore !== 'string') return false
  const limit = Date.parse(sendBefore)
  return Number.isFinite(limit) && limit <= now
}

async function deliver(deps: WorkerDeps, notification: DueNotification): Promise<string | null> {
  const locale = notification.locale === 'en' ? 'en' : 'fr'
  const payload = notification.payload ?? {}
  if (expiredBeforeSending(payload)) throw new Error('expired before it could be sent')
  // Every value a template interpolates arrives as a string: the provider's substitution is
  // textual, and a number left as a number has been observed to render as an empty placeholder.
  const variables = Object.fromEntries(
    Object.entries(payload)
      .filter(([key]) => key !== SEND_BEFORE_KEY)
      .map(([key, value]) => [key, String(value)]),
  )

  switch (notification.channel) {
    case 'whatsapp': {
      const { logId } = await deps.zindua.send({
        to: notification.to_address,
        channel: 'whatsapp',
        template: notification.template_key,
        locale,
        variables,
      })
      return logId ?? null
    }
    case 'email': {
      const { logId } = await deps.zindua.send({
        to: notification.to_address,
        channel: 'email',
        template: notification.template_key,
        locale,
        variables,
      })
      return logId ?? null
    }
    case 'sms': {
      // A row queued while SMS was on, drained after it was turned off: it fails, recorded, unsent.
      if (!deps.sms) throw new MessagingError('SMS is turned off (SMS_ENABLED=false)', { channel: 'sms', fallbackEligible: false })
      const { requestId } = await deps.sms.send({
        phoneNumbers: [notification.to_address],
        message: smsBody(notification, variables),
        // The row's own key, so a retry of this exact row cannot double-send upstream.
        idempotencyKey: notification.idempotency_key,
      })
      return requestId ?? null
    }
  }
}

/**
 * SMS copy.
 *
 * MboaSMS has no template concept, so the body is sent inline. The payload is expected to carry a
 * ready-made `smsText`, composed wherever the notification was queued: putting the wording here
 * would scatter user-facing copy across the delivery layer, and §15 keeps copy in templates.
 *
 * Falling back to the template key is deliberate and ugly on purpose — an SMS that arrives saying
 * `appt_reminder_h2` is a visible bug, where a silently empty message is not.
 */
export function smsBody(notification: DueNotification, variables: Record<string, string>): string {
  // An explicit smsText wins: a caller that composed its own wording meant it.
  const text = variables.smsText
  if (text && text.trim().length > 0) return text

  // Otherwise the wording comes from lib/notifications/smsCopy.ts, composed from this row's own
  // payload. Composing at delivery rather than at enqueue keeps the copy in one file and lets it
  // change without draining a queue of rows carrying the old text.
  const composed = smsCopyFor(notification.template_key, notification.locale === 'en' ? 'en' : 'fr', variables)
  if (composed) return composed

  // Still the template key, and still deliberately ugly: an SMS reading `appt_reminder_h2` is a
  // visible bug, where a silently empty message is not.
  return notification.template_key
}

/**
 * Processes everything currently due.
 *
 * A failure on one notification never stops the run: the others are unrelated people waiting for
 * unrelated messages. Each outcome is recorded on its own row, and the run reports totals.
 */
export async function drainQueue(deps: WorkerDeps): Promise<WorkerResult> {
  const { db, logger } = deps
  const pacingMs = deps.pacingMs ?? DEFAULT_PACING_MS
  const batchSize = deps.batchSize ?? DEFAULT_BATCH_SIZE

  const due = await claimDue(db, batchSize)
  const result = await sendClaimed(deps, due, pacingMs)
  logger?.info({ ...result }, 'notification queue drained')
  return result
}

/** The immediate sending's limits (deliverNow). */
export const IMMEDIATE_DELIVERY: { deadlineMs: number; maxWhatsApp: number } = {
  /** Past this, nothing more is started: the request answers and the queue sends the rest. */
  deadlineMs: 3000,
  /**
   * WhatsApp messages sent at once per request. The queue paces WhatsApp sends (DEFAULT_PACING_MS)
   * so the line is not suspended for bursts: a request that queues several (a ban cancelling many
   * appointments) sends the first now and leaves the others to the paced queue.
   */
  maxWhatsApp: 1,
}

export interface ImmediateResult {
  claimed: number
  sent: number
  /** Cancelled unsent: their appointment had moved on (relevance.ts). */
  outdated?: number
  /** Handed back to the queue: past the deadline, over the WhatsApp limit, or failed. */
  released: number
}

/**
 * Sends what a request queued while it was being answered (app.ts, queuedThisRequest), before it
 * answers. A best effort in front of the queue, never a replacement for it:
 * - within IMMEDIATE_DELIVERY's deadline and WhatsApp limit; the rest is handed back;
 * - a failure is handed back too, not recorded as failed: the queue's run then sends it with its
 *   own retries, pacing and fallback (handleFailure), as it would have without this path. The
 *   providers' timeout is short here (app.ts) so a slow provider costs the request seconds, not
 *   tens of seconds; a send that timed out but did go through may then be sent twice, the price of
 *   never losing one.
 */
export async function deliverNow(deps: WorkerDeps, ids: readonly string[], limits = IMMEDIATE_DELIVERY): Promise<ImmediateResult> {
  const { db, logger } = deps
  const result: ImmediateResult = { claimed: 0, sent: 0, released: 0 }
  if (ids.length === 0) return result
  const due = await claimByIds(db, ids)
  result.claimed = due.length

  const started = Date.now()
  let whatsappSent = 0
  const handBack: string[] = []
  for (const notification of due) {
    const pastDeadline = Date.now() - started >= limits.deadlineMs
    const overWhatsApp = notification.channel === 'whatsapp' && whatsappSent >= limits.maxWhatsApp
    if (pastDeadline || overWhatsApp || deps.signal?.aborted) {
      handBack.push(notification.id)
      continue
    }
    try {
      if (await cancelIfOutdated(deps, notification)) {
        result.outdated = (result.outdated ?? 0) + 1
        continue
      }
      const providerRef = await deliver(deps, notification)
      await markSent(db, notification.id, providerRef)
      result.sent += 1
      if (notification.channel === 'whatsapp') whatsappSent += 1
    } catch (err) {
      logger?.warn(
        { id: notification.id, channel: notification.channel, reason: err instanceof Error ? err.message : String(err) },
        'immediate notification not sent; handed back to the queue',
      )
      handBack.push(notification.id)
    }
  }

  if (handBack.length > 0) await releaseClaims(db, handBack)
  result.released = handBack.length
  if (result.claimed > 0) logger?.info({ ...result }, 'notifications sent at once')
  return result
}

async function sendClaimed(deps: WorkerDeps, due: DueNotification[], pacingMs: number): Promise<WorkerResult> {
  const { db } = deps
  const result: WorkerResult = { claimed: due.length, sent: 0, failed: 0, fellBackToSms: 0 }

  for (const [index, notification] of due.entries()) {
    // Between sends, never before the first: an empty or single-item queue should not wait.
    if (index > 0 && pacingMs > 0) await sleep(pacingMs)
    if (deps.signal?.aborted) {
      const left = due.slice(index).map((n) => n.id)
      await releaseClaims(db, left)
      result.released = left.length
      break
    }

    try {
      if (await cancelIfOutdated(deps, notification)) {
        result.outdated = (result.outdated ?? 0) + 1
        continue
      }
      const providerRef = await deliver(deps, notification)
      await markSent(db, notification.id, providerRef)
      result.sent += 1
    } catch (err) {
      const handled = await handleFailure(deps, notification, err)
      if (handled.fellBack) result.fellBackToSms += 1
      result.failed += 1
    }
  }

  return result
}

/**
 * Records a failure and, where §15 allows it, queues the SMS fallback.
 *
 * The fallback is queued rather than sent inline. Sending it here would mean two provider calls
 * in one iteration, ignoring the pacing that exists to keep the WhatsApp line alive, and a crash
 * between the two would lose the fallback entirely. Queued, it is a row the next run picks up —
 * and §15 point 3's guarantee is that the client eventually gets one message, not that it arrives
 * in the same second.
 */
async function handleFailure(
  deps: WorkerDeps,
  notification: DueNotification,
  err: unknown,
): Promise<{ fellBack: boolean }> {
  const { db, logger } = deps
  const messagingError = err instanceof MessagingError ? err : undefined
  const reason = err instanceof Error ? err.message : String(err)

  await markFailed(db, notification.id, reason)

  // Only a WhatsApp failure can fall back, and only when the template and the recipient both
  // allow it. isTemplateKey guards a row whose template was removed from the matrix since it was
  // queued: without it, routeFor would read undefined and the worker would crash on a stale row.
  if (notification.channel !== 'whatsapp' || !messagingError?.fallbackEligible) {
    logger?.warn(
      { id: notification.id, channel: notification.channel, providerCode: messagingError?.providerCode, reason },
      'notification failed with no fallback',
    )
    return { fellBack: false }
  }

  if (!isTemplateKey(notification.template_key)) {
    logger?.error({ id: notification.id, templateKey: notification.template_key }, 'queued template is no longer in the matrix')
    return { fellBack: false }
  }

  const route = routeFor(notification.template_key)
  const preferences = await loadPreferences(db, notification.recipient_user_id)
  if (!deps.sms) {
    // SMS off: the failure would have fallen back; say so, or the log shows nothing for a message
    // nobody received.
    logger?.warn({ id: notification.id, providerCode: messagingError.providerCode }, 'WhatsApp failed and SMS is off: no fallback')
    return { fellBack: false }
  }
  if (!fallbackAllowed(route, preferences)) return { fellBack: false }

  const fallbackId = await enqueueFallback(
    db,
    {
      id: notification.id,
      idempotency_key: notification.idempotency_key,
      template_key: notification.template_key,
      locale: notification.locale,
      payload: notification.payload ?? {},
    },
    {
      // Same MSISDN: the WhatsApp row already holds the recipient's number, and §15's fallback is
      // the same message to the same person by another route.
      toAddress: notification.to_address,
      recipientUserId: notification.recipient_user_id,
      appointmentId: notification.appointment_id,
      businessId: notification.business_id,
    },
  )

  // Never surfaced to a user: §15 point 3 requires a WhatsApp failure to produce no visible
  // error. Logged without the payload, which can carry a verification code.
  logger?.warn(
    { id: notification.id, fallbackId, providerCode: messagingError.providerCode },
    'WhatsApp delivery failed, SMS fallback queued',
  )

  return { fellBack: fallbackId !== null }
}
