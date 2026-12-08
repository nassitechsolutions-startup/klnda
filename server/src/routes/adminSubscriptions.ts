import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { requireAdmin } from '../lib/adminAuth.js'
import { Errors } from '../lib/errors.js'
import { enqueue } from '../lib/notifications/queue.js'
import { pgDateToKey } from '../lib/timezone.js'
import { cutAccessBodySchema } from '../lib/validation.js'

interface AdminSubscriptionRoutesOptions extends FastifyPluginOptions {
  db: Queryable
}

type SubStatus = 'ESSAI' | 'ACTIF' | 'IMPAYE' | 'COUPE' | 'RESILIE' | 'EXPIRE'
const SUB_STATUSES: SubStatus[] = ['ESSAI', 'ACTIF', 'IMPAYE', 'COUPE', 'RESILIE', 'EXPIRE']

// spec §13.1's Abonnements filter pills only cover these four — RESILIE/EXPIRE stay reachable
// via "Tous" rather than getting their own pill, matching the reference mockup's subFilterDefs.
const FILTER_STATUSES: SubStatus[] = ['ESSAI', 'ACTIF', 'IMPAYE', 'COUPE']

interface SubListRow {
  id: string
  plan: 'trial' | 'monthly' | 'yearly'
  status: SubStatus
  amount_xaf: number
  next_due_on: Date | null
  past_due_since: Date | null
  business_id: string
  legal_name: string
  city: string
  logo_url: string | null
}

function daysLate(pastDueSince: Date | null): number | null {
  if (!pastDueSince) return null
  return Math.max(0, Math.floor((Date.now() - pastDueSince.getTime()) / 86_400_000))
}

function serializeListRow(row: SubListRow) {
  return {
    id: row.id,
    businessId: row.business_id,
    businessName: row.legal_name,
    businessLogoUrl: row.logo_url,
    city: row.city,
    plan: row.plan,
    status: row.status,
    amountXaf: row.amount_xaf,
    nextDueOn: row.next_due_on?.toISOString().slice(0, 10) ?? null,
    lateDays: row.status === 'IMPAYE' ? daysLate(row.past_due_since) : null,
  }
}

export async function adminSubscriptionRoutes(fastify: FastifyInstance, opts: AdminSubscriptionRoutesOptions) {
  const { db } = opts

  // spec §13.1/§10.5: KPIs (revenu récurrent, impayés, essais en cours) + the filtered list —
  // ordered by urgency (impayés/coupés first) rather than insertion order.
  fastify.get('/', async (request: FastifyRequest<{ Querystring: { status?: string } }>, reply: FastifyReply) => {
    await requireAdmin(db, request)
    const statusFilter = request.query.status && SUB_STATUSES.includes(request.query.status as SubStatus) ? (request.query.status as SubStatus) : undefined

    const listResult = await db.query<SubListRow>(
      `SELECT s.id, s.plan, s.status, s.amount_xaf, s.next_due_on, s.past_due_since, s.business_id,
              b.legal_name, b.city, b.logo_url
       FROM subscriptions s
       JOIN businesses b ON b.id = s.business_id
       WHERE b.deleted_at IS NULL ${statusFilter ? 'AND s.status = $1' : ''}
       ORDER BY CASE s.status WHEN 'IMPAYE' THEN 0 WHEN 'COUPE' THEN 1 WHEN 'ESSAI' THEN 2 WHEN 'ACTIF' THEN 3 ELSE 4 END,
                s.next_due_on ASC NULLS LAST`,
      statusFilter ? [statusFilter] : [],
    )

    const countsResult = await db.query<{ status: SubStatus; count: string }>(
      `SELECT s.status, count(*) FROM subscriptions s JOIN businesses b ON b.id = s.business_id
       WHERE b.deleted_at IS NULL GROUP BY s.status`,
    )
    const counts: Record<string, number> = { all: 0 }
    for (const status of FILTER_STATUSES) counts[status] = 0
    for (const row of countsResult.rows) {
      if (FILTER_STATUSES.includes(row.status)) counts[row.status] = Number(row.count)
      counts.all = (counts.all ?? 0) + Number(row.count)
    }

    const [recurringResult, trialResult] = await Promise.all([
      db.query<{ monthly_equivalent: string; count: string }>(
        `SELECT coalesce(sum(CASE WHEN plan = 'yearly' THEN amount_xaf / 12.0 ELSE amount_xaf END), 0) AS monthly_equivalent, count(*)
         FROM subscriptions s JOIN businesses b ON b.id = s.business_id WHERE b.deleted_at IS NULL AND s.status = 'ACTIF' AND NOT s.granted_by_test`,
      ),
      db.query<{ count: string; ending_this_week: string }>(
        `SELECT count(*), count(*) FILTER (WHERE trial_ends_at <= now() + interval '7 days') AS ending_this_week
         FROM subscriptions s JOIN businesses b ON b.id = s.business_id WHERE b.deleted_at IS NULL AND s.status = 'ESSAI'`,
      ),
    ])

    reply.send({
      subscriptions: listResult.rows.map(serializeListRow),
      counts,
      kpis: {
        recurringMonthlyXaf: Math.round(Number(recurringResult.rows[0]?.monthly_equivalent ?? 0)),
        activeCount: Number(recurringResult.rows[0]?.count ?? 0),
        impayeCount: counts.IMPAYE ?? 0,
        trialCount: Number(trialResult.rows[0]?.count ?? 0),
        trialEndingThisWeekCount: Number(trialResult.rows[0]?.ending_this_week ?? 0),
      },
    })
  })

  fastify.get('/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    await requireAdmin(db, request)
    const result = await db.query<SubListRow>(
      `SELECT s.id, s.plan, s.status, s.amount_xaf, s.next_due_on, s.past_due_since, s.business_id,
              b.legal_name, b.city, b.logo_url
       FROM subscriptions s JOIN businesses b ON b.id = s.business_id
       WHERE s.id = $1 AND b.deleted_at IS NULL`,
      [request.params.id],
    )
    const sub = result.rows[0]
    if (!sub) throw Errors.notFound()

    const paymentsResult = await db.query<{
      provider_ref: string | null
      msisdn: string | null
      amount_xaf: number
      period_label: string
      status: 'PENDING' | 'PAYE' | 'ECHEC'
      attempted_at: Date
    }>(`SELECT provider_ref, msisdn, amount_xaf, period_label, status, attempted_at FROM payments WHERE subscription_id = $1 ORDER BY attempted_at DESC`, [
      sub.id,
    ])

    reply.send({
      ...serializeListRow(sub),
      payments: paymentsResult.rows.map((p) => ({
        date: p.attempted_at.toISOString(),
        ref: p.provider_ref,
        amountXaf: p.amount_xaf,
        periodLabel: p.period_label,
        status: p.status,
      })),
    })
  })

  /**
   * §10.5: "Relancer → SMS + e-mail avec le lien de paiement Mobile Money."
   *
   * Goes through the notification queue like everything else, so the SMS-and-e-mail routing of
   * §15 and its idempotency live in one place rather than being reimplemented here.
   *
   * The subscription state and the moderation log are deliberately untouched: a reminder is not a
   * moderation action (it is not in the moderation_action enum) and does not change what is owed.
   */
  fastify.post('/:id/relance', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    await requireAdmin(db, request)
    const result = await db.query<{
      id: string
      status: SubStatus
      business_id: string
      owner_user_id: string
      owner_phone: string | null
      owner_email: string
      locale: string
      past_due_since: Date | null
      amount_xaf: number
    }>(
      `SELECT s.id, s.status, s.business_id, s.past_due_since, s.amount_xaf,
              b.owner_user_id,
              COALESCE(u.phone_e164, b.phone_e164) AS owner_phone,
              u.email AS owner_email, u.locale
         FROM subscriptions s
         JOIN businesses b ON b.id = s.business_id
         JOIN users u ON u.id = b.owner_user_id
        WHERE s.id = $1 AND b.deleted_at IS NULL`,
      [request.params.id],
    )
    const sub = result.rows[0]
    if (!sub) throw Errors.notFound()
    if (sub.status !== 'IMPAYE') throw Errors.invalidTransition()

    // Keyed by day, not by subscription alone. A second click within the same day is a no-op (the
    // idempotency key is UNIQUE), which is what an impatient double-click should do; a genuine
    // reminder the following day is a new message, which is what §10.5's escalating chase needs.
    const dayKey = new Date().toISOString().slice(0, 10)
    const queued = await enqueue(db, {
      templateKey: 'sub_past_due_reminder',
      logicalKey: `sub:${sub.id}:past_due_reminder:${dayKey}`,
      recipientUserId: sub.owner_user_id,
      addresses: {
        ...(sub.owner_phone ? { whatsapp: sub.owner_phone, sms: sub.owner_phone } : {}),
        email: sub.owner_email,
      },
      locale: sub.locale === 'en' ? 'en' : 'fr',
      businessId: sub.business_id,
      payload: {
        amountXaf: sub.amount_xaf,
        pastDueSince: sub.past_due_since ? pgDateToKey(sub.past_due_since) : null,
      },
    })

    // `queued: 0` means today's reminder already exists, which the admin screen can report as
    // "already sent" rather than as a failure.
    // What this action queued goes out now, before the answer (worker.ts deliverNow).
    await request.sendQueuedMessages()
    reply.send({ id: sub.id, queued: queued.length })
  })

  // spec §10.5: "Couper l'accès → COUPE : l'espace pro est en lecture seule jusqu'au paiement."
  fastify.post('/:id/cut-access', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    // reason is optional (spec §5.7 only requires it for reject/suspend/ban) — a caller may
    // send no body at all, and zod's own object schema rejects `undefined` at the top level
    // (defaults only fill in missing *fields*, not a missing body), so this needs its own fallback.
    const body = cutAccessBodySchema.parse(request.body ?? {})

    const result = await db.query<{ id: string; legal_name: string; status: SubStatus }>(
      `SELECT s.id, b.legal_name, s.status FROM subscriptions s JOIN businesses b ON b.id = s.business_id
       WHERE s.id = $1 AND b.deleted_at IS NULL`,
      [request.params.id],
    )
    const sub = result.rows[0]
    if (!sub) throw Errors.notFound()
    if (sub.status === 'COUPE') throw Errors.invalidTransition()

    await db.query(`UPDATE subscriptions SET status = 'COUPE', cut_off_at = now(), updated_at = now() WHERE id = $1`, [sub.id])
    await db.query(
      `INSERT INTO moderation_log (actor_user_id, action, target_type, target_id, target_label, reason)
       VALUES ($1, 'cut_access', 'subscription', $2, $3, $4)`,
      [admin.id, sub.id, sub.legal_name, body.reason.trim() || null],
    )

    reply.send({ id: sub.id, status: 'COUPE' })
  })
}
