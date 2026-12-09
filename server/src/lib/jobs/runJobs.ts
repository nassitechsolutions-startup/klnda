import type { Queryable } from '../../db.js'
import { IN_APP_RETENTION_DAYS } from '../notifications/inApp.js'
import type { KycDocumentStore } from '../kycDocuments.js'
import { cancelForAppointment, enqueue } from '../notifications/queue.js'
import { RELEVANT_WHILE } from '../notifications/relevance.js'
import {
  completionCutoff,
  cutIsDue,
  KYC_ORPHAN_GRACE_HOURS,
  KYC_PURGE_BATCH_SIZE,
  KYC_RETENTION_DAYS,
  ONBOARDING_DRAFT_TTL_DAYS,
  REMINDER_OFFSETS,
  reminderInstant,
  reminderIsStillUseful,
  reminderLogicalKey,
  trialWarningDueDays,
  trialWarningLogicalKey,
} from './schedule.js'

/**
 * The time-triggered work of the spec, as one-off functions.
 *
 * Each is idempotent and safe to run on any schedule: they select what is due, act on it, and
 * leave nothing that a second run would redo. That is deliberate — they are meant to run as
 * one-off processes in the same codebase and environment as the app (Twelve-Factor, factor 12),
 * so whatever invokes them may retry, overlap or fire late.
 *
 * Nothing here sends a message. Everything goes through the queue, so the sending path, its
 * idempotency and its WhatsApp-to-SMS fallback stay in one place.
 */

/**
 * Phone number for a business-facing message.
 *
 * Prefers the owner's own number when it is known, and falls back to the line the business
 * declared at onboarding, which is NOT NULL. A professional who signed up with Google and has not
 * completed the phone step has no personal number on file, and §15 addresses these messages to the
 * business rather than to the person — so the business line is the right fallback, not a reason to
 * drop the SMS entirely.
 */
/**
 * A slot as a person reads it, in the business's own timezone.
 *
 * Same reasoning as lib/notifications/appointmentNotices.ts: `starts_at` is an instant, and
 * rendering it anywhere but the business's zone misstates the time to the client.
 */
function formatInBusinessTimezone(at: Date, timezone: string, locale: string): string {
  const tag = locale === 'en' ? 'en-GB' : 'fr-FR'
  return new Intl.DateTimeFormat(tag, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timezone,
  }).format(at)
}

const OWNER_PHONE_SQL = 'COALESCE(u.phone_e164, b.phone_e164)'

export interface JobResult {
  name: string
  processed: number
}

/**
 * §7.8: `CONFIRME` with `ends_at` more than fifteen minutes ago and no no-show mark becomes
 * `TERMINE`, with `completed_at = ends_at`.
 *
 * `completed_at` is the appointment's own end, not the moment the job ran. A job that fires late,
 * or catches up after an outage, must not record that an appointment finished at 3am.
 */
export async function completePastAppointments(db: Queryable, now = new Date()): Promise<JobResult> {
  const result = await db.query(
    `UPDATE appointments
        SET status = 'TERMINE', completed_at = ends_at, updated_at = now()
      WHERE status = 'CONFIRME'
        AND ends_at < $1
        AND no_show_at IS NULL`,
    [completionCutoff(now)],
  )
  return { name: 'completePastAppointments', processed: result.rowCount ?? 0 }
}

interface ReminderCandidate {
  id: string
  public_ref: string
  starts_at: Date
  client_user_id: string
  business_id: string
  client_phone_snapshot: string
  client_name_snapshot: string
  service_name_snapshot: string
  client_email: string | null
  locale: string
  business_name: string
  business_address: string
  business_area: string
  business_city: string
  business_timezone: string
}

/**
 * Queues the J-1 and H-2 reminders for confirmed appointments (§15).
 *
 * Only `CONFIRME`: §15 is explicit that reminders are not sent for an appointment that is
 * cancelled, declined, finished or a no-show, and `EN_ATTENTE` has not been agreed to yet.
 *
 * The scheduled instant comes from the appointment, so a rescheduled appointment carries its
 * reminders with it. Re-running this after a reschedule queues the new instants, and the stale
 * rows are cancelled by cancelAppointmentReminders when the status moves.
 */
export async function queueAppointmentReminders(db: Queryable, now = new Date()): Promise<JobResult> {
  // A horizon slightly beyond the longest offset: anything further out will be picked up by a
  // later run, and a narrow window keeps the query cheap as the table grows.
  const horizon = new Date(now.getTime() + 25 * 3_600_000)

  const candidates = await db.query<ReminderCandidate>(
    `SELECT a.id, a.public_ref, a.starts_at, a.client_user_id, a.business_id,
            a.client_phone_snapshot, a.client_name_snapshot, a.service_name_snapshot,
            u.email AS client_email, u.locale,
            b.legal_name AS business_name, b.address AS business_address, b.area AS business_area,
            b.city AS business_city, b.timezone AS business_timezone
       FROM appointments a
       JOIN users u ON u.id = a.client_user_id
       JOIN businesses b ON b.id = a.business_id
      WHERE a.status = 'CONFIRME'
        AND a.starts_at > $1
        AND a.starts_at <= $2`,
    [now, horizon],
  )

  let processed = 0
  for (const appointment of candidates.rows) {
    for (const offset of REMINDER_OFFSETS) {
      // An appointment booked for tomorrow afternoon has already missed its own J-1 reminder.
      // Queuing it anyway would fire immediately, telling the client their appointment is
      // tomorrow moments after they booked it.
      if (!reminderIsStillUseful(appointment.starts_at, offset.hoursBefore, now)) continue

      const queued = await enqueue(db, {
        templateKey: offset.templateKey,
        logicalKey: reminderLogicalKey(appointment.id, offset.templateKey),
        recipientUserId: appointment.client_user_id,
        addresses: { whatsapp: appointment.client_phone_snapshot, sms: appointment.client_phone_snapshot },
        locale: appointment.locale === 'en' ? 'en' : 'fr',
        appointmentId: appointment.id,
        businessId: appointment.business_id,
        scheduledFor: reminderInstant(appointment.starts_at, offset.hoursBefore),
        // §15 asks the H-2 reminder to carry the time, the service and the business. The notice
        // was queued with an empty payload, so a template rendering it had nothing to say beyond
        // "you have an appointment" — the one piece of information the client already has.
        payload: {
          clientName: appointment.client_name_snapshot,
          businessName: appointment.business_name,
          businessAddress: [appointment.business_address, appointment.business_area, appointment.business_city]
            .filter(Boolean)
            .join(', '),
          serviceName: appointment.service_name_snapshot,
          slot: formatInBusinessTimezone(appointment.starts_at, appointment.business_timezone, appointment.locale),
          publicRef: appointment.public_ref,
        },
      })
      processed += queued.length
    }
  }

  return { name: 'queueAppointmentReminders', processed }
}

/**
 * Cancels queued reminders for appointments that are no longer going to happen (§15).
 *
 * Covers the case the mutation routes cannot: a status that changed before this job ever ran, or
 * an appointment whose cancellation raced a reminder being queued. The routes should also cancel
 * at the moment they change a status, which is faster; this is the safety net, and it is cheap
 * because it only looks at rows still queued.
 */
export async function cancelStaleReminders(db: Queryable): Promise<JobResult> {
  const result = await db.query(
    `UPDATE notifications n
        SET status = 'cancelled'
      WHERE n.status = 'queued'
        AND n.template_key IN ('appt_reminder_24h', 'appt_reminder_h2')
        AND EXISTS (
          SELECT 1 FROM appointments a
           WHERE a.id = n.appointment_id
             AND a.status::text <> ALL($1::text[])
        )`,
    // The same table the worker checks before a send (notifications/relevance.ts).
    [RELEVANT_WHILE.appt_reminder_24h],
  )
  return { name: 'cancelStaleReminders', processed: result.rowCount ?? 0 }
}

interface TrialCandidate {
  id: string
  business_id: string
  trial_ends_at: Date
  owner_user_id: string
  owner_phone: string | null
  owner_email: string
  locale: string
}

/** §10.2: warn a business three days and one day before its trial ends. */
export async function queueTrialEndingWarnings(db: Queryable, now = new Date()): Promise<JobResult> {
  const candidates = await db.query<TrialCandidate>(
    `SELECT s.id, s.business_id, s.trial_ends_at, b.owner_user_id,
            ${OWNER_PHONE_SQL} AS owner_phone, u.email AS owner_email, u.locale
       FROM subscriptions s
       JOIN businesses b ON b.id = s.business_id
       JOIN users u ON u.id = b.owner_user_id
      WHERE s.status = 'ESSAI'
        AND s.trial_ends_at IS NOT NULL
        AND s.trial_ends_at > $1
        AND b.deleted_at IS NULL
        AND b.banned_at IS NULL`,
    [now],
  )

  let processed = 0
  for (const subscription of candidates.rows) {
    const daysBefore = trialWarningDueDays(subscription.trial_ends_at, now)
    if (daysBefore === null) continue

    const queued = await enqueue(db, {
      templateKey: 'sub_trial_ending',
      logicalKey: trialWarningLogicalKey(subscription.id, daysBefore),
      recipientUserId: subscription.owner_user_id,
      addresses: {
        ...(subscription.owner_phone ? { whatsapp: subscription.owner_phone, sms: subscription.owner_phone } : {}),
        email: subscription.owner_email,
      },
      locale: subscription.locale === 'en' ? 'en' : 'fr',
      businessId: subscription.business_id,
      payload: { daysBefore },
    })
    processed += queued.length
  }

  return { name: 'queueTrialEndingWarnings', processed }
}

/**
 * §10.2: a trial that ran out without a subscription becomes `EXPIRE`.
 *
 * "Les RDV déjà pris subsistent" — the appointments are untouched. Only the subscription status
 * moves, which is what stops the public page taking new bookings (§9.7).
 */
export async function expireFinishedTrials(db: Queryable, now = new Date()): Promise<JobResult> {
  const result = await db.query(
    `UPDATE subscriptions
        SET status = 'EXPIRE', updated_at = now()
      WHERE status = 'ESSAI'
        AND trial_ends_at IS NOT NULL
        AND trial_ends_at <= $1`,
    [now],
  )
  return { name: 'expireFinishedTrials', processed: result.rowCount ?? 0 }
}

interface CutCandidate {
  amount_xaf: number
  id: string
  business_id: string
  past_due_since: Date
  owner_user_id: string
  owner_phone: string | null
  owner_email: string
  locale: string
}

/**
 * §10.5: cut access seven days after a subscription went unpaid, if nothing was paid.
 *
 * Journalled as `cut_access` by the `system` actor, as that section requires. `actor_user_id` is
 * NOT NULL in `moderation_log`, so a system action has no actor to name — the entry records the
 * subscription and the reason instead, and the absence of a human actor is itself the signal that
 * it was automatic.
 */
export async function cutUnpaidSubscriptions(db: Queryable, now = new Date()): Promise<JobResult> {
  const candidates = await db.query<CutCandidate>(
    `SELECT s.id, s.business_id, s.past_due_since, s.amount_xaf, b.owner_user_id,
            ${OWNER_PHONE_SQL} AS owner_phone, u.email AS owner_email, u.locale
       FROM subscriptions s
       JOIN businesses b ON b.id = s.business_id
       JOIN users u ON u.id = b.owner_user_id
      WHERE s.status = 'IMPAYE'
        AND s.past_due_since IS NOT NULL
        AND b.deleted_at IS NULL
        AND b.banned_at IS NULL`,
  )

  let processed = 0
  for (const subscription of candidates.rows) {
    if (!cutIsDue(subscription.past_due_since, now)) continue

    await db.query("UPDATE subscriptions SET status = 'COUPE', updated_at = now() WHERE id = $1 AND status = 'IMPAYE'", [
      subscription.id,
    ])

    await enqueue(db, {
      templateKey: 'sub_access_cut',
      logicalKey: `sub:${subscription.id}:access_cut`,
      recipientUserId: subscription.owner_user_id,
      addresses: {
        ...(subscription.owner_phone ? { whatsapp: subscription.owner_phone, sms: subscription.owner_phone } : {}),
        email: subscription.owner_email,
      },
      locale: subscription.locale === 'en' ? 'en' : 'fr',
      businessId: subscription.business_id,
      payload: { amountXaf: subscription.amount_xaf },
    })

    processed += 1
  }

  return { name: 'cutUnpaidSubscriptions', processed }
}

/** The bell keeps three months: past that, a notification is history nobody reads (ASVS V14). */
export async function purgeOldInAppNotifications(db: Queryable, now = new Date()): Promise<JobResult> {
  const cutoff = new Date(now.getTime() - IN_APP_RETENTION_DAYS * 86_400_000)
  const result = await db.query('DELETE FROM in_app_notifications WHERE created_at < $1', [cutoff.toISOString()])
  return { name: 'purgeOldInAppNotifications', processed: result.rowCount ?? 0 }
}

/**
 * Deletes onboarding drafts untouched for ONBOARDING_DRAFT_TTL_DAYS.
 *
 * A draft carries the two KYC documents inline (§9.0 step 2), so an abandoned signup holds about
 * 14 MB of someone's legal paperwork. Nothing else ever removes it: /submit clears the draft it
 * used, but a signup that stops at step 2 leaves the row behind forever.
 *
 * The cutoff is computed from `now` rather than written as an interval in SQL, so a test can move
 * time instead of waiting a month.
 */
export async function purgeStaleOnboardingDrafts(db: Queryable, now = new Date()): Promise<JobResult> {
  const cutoff = new Date(now.getTime() - ONBOARDING_DRAFT_TTL_DAYS * 86_400_000)
  const result = await db.query('DELETE FROM onboarding_drafts WHERE updated_at < $1', [cutoff.toISOString()])
  return { name: 'purgeStaleOnboardingDrafts', processed: result.rowCount ?? 0 }
}

interface OverdueCandidate {
  id: string
  business_id: string
  amount_xaf: number
  period_end: Date
  owner_user_id: string
  owner_phone: string | null
  owner_email: string
  locale: string
  notify: boolean
}

/**
 * §10.5: a subscription whose paid period has run out is in arrears, whether or not anything was
 * ever charged.
 *
 * The two-strikes rule only fires when a business *attempts* to pay and the debit fails twice. A
 * business that simply stops paying attempts nothing, so nothing was ever counted and the
 * subscription stayed ACTIF — with full access, write access and search prominence — for as long
 * as it liked. This is the transition that was missing; `sub_status_idx ON subscriptions (status,
 * next_due_on)` in §5 is the index that was already there waiting for it.
 *
 * `past_due_since` is stamped with the end of the period that was paid for, never with `now`. The
 * seven days before the cut run from the moment the entitlement actually lapsed, so a job that
 * runs late cuts on the right day instead of handing out a fresh week; and because
 * lib/entitlement.ts measures ACTIF's grace from the same instant, the answer to "does this
 * business have access" does not change at the moment this job runs. The status becomes true
 * without the access moving.
 *
 * No collection is initiated — §17 #43 is explicit that a new attempt comes from the business or
 * from an admin, never from a silent loop. This records the arrears and lets the existing relance
 * and the automatic cut take it from there.
 */
export async function markOverdueSubscriptionsUnpaid(db: Queryable, now = new Date()): Promise<JobResult> {
  const candidates = await db.query<OverdueCandidate>(
    `WITH overdue AS (
       UPDATE subscriptions
          SET status = 'IMPAYE',
              -- AT TIME ZONE 'UTC' before the cast, not a bare ::date: casting a timestamptz to a
              -- date resolves it in the database session's timezone, so the arrears would land a
              -- day early or late depending on where the session happened to be configured, and
              -- the cut is counted in whole days from this stamp. Everything else here dates in
              -- UTC (applyPaymentFailure writes toISOString().slice(0, 10)); this matches.
              past_due_since = COALESCE(past_due_since, (current_period_end AT TIME ZONE 'UTC')::date),
              updated_at = now()
        WHERE status = 'ACTIF'
          AND current_period_end IS NOT NULL
          AND current_period_end <= $1
        RETURNING id, business_id, amount_xaf, current_period_end AS period_end
     )
     SELECT o.id, o.business_id, o.amount_xaf, o.period_end, b.owner_user_id,
            ${OWNER_PHONE_SQL} AS owner_phone, u.email AS owner_email, u.locale,
            (b.deleted_at IS NULL AND b.banned_at IS NULL) AS notify
       FROM overdue o
       JOIN businesses b ON b.id = o.business_id
       JOIN users u ON u.id = b.owner_user_id`,
    [now],
  )

  for (const subscription of candidates.rows) {
    // Deleted and banned businesses are still marked — the status has to be true either way — but
    // nobody is written to. Filtered here rather than in the query so the count below reports what
    // the job actually did, not how many owners were reachable.
    if (!subscription.notify) continue

    /**
     * `sub_payment_failed` would be a lie here: nothing was charged and nothing failed. The
     * past-due wording is the one that matches what happened — the subscription is unpaid and
     * access is cut in seven days — and it is what §10.5's own client message describes.
     *
     * Keyed by the period so a business that lapses, pays, and lapses again next period is told
     * twice, while a job that runs every quarter of an hour tells it once.
     */
    await enqueue(db, {
      templateKey: 'sub_past_due_reminder',
      logicalKey: `sub:${subscription.id}:past_due:${subscription.period_end.toISOString().slice(0, 10)}`,
      recipientUserId: subscription.owner_user_id,
      addresses: {
        ...(subscription.owner_phone ? { whatsapp: subscription.owner_phone, sms: subscription.owner_phone } : {}),
        email: subscription.owner_email,
      },
      locale: subscription.locale === 'en' ? 'en' : 'fr',
      businessId: subscription.business_id,
      payload: { amountXaf: subscription.amount_xaf },
    })
  }

  return { name: 'markOverdueSubscriptionsUnpaid', processed: candidates.rowCount ?? 0 }
}

/**
 * §10.6: a cancelled subscription keeps full access until the end of the period already paid for,
 * and limited visibility afterwards.
 *
 * Nothing moved it after that date, so RESILIE was a terminal state that kept its access forever.
 * EXPIRE is where a subscription that has simply run out belongs — the same state an unconverted
 * trial lands in.
 *
 * No notice: §10.6 told the business this exact date at the moment it cancelled, and the spec
 * defines no message for the day it arrives. Reactivation stays available, which is why
 * `previous_plan` is left alone.
 */
export async function expireCancelledSubscriptions(db: Queryable, now = new Date()): Promise<JobResult> {
  const result = await db.query(
    `UPDATE subscriptions
        SET status = 'EXPIRE', updated_at = now()
      WHERE status = 'RESILIE'
        AND access_ends_at IS NOT NULL
        AND access_ends_at <= $1`,
    [now],
  )
  return { name: 'expireCancelledSubscriptions', processed: result.rowCount ?? 0 }
}

/**
 * Deletes the KYC documents nothing needs any more, a year after they stopped being needed
 * (KYC_RETENTION_DAYS): a rejected dossier never sent again, a document replaced by a newer one, a
 * closed business.
 *
 * The stored file goes first, then its row. If the file cannot be deleted the row stays, so the
 * next run tries again; if the row cannot be deleted after the file went, the next run deletes the
 * file again, which the bucket treats as done. Either way nothing is left that no run would reach.
 */
export async function purgeExpiredKycDocuments(db: Queryable, store: KycDocumentStore, now = new Date()): Promise<JobResult> {
  const cutoff = new Date(now.getTime() - KYC_RETENTION_DAYS * 86_400_000)
  const expired = await db.query<{ id: string; file_url: string }>(
    `SELECT d.id, d.file_url
       FROM kyc_documents d
       JOIN businesses b ON b.id = d.business_id
      WHERE (d.superseded_at IS NOT NULL AND d.superseded_at < $1)
         OR (b.deleted_at IS NOT NULL AND b.deleted_at < $1)
         OR (b.kyc_status = 'REJETE' AND b.kyc_reviewed_at < $1)
      LIMIT $2`,
    [cutoff.toISOString(), KYC_PURGE_BATCH_SIZE],
  )

  let processed = 0
  for (const document of expired.rows) {
    await store.remove(document.file_url)
    await db.query('DELETE FROM kyc_documents WHERE id = $1', [document.id])
    processed += 1
  }
  return { name: 'purgeExpiredKycDocuments', processed }
}

/**
 * Deletes stored KYC files that no row points at, once they are KYC_ORPHAN_GRACE_HOURS old.
 *
 * Every path that removes a row also removes its file, so in the normal course there is nothing to
 * find. This catches what a normal course cannot: an upload that reached the bucket after its
 * request had already given up, a clean-up that failed, a row removed by a cascade. Without it such
 * a file would hold someone's identity papers with no rule ever reaching it.
 */
export async function purgeOrphanKycDocuments(db: Queryable, store: KycDocumentStore, now = new Date()): Promise<JobResult> {
  const graceCutoff = now.getTime() - KYC_ORPHAN_GRACE_HOURS * 3_600_000
  const candidates = (await store.listStored()).filter((stored) => stored.storedAt.getTime() < graceCutoff)
  if (candidates.length === 0) return { name: 'purgeOrphanKycDocuments', processed: 0 }

  const referenced = await db.query<{ file_url: string }>('SELECT file_url FROM kyc_documents WHERE file_url = ANY($1)', [
    candidates.map((candidate) => candidate.reference),
  ])
  const stillReferenced = new Set(referenced.rows.map((row) => row.file_url))

  let processed = 0
  for (const candidate of candidates) {
    if (stillReferenced.has(candidate.reference)) continue
    await store.remove(candidate.reference)
    processed += 1
  }
  return { name: 'purgeOrphanKycDocuments', processed }
}

/**
 * Everything that runs on a schedule, in dependency order.
 *
 * Completion before reminder cancellation, so an appointment that just became TERMINE has its
 * pending reminders cleared in the same pass rather than a quarter of an hour later. Trial expiry
 * after the warnings, so a trial ending today still gets its last warning before the status moves.
 *
 * None of these grant or withhold access on their own — lib/entitlement.ts reads the dates for
 * that. They exist so the status an admin, a banner or a §15 notice reads is true.
 */
/**
 * §9.4 / §9.5 point 4: a timed suspension ends when `suspended_until` is reached.
 *
 * Access already reads the date (lib/suspension.ts), so this grants nothing; it makes the stored
 * status true for the admin lists and the moderation search. A business returns to VALIDE, the
 * only state a suspension can be placed on; a client returns to active. "Jusqu'à révision"
 * (NULL `suspended_until`) is left to an admin.
 *
 * Not written to `moderation_log`: its `actor_user_id` is NOT NULL and there is no human actor.
 * The suspension's own entry already records its duration, which is what explains the end.
 */
export async function liftExpiredSuspensions(db: Queryable, now = new Date()): Promise<JobResult> {
  const businesses = await db.query(
    `UPDATE businesses SET kyc_status = 'VALIDE', kyc_reason = NULL, suspended_until = NULL, updated_at = now()
      WHERE kyc_status = 'SUSPENDU' AND suspended_until IS NOT NULL AND suspended_until <= $1`,
    [now],
  )
  const clients = await db.query(
    `UPDATE users SET status = 'active', suspended_reason = NULL, suspended_until = NULL, updated_at = now()
      WHERE status = 'suspended' AND suspended_until IS NOT NULL AND suspended_until <= $1`,
    [now],
  )
  return { name: 'liftExpiredSuspensions', processed: (businesses.rowCount ?? 0) + (clients.rowCount ?? 0) }
}

export async function runScheduledJobs(db: Queryable, kycDocumentStore: KycDocumentStore, now = new Date()): Promise<JobResult[]> {
  return [
    await completePastAppointments(db, now),
    await cancelStaleReminders(db),
    await queueAppointmentReminders(db, now),
    await queueTrialEndingWarnings(db, now),
    await expireFinishedTrials(db, now),
    // Arrears before the cut, so a subscription that lapsed more than seven days ago is marked
    // and cut in the same pass rather than waiting for the next one.
    await markOverdueSubscriptionsUnpaid(db, now),
    await cutUnpaidSubscriptions(db, now),
    await expireCancelledSubscriptions(db, now),
    await liftExpiredSuspensions(db, now),
    await purgeStaleOnboardingDrafts(db, now),
    await purgeOldInAppNotifications(db, now),
    // Expired documents before orphans: the first deletes rows and their files together, so the
    // sweep then only sees what genuinely has no row.
    await purgeExpiredKycDocuments(db, kycDocumentStore, now),
    await purgeOrphanKycDocuments(db, kycDocumentStore, now),
  ]
}

/** Also exported so cancellation can be called from a route the moment a status changes. */
export { cancelForAppointment }
