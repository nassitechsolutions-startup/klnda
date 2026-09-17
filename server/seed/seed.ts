import bcrypt from 'bcryptjs'
import type { QueryResult, QueryResultRow } from 'pg'
import { getPool } from '../src/db.js'

// INSERT ... RETURNING always yields exactly one row here; this only narrows the type for
// noUncheckedIndexedAccess, it doesn't guard against a real empty-result case.
function firstRow<T extends QueryResultRow>(result: QueryResult<T>): T {
  const row = result.rows[0]
  if (!row) throw new Error('Expected at least one row, got none.')
  return row
}

// Dev-only seed data — never run against a production database. Grounds every value in what
// the frontend already demos (src/features/auth/lib/demoBackend.ts, src/features/booking/data.ts,
// src/features/staticPages/data.ts, the onboarding mockup's category list) rather than inventing
// unrelated fixtures, so the two sides agree once the real API replaces those demo files.
const BCRYPT_ROUNDS = 12

const CATEGORIES = [
  { slug: 'coiffure-tresses', nameFr: 'Coiffure & tresses', nameEn: 'Hair & braids', icon: 'scissors', position: 0 },
  { slug: 'beaute-soins', nameFr: 'Beauté & soins', nameEn: 'Beauty & skincare', icon: 'sparkles', position: 1 },
  { slug: 'ongles', nameFr: 'Ongles', nameEn: 'Nails', icon: 'hand', position: 2 },
  { slug: 'coiffure-homme', nameFr: 'Coiffure homme', nameEn: 'Barbershop', icon: 'venetian-mask', position: 3 },
  { slug: 'bien-etre-spa', nameFr: 'Bien-être & spa', nameEn: 'Wellness & spa', icon: 'flower', position: 4 },
  { slug: 'sante-dentaire', nameFr: 'Santé & dentaire', nameEn: 'Health & dental', icon: 'stethoscope', position: 5 },
  { slug: 'autre', nameFr: 'Autre', nameEn: 'Other', icon: 'layout-grid', position: 6 },
] as const

// src/features/staticPages/data.ts's CONTACT_INFO — this is that data's actual source once the
// backend exists (its own comment says so).
const CONTACT_INFO = {
  phone: '+237655412008',
  email: 'bonjour@klnda.cm',
  address: 'Rue Njo-Njo, Bonapriso, Douala',
}

// Dev-only credentials, printed at the end so whoever runs `npm run seed` can log in once the
// real auth API (Phase 1) exists. Rotate or remove before anything resembling production data.
const DEMO_SUPERADMIN_CODE = 'KLNDA-DEV-0000'
const DEMO_PASSWORD = 'Klnda-Dev-0000'

async function main() {
  const pool = getPool()
  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    const categoryIds = new Map<string, number>()
    for (const category of CATEGORIES) {
      const result = await client.query<{ id: number }>(
        `INSERT INTO business_categories (slug, name_fr, name_en, icon, position)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (slug) DO UPDATE SET name_fr = EXCLUDED.name_fr, name_en = EXCLUDED.name_en
         RETURNING id`,
        [category.slug, category.nameFr, category.nameEn, category.icon, category.position],
      )
      categoryIds.set(category.slug, firstRow(result).id)
    }

    const superadminCodeHash = await bcrypt.hash(DEMO_SUPERADMIN_CODE, BCRYPT_ROUNDS)
    await client.query(
      `INSERT INTO platform_settings (id, contact_phone, contact_email, contact_address, superadmin_code_hash)
       VALUES (1, $1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET
         contact_phone = EXCLUDED.contact_phone,
         contact_email = EXCLUDED.contact_email,
         contact_address = EXCLUDED.contact_address`,
      [CONTACT_INFO.phone, CONTACT_INFO.email, CONTACT_INFO.address, superadminCodeHash],
    )

    const demoPasswordHash = await bcrypt.hash(DEMO_PASSWORD, BCRYPT_ROUNDS)

    await upsertUser(client, {
      role: 'superadmin',
      fullName: 'Super Admin',
      email: 'superadmin@klnda.cm',
      passwordHash: demoPasswordHash,
    })

    const ownerId = await upsertUser(client, {
      role: 'business_owner',
      fullName: 'Chantal Mballa',
      email: 'contact@saloneclat.cm',
      phoneE164: CONTACT_INFO.phone,
      phoneVerified: true,
      passwordHash: demoPasswordHash,
    })

    // Same demo client already referenced in src/features/auth/lib/demoBackend.ts
    // (PHONE_VERIFIED_DEMO_EMAILS) and named after AuthPage's own placeholder ("Aïcha Nkomo").
    await upsertUser(client, {
      role: 'client',
      fullName: 'Aïcha Nkomo',
      email: 'aicha@klnda.cm',
      phoneE164: '+237699412008',
      phoneVerified: true,
      passwordHash: demoPasswordHash,
    })

    const coiffureCategoryId = categoryIds.get('coiffure-tresses')
    if (!coiffureCategoryId) throw new Error('coiffure-tresses category was not seeded')

    // Matches src/features/booking/data.ts's "salon-eclat" slug exactly, so the booking page
    // resolves to this same business once it reads from the API instead of that mock catalog.
    const businessResult = await client.query<{ id: string }>(
      `INSERT INTO businesses (
         public_ref, slug, owner_user_id, legal_name, category_id, address, area, city,
         phone_e164, email, owner_full_name, kyc_status, kyc_submitted_at, kyc_reviewed_at, kyc_reviewed_by
       )
       VALUES ('KL-1187', 'salon-eclat', $1, 'Salon Éclat', $2, 'Rue Njo-Njo', 'Bonapriso', 'Douala',
               $3, $4, 'Chantal Mballa', 'VALIDE', now(), now(), $1)
       ON CONFLICT (slug) DO UPDATE SET legal_name = EXCLUDED.legal_name
       RETURNING id`,
      [ownerId, coiffureCategoryId, CONTACT_INFO.phone, 'contact@saloneclat.cm'],
    )
    const businessId = firstRow(businessResult).id

    // Same three services and prices as src/features/booking/data.ts's demo catalog.
    const services = [
      { name: 'Diagnostic capillaire', description: 'Échange rapide, aucune préparation nécessaire.', durationMinutes: 30, priceXaf: 0 },
      { name: 'Coloration & brushing', description: 'Application, temps de pose, brushing inclus.', durationMinutes: 45, priceXaf: 15000 },
      { name: 'Coupe & coiffage', description: 'Lavage, coupe, mise en forme. Acompte de 5 000 FCFA.', durationMinutes: 60, priceXaf: 20000 },
    ]
    for (const [index, service] of services.entries()) {
      await client.query(
        `INSERT INTO services (business_id, name, description, duration_minutes, price_xaf, position)
         SELECT $1, $2, $3, $4, $5, $6
         WHERE NOT EXISTS (SELECT 1 FROM services WHERE business_id = $1 AND name = $2)`,
        [businessId, service.name, service.description, service.durationMinutes, service.priceXaf, index],
      )
    }

    // Mon-Sat 09:00-18:00, closed Sunday — illustrative, not sourced from a specific mockup.
    for (let weekday = 0; weekday <= 6; weekday++) {
      const isClosed = weekday === 6
      await client.query(
        `INSERT INTO business_hours (business_id, weekday, is_closed, opens_at, closes_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (business_id, weekday) DO NOTHING`,
        [businessId, weekday, isClosed, isClosed ? null : '09:00', isClosed ? null : '18:00'],
      )
    }

    // KYC validation starts the trial (spec §10.2) — kept consistent with kyc_status = 'VALIDE' above.
    await client.query(
      `INSERT INTO subscriptions (business_id, plan, status, amount_xaf, trial_started_at, trial_ends_at)
       SELECT $1, 'trial', 'ESSAI', 0, now(), now() + interval '14 days'
       WHERE NOT EXISTS (SELECT 1 FROM subscriptions WHERE business_id = $1)`,
      [businessId],
    )

    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
    await pool.end()
  }

  console.log('Seed complete.\n')
  console.log('Dev-only credentials (rotate before any production use):')
  console.log(`  superadmin@klnda.cm / business_owner: contact@saloneclat.cm / client: aicha@klnda.cm`)
  console.log(`  password: ${DEMO_PASSWORD}`)
  console.log(`  superadmin code: ${DEMO_SUPERADMIN_CODE}`)
}

async function upsertUser(
  client: import('pg').PoolClient,
  user: { role: string; fullName: string; email: string; phoneE164?: string; phoneVerified?: boolean; passwordHash: string },
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO users (role, full_name, email, phone_e164, phone_verified_at, password_hash, cgu_accepted_at)
     VALUES ($1, $2, $3, $4, CASE WHEN $5 THEN now() ELSE NULL END, $6, now())
     ON CONFLICT (email) WHERE deleted_at IS NULL DO UPDATE SET full_name = EXCLUDED.full_name
     RETURNING id`,
    [user.role, user.fullName, user.email, user.phoneE164 ?? null, user.phoneVerified ?? false, user.passwordHash],
  )
  return firstRow(result).id
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
