import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { requireAdmin } from '../lib/adminAuth.js'
import { addDays, localPartsToUtc, offsetMinutesForTimezone, todayDateKey, weekdayMondayFirst } from '../lib/timezone.js'

interface AdminRoutesOptions extends FastifyPluginOptions {
  db: Queryable
}

type Period = 'day' | 'week' | 'month'

interface Bucket {
  start: Date
  end: Date
  label: string
}

// klnda operates only in Cameroon (Africa/Douala, fixed UTC+1) — every admin-facing date bucket
// is computed in that single timezone, the same way business-side availability already is.
const PLATFORM_OFFSET_MINUTES = offsetMinutesForTimezone('Africa/Douala')

// spec §13.2: "Jour (7 j) · Semaine (8 s) · Mois (6 m)" — the chart's own x-axis, and also what
// "RDV sur la période" / "encaissé Mobile Money" mean: the most recent (last) bucket.
function buildBuckets(period: Period): Bucket[] {
  const today = todayDateKey(PLATFORM_OFFSET_MINUTES)

  if (period === 'day') {
    return Array.from({ length: 7 }, (_, i) => {
      const dateKey = addDays(today, -(6 - i))
      return { start: localPartsToUtc(dateKey, 0, PLATFORM_OFFSET_MINUTES), end: localPartsToUtc(addDays(dateKey, 1), 0, PLATFORM_OFFSET_MINUTES), label: dateKey }
    })
  }

  if (period === 'week') {
    const currentWeekStart = addDays(today, -weekdayMondayFirst(today))
    return Array.from({ length: 8 }, (_, i) => {
      const weekStart = addDays(currentWeekStart, -(7 - i) * 7)
      return {
        start: localPartsToUtc(weekStart, 0, PLATFORM_OFFSET_MINUTES),
        end: localPartsToUtc(addDays(weekStart, 7), 0, PLATFORM_OFFSET_MINUTES),
        label: weekStart,
      }
    })
  }

  // month: calendar months, computed on the shifted "local" instant so a bucket boundary always
  // lands on the 1st in Africa/Douala's own calendar, not UTC's.
  const shiftedNow = new Date(Date.now() + PLATFORM_OFFSET_MINUTES * 60_000)
  const year = shiftedNow.getUTCFullYear()
  const month = shiftedNow.getUTCMonth()
  return Array.from({ length: 6 }, (_, i) => {
    const bucketMonth = month - (5 - i)
    const localStart = new Date(Date.UTC(year, bucketMonth, 1))
    const localEnd = new Date(Date.UTC(year, bucketMonth + 1, 1))
    return {
      start: new Date(localStart.getTime() - PLATFORM_OFFSET_MINUTES * 60_000),
      end: new Date(localEnd.getTime() - PLATFORM_OFFSET_MINUTES * 60_000),
      label: localStart.toISOString().slice(0, 7),
    }
  })
}

// One query per series for the whole charted window, bucketed in JS afterwards — not one query
// per bucket (up to 16 round trips for the month view otherwise, most of them redundant).
async function fetchTimestamps(db: Queryable, table: 'appointments' | 'users', column: string, start: Date, end: Date, extraWhere = ''): Promise<Date[]> {
  const result = await db.query<{ ts: Date }>(`SELECT ${column} AS ts FROM ${table} WHERE ${column} >= $1 AND ${column} < $2 ${extraWhere}`, [start, end])
  return result.rows.map((r) => r.ts)
}

function countInBucket(timestamps: Date[], bucket: Bucket): number {
  return timestamps.filter((ts) => ts >= bucket.start && ts < bucket.end).length
}

function daysSince(date: Date | null): number | null {
  return date ? Math.floor((Date.now() - date.getTime()) / 86_400_000) : null
}

export async function adminRoutes(fastify: FastifyInstance, opts: AdminRoutesOptions) {
  const { db } = opts

  // spec §13.2: KPIs (entreprises actives, en attente KYC compté en direct, RDV/encaissé sur la
  // période sélectionnée, impayés en cours) + the day/week/month activity chart + the two
  // "actions requises" shortcut cards (KYC queue age, overdue subscriptions).
  fastify.get('/overview', async (request: FastifyRequest<{ Querystring: { period?: string } }>, reply: FastifyReply) => {
    await requireAdmin(db, request)
    const period: Period = request.query.period === 'week' || request.query.period === 'month' ? request.query.period : 'day'

    const buckets = buildBuckets(period)
    const overallStart = buckets[0]!.start
    const overallEnd = buckets[buckets.length - 1]!.end

    const [apptTimestamps, signupTimestamps] = await Promise.all([
      fetchTimestamps(db, 'appointments', 'requested_at', overallStart, overallEnd),
      fetchTimestamps(db, 'users', 'created_at', overallStart, overallEnd, `AND role IN ('client','business_owner')`),
    ])
    const chartBuckets = buckets.map((b) => ({ label: b.label, appointments: countInBucket(apptTimestamps, b), signups: countInBucket(signupTimestamps, b) }))
    const currentBucket = buckets[buckets.length - 1]
    const currentBucketCounts = chartBuckets[chartBuckets.length - 1]

    const [activeResult, kycResult, impayeResult, mobileMoneyResult] = await Promise.all([
      db.query<{ count: string }>(`SELECT count(*) FROM businesses WHERE kyc_status = 'VALIDE' AND banned_at IS NULL AND deleted_at IS NULL`),
      db.query<{ count: string; oldest: Date | null }>(
        `SELECT count(*) AS count, min(kyc_submitted_at) AS oldest FROM businesses WHERE kyc_status = 'ATTENTE' AND banned_at IS NULL AND deleted_at IS NULL`,
      ),
      db.query<{ count: string; oldest: Date | null }>(`SELECT count(*) AS count, min(past_due_since) AS oldest FROM subscriptions WHERE status = 'IMPAYE'`),
      db.query<{ total: string }>(`SELECT coalesce(sum(amount_xaf), 0) AS total FROM payments WHERE status = 'PAYE' AND NOT is_test AND paid_at >= $1 AND paid_at < $2`, [
        currentBucket?.start ?? new Date(0),
        currentBucket?.end ?? new Date(),
      ]),
    ])

    reply.send({
      period,
      kpis: {
        activeBusinesses: Number(activeResult.rows[0]?.count ?? 0),
        pendingKyc: Number(kycResult.rows[0]?.count ?? 0),
        appointmentsInPeriod: currentBucketCounts?.appointments ?? 0,
        mobileMoneyCollectedXaf: Number(mobileMoneyResult.rows[0]?.total ?? 0),
        impayeCount: Number(impayeResult.rows[0]?.count ?? 0),
      },
      chart: { buckets: chartBuckets },
      actionsRequired: {
        kycPending: { count: Number(kycResult.rows[0]?.count ?? 0), oldestDays: daysSince(kycResult.rows[0]?.oldest ?? null) },
        impaye: { count: Number(impayeResult.rows[0]?.count ?? 0), oldestDays: daysSince(impayeResult.rows[0]?.oldest ?? null) },
      },
    })
  })
}
