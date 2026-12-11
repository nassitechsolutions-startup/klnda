import type { Queryable } from '../db.js'

export interface PlatformPrices {
  monthlyXaf: number
  yearlyXaf: number
  yearlyDiscountPct: number
  trialLength: number
  trialUnit: 'days' | 'weeks' | 'months'
}

export function trialDaysFromUnit(length: number, unit: 'days' | 'weeks' | 'months'): number {
  if (unit === 'weeks') return length * 7
  if (unit === 'months') return length * 30
  return length
}

export async function loadPlatformPrices(db: Queryable): Promise<PlatformPrices> {
  const result = await db.query<{
    price_monthly_xaf: number
    price_yearly_xaf: number
    yearly_discount_pct: number
    trial_length: number
    trial_unit: 'days' | 'weeks' | 'months'
  }>('SELECT price_monthly_xaf, price_yearly_xaf, yearly_discount_pct, trial_length, trial_unit FROM platform_settings WHERE id = 1')
  const row = result.rows[0]
  // Falls back to the column defaults (klnda-spec.md §10.3/§10.4) if the singleton row is
  // somehow missing, rather than failing every subscription read.
  return {
    monthlyXaf: row?.price_monthly_xaf ?? 12000,
    yearlyXaf: row?.price_yearly_xaf ?? 120000,
    yearlyDiscountPct: row?.yearly_discount_pct ?? 17,
    trialLength: row?.trial_length ?? 14,
    trialUnit: row?.trial_unit ?? 'days',
  }
}

// spec §10.2: "l'essai démarre à la validation du dossier KYC" — the KYC-validation endpoint
// (adminBusinesses.ts) is the authoritative caller now. It's idempotent via the same partial
// unique index (sub_active_per_biz) that keeps a business from ever having two live
// subscriptions: a business validated twice, or one whose subscription row predates this
// endpoint entirely, just no-ops instead of erroring.
/**
 * The trial at a business's first validation (§10.2): a full trial from now.
 *
 * Before the fix in routes/proSubscription.ts, opening Mon abonnement during the review started a
 * trial there and then, and ensureTrialSubscription, finding it, changed nothing at validation: the
 * review came off the trial. Such a row is restarted here, but only while it is still a trial that
 * was never paid for, so nothing anyone paid for is ever moved.
 */
export async function startTrialAtValidation(db: Queryable, businessId: string): Promise<void> {
  const prices = await loadPlatformPrices(db)
  const trialEndsAt = new Date(Date.now() + trialDaysFromUnit(prices.trialLength, prices.trialUnit) * 86_400_000)
  await db.query(
    `INSERT INTO subscriptions (business_id, plan, status, trial_started_at, trial_ends_at, next_due_on)
     VALUES ($1, 'trial', 'ESSAI', now(), $2, $3)
     ON CONFLICT (business_id) WHERE status IN ('ESSAI','ACTIF','IMPAYE','COUPE','RESILIE') DO UPDATE
        SET trial_started_at = now(), trial_ends_at = EXCLUDED.trial_ends_at, next_due_on = EXCLUDED.next_due_on, updated_at = now()
      WHERE subscriptions.status = 'ESSAI' AND subscriptions.plan = 'trial' AND subscriptions.current_period_end IS NULL
        AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.subscription_id = subscriptions.id AND p.status = 'PAYE')`,
    [businessId, trialEndsAt, trialEndsAt.toISOString().slice(0, 10)],
  )
}

export async function ensureTrialSubscription(db: Queryable, businessId: string): Promise<void> {
  const prices = await loadPlatformPrices(db)
  const trialEndsAt = new Date(Date.now() + trialDaysFromUnit(prices.trialLength, prices.trialUnit) * 86_400_000)
  await db.query(
    `INSERT INTO subscriptions (business_id, plan, status, trial_started_at, trial_ends_at, next_due_on)
     VALUES ($1, 'trial', 'ESSAI', now(), $2, $3)
     ON CONFLICT (business_id) WHERE status IN ('ESSAI','ACTIF','IMPAYE','COUPE','RESILIE') DO NOTHING`,
    [businessId, trialEndsAt, trialEndsAt.toISOString().slice(0, 10)],
  )
}
