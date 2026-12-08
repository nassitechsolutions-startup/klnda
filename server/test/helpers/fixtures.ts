import type { FastifyInstance } from 'fastify'
import { hashPassword } from '../../src/lib/passwords.js'
import { sessionCookieHeader } from './testApp.js'
import { testDb } from './testDb.js'

export function unique(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

// Every fixture in this file that needs a real, loginable password uses this one.
export const FIXTURE_PASSWORD = 'password123'

// Drives a real signup, then fast-forwards phone verification directly in the DB rather than
// walking the OTP flow — the endpoints under test here don't care how phone_verified_at got set,
// only that a real session exists for a client who has one (klnda-spec.md §17 #34/#40).
export async function createVerifiedClientSession(app: FastifyInstance): Promise<{ cookie: string; email: string; fullName: string; id: string }> {
  const email = `client-${unique()}@klnda.test`
  const fullName = 'Client Test'
  const signup = await app.inject({
    method: 'POST',
    url: '/api/auth/signup',
    payload: { fullName, email, password: FIXTURE_PASSWORD, passwordConfirm: FIXTURE_PASSWORD, cguAccepted: true },
  })
  const cookie = sessionCookieHeader(signup)

  const result = await testDb().query<{ id: string }>("UPDATE users SET phone_e164 = $1, phone_verified_at = now() WHERE email = $2 RETURNING id", [
    `+2376${Math.floor(10000000 + Math.random() * 89999999)}`,
    email,
  ])
  const id = result.rows[0]?.id
  if (!id) throw new Error('client update returned no row')

  return { cookie, email, fullName, id }
}

// A business_owner account with no businesses row yet — the state a fresh pro signup is in
// before it goes through onboarding (unlike createTestBusiness, which creates both at once).
export async function createBusinessOwnerSession(app: FastifyInstance): Promise<{ cookie: string; email: string; fullName: string }> {
  const email = `owner-${unique()}@klnda.test`
  const fullName = 'Chantal Mballa'
  await testDb().query(`INSERT INTO users (role, full_name, email, password_hash) VALUES ('business_owner', $1, $2, $3)`, [
    fullName,
    email,
    await hashPassword(FIXTURE_PASSWORD),
  ])
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: FIXTURE_PASSWORD } })
  return { cookie: sessionCookieHeader(login), email, fullName }
}

export interface BusinessFixtureOptions {
  kycStatus?: 'ATTENTE' | 'VALIDE' | 'REJETE' | 'SUSPENDU' | 'BANNI'
  subscriptionStatus?: 'ESSAI' | 'ACTIF' | 'IMPAYE' | 'COUPE' | 'RESILIE' | 'EXPIRE'
  bufferMinutes?: number
  bannedAt?: Date
  rccm?: string
  niu?: string
  // For tests exercising the admin "validate" action's own trial-start logic — createTestBusiness
  // otherwise always seeds a subscription row itself, which would make that logic look like a
  // no-op.
  skipSubscription?: boolean
  /**
   * Override the dates the subscription is seeded with, for a test that needs a lapsed one.
   * `null` clears a date that the status would otherwise get.
   */
  subscriptionDates?: {
    trialEndsAt?: Date | null
    currentPeriodEnd?: Date | null
    pastDueSince?: Date | null
    accessEndsAt?: Date | null
  }
}

/**
 * The dates a real subscription row carries in each status.
 *
 * The fixture used to insert a status and nothing else, which no production path ever produces:
 * `ensureTrialSubscription` always writes `trial_ends_at`, `applyPaymentSuccess` always writes
 * `current_period_end`, cancelling always writes `access_ends_at`. That did not matter while
 * access was read from the status alone; it matters now that lib/entitlement.ts reads the dates,
 * and a fixture that omits them would be testing a row the product cannot create.
 */
function subscriptionDatesFor(status: string, now = Date.now()) {
  const inDays = (days: number) => new Date(now + days * 86_400_000)
  switch (status) {
    case 'ESSAI':
      return { trialEndsAt: inDays(14), currentPeriodEnd: null, pastDueSince: null, accessEndsAt: null }
    case 'ACTIF':
      return { trialEndsAt: null, currentPeriodEnd: inDays(30), pastDueSince: null, accessEndsAt: null }
    // Past due today, so still inside §9.7's "oui (jusqu'à la coupure)" window.
    case 'IMPAYE':
      return { trialEndsAt: null, currentPeriodEnd: inDays(-1), pastDueSince: inDays(-1), accessEndsAt: null }
    case 'RESILIE':
      return { trialEndsAt: null, currentPeriodEnd: inDays(30), pastDueSince: null, accessEndsAt: inDays(30) }
    // COUPE and EXPIRE are over: no date grants anything.
    default:
      return { trialEndsAt: null, currentPeriodEnd: inDays(-30), pastDueSince: inDays(-30), accessEndsAt: inDays(-30) }
  }
}

// Mon-Sat 08:00-19:00, Sunday closed — the spec's own §12.1 defaults, minus the Fri/Sat
// variations (irrelevant to what these tests exercise). Shared across every test suite that
// needs a bookable business, so each doesn't reinvent its own fixture shape.
export async function createTestBusiness(opts: BusinessFixtureOptions = {}) {
  const db = testDb()
  const id = unique()

  const categoryResult = await db.query<{ id: number }>(
    `INSERT INTO business_categories (slug, name_fr, name_en, icon) VALUES ($1, 'Test ' || $1::text, 'Test', 'scissors') RETURNING id`,
    [`cat-${id}`],
  )
  const categoryId = categoryResult.rows[0]?.id
  if (!categoryId) throw new Error('category insert returned no row')

  const ownerEmail = `owner-${id}@klnda.test`
  const ownerResult = await db.query<{ id: string }>(
    `INSERT INTO users (role, full_name, email, password_hash, cgu_accepted_at)
     VALUES ('business_owner', 'Test Owner', $1, $2, now()) RETURNING id`,
    [ownerEmail, await hashPassword(FIXTURE_PASSWORD)],
  )
  const ownerId = ownerResult.rows[0]?.id
  if (!ownerId) throw new Error('owner insert returned no row')

  const businessResult = await db.query<{ id: string; slug: string }>(
    `INSERT INTO businesses (
       public_ref, slug, owner_user_id, legal_name, category_id, address, area, city,
       phone_e164, email, owner_full_name, kyc_status, banned_at, rccm, niu
     )
     VALUES ($1, $2, $3, 'Test Salon', $4, 'Rue Test', 'Bonapriso', 'Douala', '+237600000000', $5, 'Test Owner', $6, $7, $8, $9)
     RETURNING id, slug`,
    [
      `KL-${id}`,
      `salon-${id}`,
      ownerId,
      categoryId,
      `biz-${id}@klnda.test`,
      opts.kycStatus ?? 'VALIDE',
      opts.bannedAt ?? null,
      opts.rccm ?? 'RC/DLA/2024/B/1187',
      opts.niu ?? 'P042800001K',
    ],
  )
  const row = businessResult.rows[0]
  if (!row) throw new Error('business insert returned no row')

  if (opts.bufferMinutes !== undefined) {
    await db.query('UPDATE businesses SET buffer_minutes = $1 WHERE id = $2', [opts.bufferMinutes, row.id])
  }

  if (!opts.skipSubscription) {
    const status = opts.subscriptionStatus ?? 'ACTIF'
    const dates = { ...subscriptionDatesFor(status), ...opts.subscriptionDates }
    await db.query(
      `INSERT INTO subscriptions (business_id, plan, status, trial_ends_at, current_period_end, past_due_since, access_ends_at)
       VALUES ($1, 'trial', $2, $3, $4, $5, $6)`,
      [row.id, status, dates.trialEndsAt, dates.currentPeriodEnd, dates.pastDueSince, dates.accessEndsAt],
    )
  }

  // One statement rather than seven. Every integration test that creates a business paid for
  // those round trips, and against a remote database each one costs seconds: this single insert
  // measurably shortens the whole route suite. Sunday (weekday 6) is the closed day.
  await db.query(
    `INSERT INTO business_hours (business_id, weekday, is_closed, opens_at, closes_at)
     SELECT $1, w, w = 6,
            CASE WHEN w = 6 THEN NULL ELSE '08:00'::time END,
            CASE WHEN w = 6 THEN NULL ELSE '19:00'::time END
       FROM generate_series(0, 6) AS w`,
    [row.id],
  )

  const serviceResult = await db.query<{ id: string }>(
    `INSERT INTO services (business_id, name, duration_minutes, price_xaf, position) VALUES ($1, 'Coupe', 30, 5000, 0) RETURNING id`,
    [row.id],
  )
  const serviceId = serviceResult.rows[0]?.id
  if (!serviceId) throw new Error('service insert returned no row')

  return { businessId: row.id, slug: row.slug, serviceId, ownerId, ownerEmail }
}

// Logs the given owner in via the real API — mirrors createVerifiedClientSession's pattern for
// the pro-side session tests need.
export async function createOwnerSession(app: FastifyInstance, ownerEmail: string): Promise<{ cookie: string }> {
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: ownerEmail, password: FIXTURE_PASSWORD },
  })
  return { cookie: sessionCookieHeader(login) }
}

// spec §6.5: admins are created with a real password directly here (not a temporary one) so
// tests exercise the back-office itself, not the separate forced-first-login-change flow —
// that flow already has its own coverage in auth.test.ts.
export async function createAdminSession(
  app: FastifyInstance,
  role: 'admin' | 'superadmin' = 'admin',
): Promise<{ cookie: string; email: string; id: string }> {
  const email = `admin-${unique()}@klnda.test`
  const result = await testDb().query<{ id: string }>(
    `INSERT INTO users (role, full_name, email, password_hash, must_change_password) VALUES ($1, 'Admin Test', $2, $3, false) RETURNING id`,
    [role, email, await hashPassword(FIXTURE_PASSWORD)],
  )
  const id = result.rows[0]?.id
  if (!id) throw new Error('admin insert returned no row')
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: FIXTURE_PASSWORD } })
  return { cookie: sessionCookieHeader(login), email, id }
}
