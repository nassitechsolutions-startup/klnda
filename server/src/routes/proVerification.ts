import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { bookingQrDataUrl, bookingQrModules, bookingUrl, whatsappShareText, type Locale } from '../lib/bookingLink.js'
import { Errors } from '../lib/errors.js'
import { notifyAdminsOfSubmission, notifyKycSubmitted } from '../lib/notifications/businessNotices.js'
import { requirePro } from '../lib/proAuth.js'
import { effectiveKycStatusSql } from '../lib/suspension.js'
import { canResubmit, isBusinessFacingStatus, showsReason, statusDateFor } from '../lib/verification.js'

// What the owner is shown: a timed suspension past its end is over, as everywhere else.
const VERIFICATION_SQL = `SELECT ${effectiveKycStatusSql('businesses')} AS kyc_status, kyc_reason, kyc_submitted_at, kyc_reviewed_at
                            FROM businesses WHERE id = $1`
import { env } from '../env.js'
import type { KycDocumentStore } from '../lib/kycDocuments.js'

interface VerificationRow {
  kyc_status: string
  kyc_reason: string | null
  kyc_submitted_at: Date | null
  kyc_reviewed_at: Date | null
}

interface DocumentRow {
  kind: 'RCCM' | 'NIU'
  file_url: string
  mime_type: string
  submission_no: number
}

/**
 * Only the current submission's documents.
 *
 * `superseded_at IS NULL` matters after a resubmission: §9.3 increments `submission_no` on each
 * redeposit, and a business looking at its file should see what it most recently sent, not the
 * rejected pages alongside them.
 */
const DOCUMENTS_SQL = `
  SELECT kind, file_url, mime_type, submission_no
    FROM kyc_documents
   WHERE business_id = $1 AND superseded_at IS NULL
   ORDER BY kind
`
// Note on that ORDER BY: kind is an enum, and Postgres orders enums by declaration order rather
// than alphabetically. kyc_doc_kind is declared ('RCCM','NIU'), which is the order §9.0 names the
// two pieces in, so this is deliberate and not a missing alphabetical sort.

export interface ProVerificationRoutesOptions extends FastifyPluginOptions {
  db: Queryable
  kycDocumentStore: KycDocumentStore
}

/**
 * The business's own documents, each as a URL its browser can open right now: a short-lived
 * signed URL for a stored document (lib/kycDocuments.ts). Only ever called after requirePro, with
 * rows already scoped to that business.
 */
async function documentsForOwner(store: KycDocumentStore, rows: DocumentRow[]) {
  return Promise.all(
    rows.map(async (document) => ({
      kind: document.kind,
      url: await store.readUrl({ reference: document.file_url, mimeType: document.mime_type }),
      mimeType: document.mime_type,
    })),
  )
}

export async function proVerificationRoutes(fastify: FastifyInstance, opts: ProVerificationRoutesOptions) {
  const { db, kycDocumentStore } = opts

  /**
   * GET /api/pro/booking-link (spec §9.2, §16).
   *
   * The URL is built from APP_URL, never from the request's Host header: the header is
   * attacker-controlled and this string is what a business prints on a flyer.
   */
  fastify.get('/booking-link', async (request: FastifyRequest, reply: FastifyReply) => {
    const { user, business } = await requirePro(db, request)

    // Read here rather than widened onto SessionUser: one endpoint needs it, and adding a column
    // to the shared session query would change what every other route loads on every request.
    const localeResult = await db.query<{ locale: string }>('SELECT locale FROM users WHERE id = $1', [user.id])
    const locale: Locale = localeResult.rows[0]?.locale === 'en' ? 'en' : 'fr'

    const url = bookingUrl(env.appUrl, business.slug)
    reply.send({
      url,
      qrPngDataUrl: await bookingQrDataUrl(url),
      qrModules: bookingQrModules(url),
      businessName: business.legal_name,
      whatsappText: whatsappShareText(locale, business.legal_name, url),
    })
  })

  /** GET /api/pro/verification (spec §9.3, §16). */
  fastify.get('/verification', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(db, request)

    // §15: a resubmission is a new review round, so it gets its own acknowledgement rather than
    // being deduplicated against the first one — hence the submission number in the key.
    const submission = await db.query<{ submission_no: number }>(
      'SELECT max(submission_no) AS submission_no FROM kyc_documents WHERE business_id = $1 AND superseded_at IS NULL',
      [business.id],
    )
    await notifyKycSubmitted(db, business.id, submission.rows[0]?.submission_no ?? 1, request.log)
    // The acknowledgement goes out now rather than at the next queue run. A repeat view queues
    // nothing (the key is per submission), so this is a no-op then.
    await request.sendQueuedMessages()

    const [row, documents] = await Promise.all([
      db.query<VerificationRow>(
        VERIFICATION_SQL,
        [business.id],
      ),
      db.query<DocumentRow>(DOCUMENTS_SQL, [business.id]),
    ])

    const verification = row.rows[0]
    if (!verification) throw Errors.notFound()
    if (!isBusinessFacingStatus(verification.kyc_status)) throw Errors.forbidden()

    const status = verification.kyc_status
    const statusDate = statusDateFor(status, verification.kyc_submitted_at, verification.kyc_reviewed_at)

    reply.send({
      status,
      // Null on an approved file even when the column still holds an older rejection's motive,
      // which would otherwise read as a reason for the approval.
      reason: showsReason(status) ? verification.kyc_reason : null,
      statusDate: statusDate?.toISOString() ?? null,
      canResubmit: canResubmit(status),
      // A signed URL valid for minutes, or a legacy data URL: the client treats it as opaque and
      // only follows it.
      documents: await documentsForOwner(kycDocumentStore, documents.rows),
    })
  })

  /**
   * POST /api/pro/verification/resubmit (spec §9.3, §16).
   *
   * "Le renvoi de dossier repasse automatiquement en ATTENTE ... et incrémente submission_no."
   * No admin action is needed, and no new files are uploaded here: the business corrects what it
   * sends through the onboarding upload, and this is the act of asking for another review.
   */
  fastify.post('/verification/resubmit', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(db, request)

    const current = await db.query<{ kyc_status: string }>(VERIFICATION_SQL, [business.id])
    const status = current.rows[0]?.kyc_status
    if (status === undefined) throw Errors.notFound()
    if (!isBusinessFacingStatus(status)) throw Errors.forbidden()
    // Rejected only. Anything else is a transition the state machine does not have, so it is a
    // 409 rather than a silent no-op that would leave the screen claiming success.
    if (!canResubmit(status)) throw Errors.invalidTransition()
    // A resubmission sends the same documents back for review. Once the retention rule has
    // deleted them (lib/jobs/runJobs.ts, a year after the rejection) there is nothing to review,
    // and putting the dossier back in the queue would show an admin an empty file.
    const currentDocuments = await db.query('SELECT 1 FROM kyc_documents WHERE business_id = $1 AND superseded_at IS NULL LIMIT 1', [business.id])
    if (currentDocuments.rows.length === 0) throw Errors.kycDocumentsExpired()

    await db.query(
      `UPDATE businesses
          SET kyc_status = 'ATTENTE',
              kyc_submitted_at = now(),
              -- Cleared with the status: the old motive described a file that has been replaced,
              -- and leaving it would show a rejection reason on a pending file.
              kyc_reason = NULL,
              kyc_reviewed_at = NULL,
              kyc_reviewed_by = NULL,
              updated_at = now()
        WHERE id = $1`,
      [business.id],
    )

    // submission_no counts review rounds, so it advances on the documents that are about to be
    // looked at again rather than only on ones freshly uploaded.
    await db.query(
      `UPDATE kyc_documents SET submission_no = submission_no + 1 WHERE business_id = $1 AND superseded_at IS NULL`,
      [business.id],
    )
    const round = await db.query<{ submission_no: number }>(
      'SELECT max(submission_no) AS submission_no FROM kyc_documents WHERE business_id = $1 AND superseded_at IS NULL',
      [business.id],
    )
    await notifyAdminsOfSubmission(db, business.id, round.rows[0]?.submission_no ?? 1, request.log)

    const [row, documents] = await Promise.all([
      db.query<VerificationRow>(
        VERIFICATION_SQL,
        [business.id],
      ),
      db.query<DocumentRow>(DOCUMENTS_SQL, [business.id]),
    ])
    const refreshed = row.rows[0]
    if (!refreshed || !isBusinessFacingStatus(refreshed.kyc_status)) throw Errors.notFound()

    reply.send({
      status: refreshed.kyc_status,
      reason: null,
      statusDate: refreshed.kyc_submitted_at?.toISOString() ?? null,
      canResubmit: false,
      documents: await documentsForOwner(kycDocumentStore, documents.rows),
    })
  })
}
