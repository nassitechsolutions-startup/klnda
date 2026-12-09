import { describe, expect, it } from 'vitest'
import {
  cancelStaleReminders,
  completePastAppointments,
  cutUnpaidSubscriptions,
  expireCancelledSubscriptions,
  expireFinishedTrials,
  markOverdueSubscriptionsUnpaid,
  queueAppointmentReminders,
  purgeStaleOnboardingDrafts,
  queueTrialEndingWarnings,
  runScheduledJobs,
} from '../../../src/lib/jobs/runJobs.js'
import { ONBOARDING_DRAFT_TTL_DAYS } from '../../../src/lib/jobs/schedule.js'
import { InlineKycDocumentStore } from '../../../src/lib/kycDocuments.js'
import { createBusinessOwnerSession, createTestBusiness, createVerifiedClientSession, unique } from '../../helpers/fixtures.js'
import { buildTestApp } from '../../helpers/testApp.js'
import { testDb } from '../../helpers/testDb.js'

async function anAppointment(params: { status?: string; startsInHours?: number; endsInHours?: number } = {}) {
  const { app } = buildTestApp()
  const business = await createTestBusiness({ kycStatus: 'VALIDE' })
  const client = await createVerifiedClientSession(app)
  const startsAt = new Date(Date.now() + (params.startsInHours ?? 48) * 3_600_000)
  const endsAt = new Date(startsAt.getTime() + (params.endsInHours === undefined ? 0.5 : params.endsInHours) * 3_600_000)

  const result = await testDb().query<{ id: string }>(
    `INSERT INTO appointments (
       public_ref, business_id, client_user_id, service_id, service_name_snapshot,
       duration_minutes, price_xaf, buffer_minutes, client_name_snapshot, client_phone_snapshot,
       status, starts_at, ends_at
     )
     VALUES ($1, $2, $3, $4, 'Coupe', 30, 5000, 10, 'Client Test', '+237655001001', $5, $6, $7)
     RETURNING id`,
    [`KLN-${unique()}`, business.businessId, client.id, business.serviceId, params.status ?? 'CONFIRME', startsAt, endsAt],
  )
  return { appointmentId: result.rows[0]!.id, businessId: business.businessId, clientId: client.id }
}

async function statusOf(appointmentId: string) {
  const row = await testDb().query<{ status: string; completed_at: Date | null; ends_at: Date }>(
    'SELECT status, completed_at, ends_at FROM appointments WHERE id = $1',
    [appointmentId],
  )
  return row.rows[0]!
}

async function notificationsFor(appointmentId: string) {
  return (
    await testDb().query<{ template_key: string; channel: string; status: string; scheduled_for: Date }>(
      'SELECT template_key, channel, status, scheduled_for FROM notifications WHERE appointment_id = $1 ORDER BY template_key',
      [appointmentId],
    )
  ).rows
}

describe('completePastAppointments (§7.8)', () => {
  it('finishes a confirmed appointment that ended more than the grace period ago', async () => {
    const { appointmentId } = await anAppointment({ startsInHours: -3, endsInHours: 0.5 })

    const result = await completePastAppointments(testDb())

    expect(result.processed).toBeGreaterThanOrEqual(1)
    const after = await statusOf(appointmentId)
    expect(after.status).toBe('TERMINE')
    // completed_at is the appointment's own end, not the moment the job ran: a job that catches
    // up after an outage must not record that an appointment finished at 3am.
    expect(after.completed_at?.getTime()).toBe(after.ends_at.getTime())
  })

  // The grace period of §7.8: an appointment ending at 17:00 must not flip at 17:00:01, while
  // the business may still be finishing up and could still mark a no-show.
  it('leaves one that only just ended', async () => {
    const { appointmentId } = await anAppointment({ startsInHours: -0.2, endsInHours: 0.1 })

    await completePastAppointments(testDb())

    expect((await statusOf(appointmentId)).status).toBe('CONFIRME')
  })

  it('leaves a no-show alone', async () => {
    const { appointmentId } = await anAppointment({ startsInHours: -5, endsInHours: 0.5 })
    await testDb().query('UPDATE appointments SET no_show_at = now() WHERE id = $1', [appointmentId])

    await completePastAppointments(testDb())

    expect((await statusOf(appointmentId)).status).toBe('CONFIRME')
  })

  it.each(['EN_ATTENTE', 'ANNULE', 'REFUSE'])('leaves a %s appointment alone', async (status) => {
    const { appointmentId } = await anAppointment({ status, startsInHours: -5, endsInHours: 0.5 })

    await completePastAppointments(testDb())

    expect((await statusOf(appointmentId)).status).toBe(status)
  })
})

describe('queueAppointmentReminders (§15)', () => {
  it('queues both reminders for a confirmed appointment far enough ahead', async () => {
    const { appointmentId } = await anAppointment({ startsInHours: 24.5 })

    await queueAppointmentReminders(testDb())

    const queued = await notificationsFor(appointmentId)
    expect(queued.map((n) => n.template_key)).toEqual(['appt_reminder_24h', 'appt_reminder_h2'])
    // WhatsApp only: the SMS counterpart is the worker's job on failure (§15 point 3).
    expect(queued.every((n) => n.channel === 'whatsapp')).toBe(true)
  })

  it('schedules each reminder at its own offset before the appointment', async () => {
    const { appointmentId } = await anAppointment({ startsInHours: 24.5 })
    await queueAppointmentReminders(testDb())

    const queued = await notificationsFor(appointmentId)
    const starts = (await statusOf(appointmentId)).ends_at.getTime() - 1_800_000
    const h24 = queued.find((n) => n.template_key === 'appt_reminder_24h')!
    const h2 = queued.find((n) => n.template_key === 'appt_reminder_h2')!

    expect(Math.round((starts - h24.scheduled_for.getTime()) / 3_600_000)).toBe(24)
    expect(Math.round((starts - h2.scheduled_for.getTime()) / 3_600_000)).toBe(2)
  })

  // An appointment booked for tomorrow morning has already missed its own J-1 reminder, and
  // queuing it would fire immediately.
  it('queues only the reminder whose moment is still ahead', async () => {
    const { appointmentId } = await anAppointment({ startsInHours: 6 })

    await queueAppointmentReminders(testDb())

    expect((await notificationsFor(appointmentId)).map((n) => n.template_key)).toEqual(['appt_reminder_h2'])
  })

  // §15: reminders are not sent for an appointment that is cancelled, declined, finished or a
  // no-show, and EN_ATTENTE has not been agreed to yet.
  it.each(['EN_ATTENTE', 'MODIFIE', 'ANNULE', 'REFUSE'])('queues nothing for a %s appointment', async (status) => {
    const { appointmentId } = await anAppointment({ status, startsInHours: 24.5 })

    await queueAppointmentReminders(testDb())

    expect(await notificationsFor(appointmentId)).toHaveLength(0)
  })

  // §15: "jamais deux envois pour le même idempotency_key". The job is safe to run on any
  // schedule, including overlapping runs.
  it('queues nothing extra on a second run', async () => {
    const { appointmentId } = await anAppointment({ startsInHours: 24.5 })

    await queueAppointmentReminders(testDb())
    const second = await queueAppointmentReminders(testDb())

    expect(second.processed).toBe(0)
    expect(await notificationsFor(appointmentId)).toHaveLength(2)
  })
})

describe('cancelStaleReminders (§15)', () => {
  // MODIFIE: the business proposed another slot, and a reminder of the old one names the wrong time.
  it.each(['ANNULE', 'REFUSE', 'TERMINE', 'NO_SHOW', 'MODIFIE'])('cancels the reminders of a %s appointment', async (status) => {
    const { appointmentId } = await anAppointment({ startsInHours: 24.5 })
    await queueAppointmentReminders(testDb())
    await testDb().query('UPDATE appointments SET status = $2::appointment_status WHERE id = $1', [appointmentId, status])

    await cancelStaleReminders(testDb())

    expect((await notificationsFor(appointmentId)).every((n) => n.status === 'cancelled')).toBe(true)
  })

  it('leaves the reminders of a still-confirmed appointment queued', async () => {
    const { appointmentId } = await anAppointment({ startsInHours: 24.5 })
    await queueAppointmentReminders(testDb())

    await cancelStaleReminders(testDb())

    expect((await notificationsFor(appointmentId)).every((n) => n.status === 'queued')).toBe(true)
  })
})

describe('trial jobs (§10.2)', () => {
  async function aTrial(endsInDays: number) {
    const business = await createTestBusiness({ kycStatus: 'VALIDE', subscriptionStatus: 'ESSAI' })
    const endsAt = new Date(Date.now() + endsInDays * 86_400_000 + 3_600_000)
    await testDb().query('UPDATE subscriptions SET trial_ends_at = $2 WHERE business_id = $1', [business.businessId, endsAt])
    const row = await testDb().query<{ id: string }>('SELECT id FROM subscriptions WHERE business_id = $1', [business.businessId])
    return { ...business, subscriptionId: row.rows[0]!.id }
  }

  async function warningsFor(businessId: string) {
    return (
      await testDb().query<{ template_key: string; channel: string }>(
        "SELECT template_key, channel FROM notifications WHERE business_id = $1 AND template_key = 'sub_trial_ending'",
        [businessId],
      )
    ).rows
  }

  it.each([3, 1])('warns %i days before the trial ends, by WhatsApp and e-mail', async (days) => {
    const trial = await aTrial(days)

    await queueTrialEndingWarnings(testDb())

    expect((await warningsFor(trial.businessId)).map((n) => n.channel).sort()).toEqual(['email', 'whatsapp'])
  })

  it.each([5, 2])('warns nothing %i days before the end', async (days) => {
    const trial = await aTrial(days)

    await queueTrialEndingWarnings(testDb())

    expect(await warningsFor(trial.businessId)).toHaveLength(0)
  })

  it('does not warn twice on repeated runs', async () => {
    const trial = await aTrial(3)

    await queueTrialEndingWarnings(testDb())
    await queueTrialEndingWarnings(testDb())

    expect(await warningsFor(trial.businessId)).toHaveLength(2)
  })

  it('expires a trial that has run out', async () => {
    const trial = await aTrial(-1)

    await expireFinishedTrials(testDb())

    const row = await testDb().query<{ status: string }>('SELECT status FROM subscriptions WHERE id = $1', [trial.subscriptionId])
    expect(row.rows[0]?.status).toBe('EXPIRE')
  })

  // §10.2: "Les RDV déjà pris subsistent." Only the subscription status moves.
  it('leaves existing appointments untouched when a trial expires', async () => {
    const trial = await aTrial(-1)
    const { app } = buildTestApp()
    const client = await createVerifiedClientSession(app)
    const startsAt = new Date(Date.now() + 48 * 3_600_000)
    const appointment = await testDb().query<{ id: string }>(
      `INSERT INTO appointments (
         public_ref, business_id, client_user_id, service_id, service_name_snapshot,
         duration_minutes, price_xaf, buffer_minutes, client_name_snapshot, client_phone_snapshot,
         status, starts_at, ends_at
       )
       VALUES ($1, $2, $3, $4, 'Coupe', 30, 5000, 10, 'C', '+237655001001', 'CONFIRME', $5, $6)
       RETURNING id`,
      [`KLN-${unique()}`, trial.businessId, client.id, trial.serviceId, startsAt, new Date(startsAt.getTime() + 1_800_000)],
    )

    await expireFinishedTrials(testDb())

    expect((await statusOf(appointment.rows[0]!.id)).status).toBe('CONFIRME')
  })

  it('leaves a trial that still has time', async () => {
    const trial = await aTrial(5)

    await expireFinishedTrials(testDb())

    const row = await testDb().query<{ status: string }>('SELECT status FROM subscriptions WHERE id = $1', [trial.subscriptionId])
    expect(row.rows[0]?.status).toBe('ESSAI')
  })
})

describe('cutUnpaidSubscriptions (§10.5)', () => {
  async function anUnpaidSubscription(unpaidForDays: number) {
    const business = await createTestBusiness({ kycStatus: 'VALIDE', subscriptionStatus: 'IMPAYE' })
    await testDb().query('UPDATE subscriptions SET past_due_since = $2 WHERE business_id = $1', [
      business.businessId,
      new Date(Date.now() - unpaidForDays * 86_400_000),
    ])
    const row = await testDb().query<{ id: string }>('SELECT id FROM subscriptions WHERE business_id = $1', [business.businessId])
    return { ...business, subscriptionId: row.rows[0]!.id }
  }

  async function statusOfSubscription(id: string) {
    const row = await testDb().query<{ status: string }>('SELECT status FROM subscriptions WHERE id = $1', [id])
    return row.rows[0]?.status
  }

  it('cuts access after seven days and notifies the business', async () => {
    const subscription = await anUnpaidSubscription(7)

    const result = await cutUnpaidSubscriptions(testDb())

    expect(result.processed).toBeGreaterThanOrEqual(1)
    expect(await statusOfSubscription(subscription.subscriptionId)).toBe('COUPE')

    const notified = await testDb().query<{ channel: string }>(
      "SELECT channel FROM notifications WHERE business_id = $1 AND template_key = 'sub_access_cut'",
      [subscription.businessId],
    )
    expect(notified.rows.map((n) => n.channel).sort()).toEqual(['email', 'whatsapp'])
  })

  it('leaves a subscription unpaid for less than seven days', async () => {
    const subscription = await anUnpaidSubscription(6)

    await cutUnpaidSubscriptions(testDb())

    expect(await statusOfSubscription(subscription.subscriptionId)).toBe('IMPAYE')
  })

  it('does not cut twice or notify twice', async () => {
    const subscription = await anUnpaidSubscription(10)

    await cutUnpaidSubscriptions(testDb())
    const second = await cutUnpaidSubscriptions(testDb())

    expect(second.processed).toBe(0)
    const notified = await testDb().query<{ n: string }>(
      "SELECT count(*)::int AS n FROM notifications WHERE business_id = $1 AND template_key = 'sub_access_cut'",
      [subscription.businessId],
    )
    expect(Number(notified.rows[0]?.n)).toBe(2)
  })
})

describe('purgeStaleOnboardingDrafts', () => {
  async function aDraftUpdatedDaysAgo(days: number): Promise<string> {
    const { app } = buildTestApp()
    const owner = await createBusinessOwnerSession(app)
    const saved = await app.inject({
      method: 'POST',
      url: '/api/pro/onboarding',
      headers: { cookie: owner.cookie },
      payload: { name: `Salon ${unique()}` },
    })
    expect(saved.statusCode).toBe(204)

    const row = await testDb().query<{ owner_user_id: string }>(
      `UPDATE onboarding_drafts SET updated_at = now() - ($1 || ' days')::interval
         WHERE owner_user_id = (SELECT id FROM users WHERE email = $2)
       RETURNING owner_user_id`,
      [String(days), owner.email],
    )
    const id = row.rows[0]?.owner_user_id
    if (!id) throw new Error('draft was not stored')
    return id
  }

  async function draftExists(ownerUserId: string): Promise<boolean> {
    const found = await testDb().query('SELECT 1 FROM onboarding_drafts WHERE owner_user_id = $1', [ownerUserId])
    return found.rows.length > 0
  }

  // A draft holds both KYC documents inline, so an abandoned signup keeps about 14 MB of someone's
  // legal paperwork. Nothing else ever removes it: /submit clears the draft it used, but a signup
  // that stops at step 2 leaves the row behind forever (ASVS L3 V14).
  it('deletes a draft untouched past the TTL', async () => {
    const ownerUserId = await aDraftUpdatedDaysAgo(ONBOARDING_DRAFT_TTL_DAYS + 1)

    const result = await purgeStaleOnboardingDrafts(testDb())

    expect(result.processed).toBeGreaterThanOrEqual(1)
    expect(await draftExists(ownerUserId)).toBe(false)
  })

  // The owner of a draft saved yesterday is mid-signup. Deleting it would throw away work they
  // are about to come back to, which is worse than keeping the row a while longer.
  it('leaves a recently touched draft alone', async () => {
    const ownerUserId = await aDraftUpdatedDaysAgo(1)

    await purgeStaleOnboardingDrafts(testDb())

    expect(await draftExists(ownerUserId)).toBe(true)
  })

  // The cutoff comes from the `now` argument rather than a SQL interval, so a test can move time
  // instead of waiting a month - and so a job firing late purges against the right instant.
  it('measures the cutoff from the instant it is given', async () => {
    const ownerUserId = await aDraftUpdatedDaysAgo(1)

    await purgeStaleOnboardingDrafts(testDb(), new Date(Date.now() + (ONBOARDING_DRAFT_TTL_DAYS + 2) * 86_400_000))

    expect(await draftExists(ownerUserId)).toBe(false)
  })
})

describe('runScheduledJobs', () => {
  it('runs every job and reports what each processed', async () => {
    const results = await runScheduledJobs(testDb(), new InlineKycDocumentStore())

    expect(results.map((r) => r.name)).toEqual([
      'completePastAppointments',
      'cancelStaleReminders',
      'queueAppointmentReminders',
      'queueTrialEndingWarnings',
      'expireFinishedTrials',
      'markOverdueSubscriptionsUnpaid',
      'cutUnpaidSubscriptions',
      'expireCancelledSubscriptions',
      'liftExpiredSuspensions',
      'purgeStaleOnboardingDrafts',
      'purgeOldInAppNotifications',
      'purgeExpiredKycDocuments',
      'purgeOrphanKycDocuments',
    ])
    for (const result of results) {
      expect(result.processed).toBeGreaterThanOrEqual(0)
    }
  })

  // Completion runs before cancellation, so an appointment that just finished has its pending
  // reminders cleared in the same pass rather than a quarter of an hour later.
  it('clears the reminders of an appointment it finishes in the same pass', async () => {
    const { appointmentId } = await anAppointment({ startsInHours: 24.5 })
    await queueAppointmentReminders(testDb())
    await testDb().query("UPDATE appointments SET starts_at = now() - interval '3 hours', ends_at = now() - interval '2 hours' WHERE id = $1", [
      appointmentId,
    ])

    await runScheduledJobs(testDb(), new InlineKycDocumentStore())

    expect((await statusOf(appointmentId)).status).toBe('TERMINE')
    expect((await notificationsFor(appointmentId)).every((n) => n.status === 'cancelled')).toBe(true)
  })
})

describe('reminder content (§15)', () => {
  // The reminders were queued with an empty payload, so a template rendering one had nothing to
  // say beyond "you have an appointment" — the single thing the client already knows. §15 asks the
  // H-2 reminder for the time, the service and the business.
  it('carries the time, the service and the business', async () => {
    const { appointmentId } = await anAppointment({ startsInHours: 24.5 })

    await queueAppointmentReminders(testDb())

    const notices = await testDb().query<{ payload: Record<string, unknown> }>(
      "SELECT payload FROM notifications WHERE appointment_id = $1 AND template_key = 'appt_reminder_h2'",
      [appointmentId],
    )
    const payload = notices.rows[0]?.payload ?? {}
    expect(payload.serviceName).toBeTruthy()
    expect(payload.businessName).toBeTruthy()
    expect(payload.slot).toBeTruthy()
    // The confirmation carries the address and so does the reminder: the client is travelling to it.
    expect(payload.businessAddress).toBeTruthy()
  })

  // Rendered in the business's own timezone. An instant formatted in the server's zone would tell
  // a client in Douala that their 9am appointment is at 8am.
  it('renders the slot in the business timezone', async () => {
    const { appointmentId } = await anAppointment({ startsInHours: 24.5 })
    await testDb().query("UPDATE businesses SET timezone = 'Africa/Douala' WHERE id = (SELECT business_id FROM appointments WHERE id = $1)", [
      appointmentId,
    ])

    await queueAppointmentReminders(testDb())

    const notices = await testDb().query<{ payload: Record<string, unknown> }>(
      "SELECT payload FROM notifications WHERE appointment_id = $1 AND template_key = 'appt_reminder_24h'",
      [appointmentId],
    )
    // A formatted string rather than an ISO instant: the template inserts it as-is.
    expect(String(notices.rows[0]?.payload.slot)).not.toMatch(/T\d{2}:/)
  })
})

/**
 * The transitions that were missing.
 *
 * Both are the same defect seen twice: a subscription reaches a terminal date and no job moves it,
 * so it keeps whatever its status grants. Access itself no longer depends on these running
 * (lib/entitlement.ts reads the dates), but the admin screens, the dunning banner and the §15
 * notices all read the status, so it still has to become true.
 */
describe('markOverdueSubscriptionsUnpaid', () => {
  async function anActiveSubscription(periodEndsInDays: number) {
    const { businessId } = await createTestBusiness({
      kycStatus: 'VALIDE',
      subscriptionStatus: 'ACTIF',
      subscriptionDates: { currentPeriodEnd: new Date(Date.now() + periodEndsInDays * 86_400_000) },
    })
    const row = await testDb().query<{ id: string }>('SELECT id FROM subscriptions WHERE business_id = $1', [businessId])
    return { businessId, subscriptionId: row.rows[0]!.id }
  }

  /**
   * `past_due_since` is read as text on purpose. node-postgres turns a DATE column into a JS Date
   * at *local* midnight, so `toISOString()` on a machine east of UTC reports the previous day —
   * the stored value is correct and the readback is what shifts it. Comparing text compares what
   * Postgres actually holds.
   */
  async function subscription(id: string) {
    const r = await testDb().query<{ status: string; past_due_since: string | null }>(
      'SELECT status, past_due_since::text FROM subscriptions WHERE id = $1',
      [id],
    )
    return r.rows[0]!
  }

  /**
   * The defect. Two failed debits were the only road to IMPAYE, and they require the business to
   * attempt a payment: one that simply stopped paying was never asked again and stayed ACTIF,
   * bookable and promoted in search, indefinitely.
   */
  it('marks a subscription whose paid period has run out, with no payment ever attempted', async () => {
    const { subscriptionId } = await anActiveSubscription(-1)

    await markOverdueSubscriptionsUnpaid(testDb())

    expect((await subscription(subscriptionId)).status).toBe('IMPAYE')
  })

  it('leaves a period that is still running alone', async () => {
    const { subscriptionId } = await anActiveSubscription(10)

    await markOverdueSubscriptionsUnpaid(testDb())

    expect((await subscription(subscriptionId)).status).toBe('ACTIF')
  })

  /**
   * The arrears are stamped with the end of the paid period, not with the moment the job noticed.
   * Stamping `now` would give a business the job reached late a fresh seven days before the cut,
   * and the size of that gift would depend on how late the job was.
   */
  it('dates the arrears from the lapse, not from the pass that found it', async () => {
    const periodEnd = new Date(Date.now() - 5 * 86_400_000)
    const { businessId } = await createTestBusiness({
      kycStatus: 'VALIDE',
      subscriptionStatus: 'ACTIF',
      subscriptionDates: { currentPeriodEnd: periodEnd },
    })
    const subscriptionId = (
      await testDb().query<{ id: string }>('SELECT id FROM subscriptions WHERE business_id = $1', [businessId])
    ).rows[0]!.id

    await markOverdueSubscriptionsUnpaid(testDb())

    const stamped = (await subscription(subscriptionId)).past_due_since
    expect(stamped).toBe(periodEnd.toISOString().slice(0, 10))
  })

  // "Deux prélèvements Mobile Money ont échoué" would be a lie: nothing was charged. The past-due
  // wording says what actually happened.
  it('tells the business, without claiming a debit failed', async () => {
    const { businessId } = await anActiveSubscription(-1)

    await markOverdueSubscriptionsUnpaid(testDb())

    const notices = await testDb().query<{ template_key: string }>(
      'SELECT template_key FROM notifications WHERE business_id = $1',
      [businessId],
    )
    expect(notices.rows.map((r) => r.template_key)).toContain('sub_past_due_reminder')
    expect(notices.rows.map((r) => r.template_key)).not.toContain('sub_payment_failed')
  })

  /**
   * Runs every quarter of an hour, so the business hears about one lapse once. Asserted as "the
   * second pass adds nothing" rather than as a fixed number: the notice fans out to one row per
   * channel (§15 routes this one to SMS and e-mail), and that count is the queue's business, not
   * this job's.
   */
  it('does not repeat itself on a second pass', async () => {
    const { businessId } = await anActiveSubscription(-1)
    const noticeCount = async () =>
      (
        await testDb().query<{ count: string }>(
          "SELECT count(*)::text FROM notifications WHERE business_id = $1 AND template_key = 'sub_past_due_reminder'",
          [businessId],
        )
      ).rows[0]?.count

    await markOverdueSubscriptionsUnpaid(testDb())
    const afterFirst = await noticeCount()
    await markOverdueSubscriptionsUnpaid(testDb())

    expect(afterFirst).not.toBe('0')
    expect(await noticeCount()).toBe(afterFirst)
  })

  // The arrears and the cut are seven days apart, so a subscription that lapsed long ago must not
  // need two passes to be cut.
  it('lets the same pass mark and cut a subscription that lapsed long ago', async () => {
    const { businessId } = await createTestBusiness({
      kycStatus: 'VALIDE',
      subscriptionStatus: 'ACTIF',
      subscriptionDates: { currentPeriodEnd: new Date(Date.now() - 30 * 86_400_000) },
    })

    await runScheduledJobs(testDb(), new InlineKycDocumentStore())

    const row = await testDb().query<{ status: string }>('SELECT status FROM subscriptions WHERE business_id = $1', [businessId])
    expect(row.rows[0]?.status).toBe('COUPE')
  })
})

describe('expireCancelledSubscriptions', () => {
  // §10.6 promises access "jusqu'au <fin de période payée>" and limited visibility after. Nothing
  // enforced the "after": RESILIE was terminal and kept its access.
  it('expires a cancellation whose paid period has ended', async () => {
    const { businessId } = await createTestBusiness({
      subscriptionStatus: 'RESILIE',
      subscriptionDates: { accessEndsAt: new Date(Date.now() - 86_400_000) },
    })

    await expireCancelledSubscriptions(testDb())

    const row = await testDb().query<{ status: string }>('SELECT status FROM subscriptions WHERE business_id = $1', [businessId])
    expect(row.rows[0]?.status).toBe('EXPIRE')
  })

  it('leaves a cancellation still inside its paid period alone', async () => {
    const { businessId } = await createTestBusiness({
      subscriptionStatus: 'RESILIE',
      subscriptionDates: { accessEndsAt: new Date(Date.now() + 10 * 86_400_000) },
    })

    await expireCancelledSubscriptions(testDb())

    const row = await testDb().query<{ status: string }>('SELECT status FROM subscriptions WHERE business_id = $1', [businessId])
    expect(row.rows[0]?.status).toBe('RESILIE')
  })
})
