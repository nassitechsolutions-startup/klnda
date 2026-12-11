import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { requireAdmin } from '../lib/adminAuth.js'
import { Errors } from '../lib/errors.js'
import { findRegistryMatches, REGISTRY_MIN_COMPARABLE_LENGTH, sharesNumberWithBannedSql } from '../lib/registryNumbers.js'
import { queueCalendarSync } from '../lib/google/calendarSync.js'
import { notifyAppointmentCancelledByBusiness } from '../lib/notifications/appointmentNotices.js'
import {
  notifyBusinessBanned,
  notifyBusinessSuspended,
  notifyKycApproved,
  notifyKycRejected,
} from '../lib/notifications/businessNotices.js'
import type { KycDocumentStore } from '../lib/kycDocuments.js'
import { ensureTrialSubscription, startTrialAtValidation } from '../lib/subscriptions.js'
import { rejectBusinessBodySchema, suspendBusinessBodySchema } from '../lib/validation.js'

interface AdminBusinessRoutesOptions extends FastifyPluginOptions {
  db: Queryable
  kycDocumentStore: KycDocumentStore
}

type KycStatus = 'ATTENTE' | 'VALIDE' | 'REJETE' | 'SUSPENDU' | 'BANNI'
const KYC_STATUSES: KycStatus[] = ['ATTENTE', 'VALIDE', 'REJETE', 'SUSPENDU', 'BANNI']

interface BusinessListRow {
  id: string
  public_ref: string
  legal_name: string
  city: string
  kyc_status: KycStatus
  kyc_submitted_at: Date | null
  created_at: Date
  category_name_fr: string
  category_name_en: string
  category_other: string | null
  logo_url: string | null
  banner_url: string | null
  /** Shares its RCCM or NIU with a banned or suspended business (lib/registryNumbers.ts). */
  registry_alert?: boolean
}

interface BusinessDetailRow extends BusinessListRow {
  address: string
  area: string
  owner_full_name: string
  phone_e164: string
  email: string
  rccm: string | null
  niu: string | null
  kyc_reason: string | null
  kyc_reviewed_at: Date | null
  suspended_until: Date | null
}

interface KycDocumentRow {
  kind: 'RCCM' | 'NIU'
  file_url: string
  mime_type: string
  size_bytes: number
  submission_no: number
  uploaded_at: Date
}

function serializeListRow(row: BusinessListRow) {
  return {
    id: row.id,
    publicRef: row.public_ref,
    legalName: row.legal_name,
    city: row.city,
    kycStatus: row.kyc_status,
    registeredAt: (row.kyc_submitted_at ?? row.created_at).toISOString(),
    // For "Autre", the kind of business the owner named: a hint of a category worth creating.
    category: { nameFr: row.category_name_fr, nameEn: row.category_name_en, other: row.category_other },
    registryAlert: row.registry_alert === true,
    // The images the business uploaded, shown in the back-office as the clients see them.
    logoUrl: row.logo_url,
    bannerUrl: row.banner_url,
  }
}

// spec §9.4: motifs pré-remplis, obligatoires pour rejeter/suspendre — target_type/target_id/
// target_label are what the (still-to-come) "Modération" section's unified log reads from.
async function logModerationAction(
  db: Queryable,
  actorUserId: string,
  action: 'validate' | 'reject' | 'suspend' | 'reactivate' | 'ban',
  businessId: string,
  businessName: string,
  reason: string | null,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  await db.query(
    `INSERT INTO moderation_log (actor_user_id, action, target_type, target_id, target_label, reason, metadata)
     VALUES ($1, $2, 'business', $3, $4, $5, $6)`,
    [actorUserId, action, businessId, businessName, reason, JSON.stringify(metadata)],
  )
}

export async function adminBusinessRoutes(fastify: FastifyInstance, opts: AdminBusinessRoutesOptions) {
  const { db, kycDocumentStore } = opts

  // spec §9.4: "File d'attente triée, filtres par statut, recherche par nom/ville/catégorie."
  // Counts are computed over the whole (unsearched) set so the status pills stay stable while
  // typing a search query — mirrors the reference mockup's own bizFilters behavior.
  fastify.get('/', async (request: FastifyRequest<{ Querystring: { status?: string; q?: string } }>, reply: FastifyReply) => {
    await requireAdmin(db, request)
    const statusFilter = request.query.status && KYC_STATUSES.includes(request.query.status as KycStatus) ? (request.query.status as KycStatus) : undefined
    const q = (request.query.q ?? '').trim()

    const conditions = ['b.deleted_at IS NULL']
    const params: unknown[] = []
    if (statusFilter) {
      params.push(statusFilter)
      conditions.push(`b.kyc_status = $${params.length}`)
    }
    if (q) {
      params.push(`%${q}%`)
      conditions.push(`(b.legal_name ILIKE $${params.length} OR b.city ILIKE $${params.length} OR c.name_fr ILIKE $${params.length} OR c.name_en ILIKE $${params.length})`)
    }

    const [listResult, countsResult] = await Promise.all([
      db.query<BusinessListRow>(
        `SELECT b.id, b.public_ref, b.legal_name, b.city, b.kyc_status, b.kyc_submitted_at, b.created_at,
                b.logo_url, b.banner_url, c.name_fr AS category_name_fr, c.name_en AS category_name_en, b.category_other,
                ${sharesNumberWithBannedSql('b', String(REGISTRY_MIN_COMPARABLE_LENGTH))} AS registry_alert
         FROM businesses b
         JOIN business_categories c ON c.id = b.category_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY b.created_at DESC`,
        params,
      ),
      db.query<{ kyc_status: KycStatus; count: string }>(
        `SELECT kyc_status, count(*) FROM businesses WHERE deleted_at IS NULL GROUP BY kyc_status`,
      ),
    ])

    const counts: Record<string, number> = { all: 0 }
    for (const status of KYC_STATUSES) counts[status] = 0
    for (const row of countsResult.rows) {
      counts[row.kyc_status] = Number(row.count)
      counts.all = (counts.all ?? 0) + Number(row.count)
    }

    reply.send({ businesses: listResult.rows.map(serializeListRow), counts })
  })

  fastify.get('/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    await requireAdmin(db, request)
    const result = await db.query<BusinessDetailRow>(
      `SELECT b.id, b.public_ref, b.legal_name, b.city, b.address, b.area, b.owner_full_name, b.phone_e164, b.email,
              b.rccm, b.niu, b.kyc_status, b.kyc_submitted_at, b.kyc_reviewed_at, b.kyc_reason, b.suspended_until,
              b.created_at, b.logo_url, b.banner_url, c.name_fr AS category_name_fr, c.name_en AS category_name_en, b.category_other
       FROM businesses b
       JOIN business_categories c ON c.id = b.category_id
       WHERE b.id = $1 AND b.deleted_at IS NULL`,
      [request.params.id],
    )
    const business = result.rows[0]
    if (!business) throw Errors.notFound()

    const registryMatches = await findRegistryMatches(db, business.id)
    const docsResult = await db.query<KycDocumentRow>(
      `SELECT kind, file_url, mime_type, size_bytes, submission_no, uploaded_at FROM kyc_documents
       WHERE business_id = $1 AND superseded_at IS NULL ORDER BY kind`,
      [business.id],
    )

    reply.send({
      ...serializeListRow(business),
      registryAlert: registryMatches.some((m) => m.alert),
      // Other businesses that declared the same RCCM or NIU: a banned one coming back under a new
      // account is the case this is for (spec §9.6). Shared numbers can be legitimate (a second
      // outlet of the same company, §2), so only banned or suspended matches are an alert.
      registryMatches,
      address: business.address,
      area: business.area,
      ownerFullName: business.owner_full_name,
      phone: business.phone_e164,
      email: business.email,
      rccm: business.rccm,
      niu: business.niu,
      createdAt: business.created_at.toISOString(),
      kycReviewedAt: business.kyc_reviewed_at?.toISOString() ?? null,
      kycReason: business.kyc_reason,
      suspendedUntil: business.suspended_until?.toISOString() ?? null,
      // Signed URLs valid for a few minutes (lib/kycDocuments.ts): the review screen fetches fresh
      // ones on every load, and a link copied out of it stops working on its own.
      documents: await Promise.all(
        docsResult.rows.map(async (d) => ({
          kind: d.kind,
          fileUrl: await kycDocumentStore.readUrl({ reference: d.file_url, mimeType: d.mime_type }),
          mimeType: d.mime_type,
          sizeBytes: d.size_bytes,
          submissionNo: d.submission_no,
          uploadedAt: d.uploaded_at.toISOString(),
        })),
      ),
    })
  })

  // spec §9.4: "et l'essai gratuit démarre (§10.2)" — the only place a real (non-fallback) trial
  // subscription gets created. Journal: "RCCM et NIU conformes."
  fastify.post('/:id/validate', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const result = await db.query<{ id: string; legal_name: string; kyc_status: KycStatus }>(
      'SELECT id, legal_name, kyc_status FROM businesses WHERE id = $1 AND deleted_at IS NULL',
      [request.params.id],
    )
    const business = result.rows[0]
    if (!business) throw Errors.notFound()
    if (business.kyc_status === 'VALIDE') throw Errors.invalidTransition()

    await db.query(
      `UPDATE businesses SET kyc_status = 'VALIDE', kyc_reviewed_at = now(), kyc_reviewed_by = $1, kyc_reason = NULL,
              suspended_until = NULL, updated_at = now()
       WHERE id = $2`,
      [admin.id, business.id],
    )
    // §10.2: the trial starts at the first validation, in full. A later one (a business validated,
    // rejected, then validated again) keeps the trial it already had.
    const validatedBefore = await db.query("SELECT 1 FROM moderation_log WHERE action = 'validate' AND target_id = $1 LIMIT 1", [business.id])
    if (validatedBefore.rowCount === 0) await startTrialAtValidation(db, business.id)
    else await ensureTrialSubscription(db, business.id)
    await logModerationAction(db, admin.id, 'validate', business.id, business.legal_name, 'RCCM et NIU conformes.')

    // §15: the owner is told the trial has started and the page can be published (§10.2).
    await notifyKycApproved(db, business.id, request.log)

    // What this action queued goes out now, before the answer (worker.ts deliverNow).

    await request.sendQueuedMessages()

    reply.send({ id: business.id, kycStatus: 'VALIDE' })
  })

  // spec §9.4: "motif obligatoire, envoyé par e-mail, redépôt possible."
  fastify.post('/:id/reject', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const body = rejectBusinessBodySchema.parse(request.body)
    if (!body.reason.trim()) throw Errors.validation('reason', 'REQUIRED')

    const result = await db.query<{ id: string; legal_name: string }>('SELECT id, legal_name FROM businesses WHERE id = $1 AND deleted_at IS NULL', [
      request.params.id,
    ])
    const business = result.rows[0]
    if (!business) throw Errors.notFound()

    // Only a file under review can be rejected (decision of 2026-12-11). A validated business keeps
    // its subscription and its clients; taking it off the platform is a suspension, which says how
    // long and can be lifted. Rejecting one used to leave a REJETE business whose paid subscription
    // still ran. The status is checked in the UPDATE itself, so two clicks cannot both pass.
    const rejected = await db.query(
      `UPDATE businesses SET kyc_status = 'REJETE', kyc_reviewed_at = now(), kyc_reviewed_by = $1, kyc_reason = $2,
              suspended_until = NULL, updated_at = now()
       WHERE id = $3 AND kyc_status = 'ATTENTE'`,
      [admin.id, body.reason.trim(), business.id],
    )
    if (rejected.rowCount !== 1) throw Errors.invalidTransition()
    await logModerationAction(db, admin.id, 'reject', business.id, business.legal_name, body.reason.trim())

    // §15/§9.4: the reason is mandatory precisely so the owner knows what to fix before
    // resubmitting, so it travels with the notice. Keyed on the submission number, since §9.3
    // allows a resubmission and each round deserves its own message.
    const submission = await db.query<{ submission_no: number }>(
      'SELECT max(submission_no) AS submission_no FROM kyc_documents WHERE business_id = $1 AND superseded_at IS NULL',
      [business.id],
    )
    await notifyKycRejected(db, business.id, body.reason.trim(), submission.rows[0]?.submission_no ?? 1, request.log)

    // What this action queued goes out now, before the answer (worker.ts deliverNow).

    await request.sendQueuedMessages()

    reply.send({ id: business.id, kycStatus: 'REJETE' })
  })

  // spec §9.4: "motif obligatoire + durée : 7 jours | 30 jours | Jusqu'à révision." NULL
  // suspended_until is what "jusqu'à révision" means (§5.3's own comment on the column).
  fastify.post('/:id/suspend', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const body = suspendBusinessBodySchema.parse(request.body)
    if (!body.reason.trim()) throw Errors.validation('reason', 'REQUIRED')

    const result = await db.query<{ id: string; legal_name: string }>('SELECT id, legal_name FROM businesses WHERE id = $1 AND deleted_at IS NULL', [
      request.params.id,
    ])
    const business = result.rows[0]
    if (!business) throw Errors.notFound()

    const suspendedUntil = body.duration === 'inf' ? null : new Date(Date.now() + Number(body.duration) * 86_400_000)

    // Only a validated business (or one already suspended, to change the duration) can be
    // suspended. A suspension ends by returning to VALIDE (lib/suspension.ts); placed on a file
    // still under review or rejected, its end would hand out a validation nobody gave. In the
    // WHERE clause rather than checked first, so a concurrent change of status cannot slip past.
    const updated = await db.query(
      `UPDATE businesses SET kyc_status = 'SUSPENDU', kyc_reviewed_at = now(), kyc_reviewed_by = $1, kyc_reason = $2,
              suspended_until = $3, updated_at = now()
       WHERE id = $4 AND kyc_status IN ('VALIDE', 'SUSPENDU')`,
      [admin.id, body.reason.trim(), suspendedUntil, business.id],
    )
    if (updated.rowCount === 0) throw Errors.invalidTransition()
    await logModerationAction(db, admin.id, 'suspend', business.id, business.legal_name, body.reason.trim(), { duration: body.duration })

    // §15: reason and duration both, which §9.4 requires. A null `suspendedUntil` is
    // "jusqu'à révision" and the template renders that differently from a dated suspension.
    await notifyBusinessSuspended(db, business.id, body.reason.trim(), suspendedUntil, request.log)

    // What this action queued goes out now, before the answer (worker.ts deliverNow).

    await request.sendQueuedMessages()

    reply.send({ id: business.id, kycStatus: 'SUSPENDU' })
  })

  // spec §9.5 point 4: "levée par un admin". Back to VALIDE, which is the only state a suspension
  // can have been placed on. A timed suspension that has already run out is lifted too (it is
  // over in effect; this settles the column), so the admin is not told "nothing to lift" about a
  // business the list still shows as suspended.
  fastify.post('/:id/reactivate', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const updated = await db.query<{ id: string; legal_name: string }>(
      `UPDATE businesses SET kyc_status = 'VALIDE', kyc_reason = NULL, suspended_until = NULL,
              kyc_reviewed_at = now(), kyc_reviewed_by = $1, updated_at = now()
       WHERE id = $2 AND deleted_at IS NULL AND kyc_status = 'SUSPENDU'
       RETURNING id, legal_name`,
      [admin.id, request.params.id],
    )
    const business = updated.rows[0]
    if (!business) {
      const exists = await db.query('SELECT 1 FROM businesses WHERE id = $1 AND deleted_at IS NULL', [request.params.id])
      throw exists.rows.length ? Errors.invalidTransition() : Errors.notFound()
    }
    await logModerationAction(db, admin.id, 'reactivate', business.id, business.legal_name, null)
    reply.send({ id: business.id, kycStatus: 'VALIDE' })
  })

  // spec §9.6: irreversible. The typed BANNIR/BAN confirmation is a client-side speed bump, not
  // a security control (same philosophy as the pro side's own RESILIER confirmation) — no body
  // to validate here, requireAdmin is what actually authorizes this.
  // 1. upcoming appointments cancelled (§9.6 #1) — clients aren't actually notified yet, no
  //    notification system exists in this codebase to send that with.
  // 2. public page / booking link 404 — already automatic: loadVisibleBusiness/loadOwnedBusiness
  //    both gate on banned_at IS NULL, no extra code needed here.
  // 3. pending Mobile Money refunds "must be handled manually" (§9.6 #3) — there's no finance
  //    task system to produce a real task in, so this moderation_log entry (which the admin UI's
  //    own journal already surfaces) is the manual-review trail for now.
  fastify.post('/:id/ban', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const result = await db.query<{ id: string; legal_name: string; kyc_status: KycStatus }>(
      'SELECT id, legal_name, kyc_status FROM businesses WHERE id = $1 AND deleted_at IS NULL',
      [request.params.id],
    )
    const business = result.rows[0]
    if (!business) throw Errors.notFound()
    if (business.kyc_status === 'BANNI') throw Errors.invalidTransition()

    await db.query(
      `UPDATE businesses SET kyc_status = 'BANNI', banned_at = now(), kyc_reviewed_at = now(), kyc_reviewed_by = $1, updated_at = now()
       WHERE id = $2`,
      [admin.id, business.id],
    )
    const cancelled = await db.query<{ id: string }>(
      `WITH cancelled AS (
         UPDATE appointments SET status = 'ANNULE', cancelled_at = now(), cancelled_by = 'admin'
         WHERE business_id = $1 AND status IN ('EN_ATTENTE','CONFIRME','MODIFIE') AND starts_at > now()
         RETURNING id
       ), logged AS (
         INSERT INTO appointment_events (appointment_id, actor_type, actor_user_id, to_status, reason)
         SELECT id, 'admin', $2, 'ANNULE', 'Entreprise bannie' FROM cancelled
         RETURNING appointment_id
       )
       SELECT appointment_id AS id FROM logged`,
      [business.id, admin.id],
    )
    await logModerationAction(db, admin.id, 'ban', business.id, business.legal_name, null)
    await queueCalendarSync(db, cancelled.rows.map((r) => r.id), request.log)

    // §15: the owner learns the ban is final (§9.6).
    await notifyBusinessBanned(db, business.id, 'Entreprise bannie', request.log)

    // §9.6 #1: every client holding an upcoming appointment was expecting to turn up, and the ban
    // just cancelled it. Sequential rather than concurrent: this is a handful of rows at most, and
    // one failure must not take the others down — each notice swallows its own error.
    for (const appointment of cancelled.rows) {
      await notifyAppointmentCancelledByBusiness(db, appointment.id, 'Entreprise bannie', request.log)
    }

    // What this action queued goes out now, before the answer (worker.ts deliverNow).

    await request.sendQueuedMessages()

    reply.send({ id: business.id, kycStatus: 'BANNI' })
  })
}
