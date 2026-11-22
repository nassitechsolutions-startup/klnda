import { randomUUID } from 'node:crypto'
import type { FastifyBaseLogger, FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import type { ImageStore } from '../lib/imageStore.js'
import type { KycDocumentStore } from '../lib/kycDocuments.js'
import { isUniqueViolation } from '../lib/pgErrors.js'
import { ownerHasBusiness } from '../lib/businesses.js'
import { Errors } from '../lib/errors.js'
import { notifyKycSubmitted } from '../lib/notifications/businessNotices.js'
import { requireSessionUser } from '../lib/sessions.js'
import { onboardingDraftBodySchema, onboardingSubmitBodySchema, validateEmailField } from '../lib/validation.js'
import { requireDocument, validateDocument, validateLogo } from '../lib/kycFiles.js'

interface ProOnboardingRoutesOptions extends FastifyPluginOptions {
  db: Queryable
  imageStore: ImageStore
  kycDocumentStore: KycDocumentStore
}

/**
 * Best effort: the submission has already failed and that is the error the caller gets. A file
 * that cannot be deleted is logged by reference — never by content — so it can be removed by hand.
 */
async function discardStoredFiles({
  imageStore,
  kycDocumentStore,
  images,
  documents,
  log,
}: {
  imageStore: ImageStore
  kycDocumentStore: KycDocumentStore
  images: string[]
  documents: string[]
  log: FastifyBaseLogger
}): Promise<void> {
  for (const url of images) {
    await imageStore.remove(url).catch(() => log.error({ url }, 'could not delete an image left by a failed submission'))
  }
  for (const reference of documents) {
    await kycDocumentStore
      .remove(reference)
      .catch(() => log.error({ reference }, 'could not delete a KYC document left by a failed submission'))
  }
}

// Unlike the client phone step (§6.3, country code and 9-digit number as two separate fields),
// the onboarding form's single "Téléphone" field shows the full international number as its own
// placeholder ("+237 6 99 12 34 56") — so this accepts either the bare 9 digits or the same
// number already carrying the +237 prefix, both collapsing to one normalized E.164 value.
function normalizeCmPhone(raw: string): string | null {
  let digits = raw.replace(/\D/g, '')
  if (digits.startsWith('237') && digits.length === 12) digits = digits.slice(3)
  return digits.length === 9 && digits.startsWith('6') ? digits : null
}

interface DraftRow {
  step1: Record<string, string>
  rccm_data_url: string | null
  rccm_mime_type: string | null
  rccm_size_bytes: number | null
  niu_data_url: string | null
  niu_mime_type: string | null
  niu_size_bytes: number | null
  logo_data_url: string | null
  updated_at: Date
}

function fileOf(dataUrl: string | null, mimeType: string | null, sizeBytes: number | null) {
  return dataUrl ? { dataUrl, mimeType, sizeBytes } : null
}

function slugify(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return base || 'salon'
}

async function generateUniqueSlug(db: Queryable, name: string): Promise<string> {
  const base = slugify(name)
  for (let attempt = 0; attempt < 30; attempt++) {
    const candidate = attempt === 0 ? base : `${base}-${attempt + 1}`
    const existing = await db.query('SELECT 1 FROM businesses WHERE slug = $1', [candidate])
    if (existing.rows.length === 0) return candidate
  }
  return `${base}-${Date.now()}`
}

export async function proOnboardingRoutes(fastify: FastifyInstance, opts: ProOnboardingRoutesOptions) {
  const { db, imageStore, kycDocumentStore } = opts

  // spec §9.0/§16: "POST /api/pro/onboarding -- brouillon des étapes 1 et 2".
  //
  // The wizard allows free backward navigation across three steps, so the owner's work has to
  // survive a closed tab. One draft per owner, overwritten on every save: a draft is a resumable
  // position, not a history.
  fastify.post('/', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireSessionUser(db, request)
    if (user.role !== 'business_owner') throw Errors.forbidden()
    // Nothing left to draft once the dossier exists (§17 #31: one business per owner). Accepting
    // a save here would imply the submitted dossier can still be edited through this endpoint;
    // §9.3's resubmit flow is the real way back in.
    if (await ownerHasBusiness(db, user.id)) throw Errors.invalidTransition()

    const body = onboardingDraftBodySchema.parse(request.body)

    // Files are checked as strictly as at submit time. Being lenient here would only move the
    // rejection later while storing the oversized document in the meantime - the opposite of
    // what the limit is for.
    const rccm = validateDocument(body.rccm, 'rccm')
    const niu = validateDocument(body.niu, 'niu')
    validateLogo(body.logo)

    // Built field by field rather than from the parsed body, so the stored jsonb holds exactly
    // step 1's own fields and nothing a caller invented.
    const step1 = {
      name: body.name ?? '',
      categorySlug: body.categorySlug ?? '',
      phone: body.phone ?? '',
      address: body.address ?? '',
      area: body.area ?? '',
      city: body.city ?? '',
      email: body.email ?? '',
      rccmNumber: body.rccmNumber ?? '',
      niuNumber: body.niuNumber ?? '',
    }

    await db.query(
      `INSERT INTO onboarding_drafts (
         owner_user_id, step1, rccm_data_url, rccm_mime_type, rccm_size_bytes,
         niu_data_url, niu_mime_type, niu_size_bytes, logo_data_url
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (owner_user_id) DO UPDATE SET
         step1 = EXCLUDED.step1,
         rccm_data_url = EXCLUDED.rccm_data_url,
         rccm_mime_type = EXCLUDED.rccm_mime_type,
         rccm_size_bytes = EXCLUDED.rccm_size_bytes,
         niu_data_url = EXCLUDED.niu_data_url,
         niu_mime_type = EXCLUDED.niu_mime_type,
         niu_size_bytes = EXCLUDED.niu_size_bytes,
         logo_data_url = EXCLUDED.logo_data_url,
         updated_at = now()`,
      [
        user.id,
        JSON.stringify(step1),
        body.rccm?.dataUrl ?? null,
        rccm?.mimeType ?? null,
        rccm?.bytes.length ?? null,
        body.niu?.dataUrl ?? null,
        niu?.mimeType ?? null,
        niu?.bytes.length ?? null,
        body.logo?.dataUrl ?? null,
      ],
    )

    reply.code(204).send()
  })

  // Not in §16's list, but a draft that cannot be read back is not a draft: the wizard has to
  // restore the owner's own values, including the two uploads, because /submit requires both
  // files and would otherwise ask for them again - which is exactly what the draft exists to
  // avoid. Scoped to the session owner's own row, so the data URLs it returns are the caller's
  // own documents.
  fastify.get('/', async (request: FastifyRequest) => {
    const user = await requireSessionUser(db, request)
    if (user.role !== 'business_owner') throw Errors.forbidden()

    const result = await db.query<DraftRow>(
      `SELECT step1, rccm_data_url, rccm_mime_type, rccm_size_bytes,
              niu_data_url, niu_mime_type, niu_size_bytes, logo_data_url, updated_at
         FROM onboarding_drafts WHERE owner_user_id = $1`,
      [user.id],
    )
    const row = result.rows[0]
    if (!row) throw Errors.notFound()

    return {
      step1: row.step1,
      rccm: fileOf(row.rccm_data_url, row.rccm_mime_type, row.rccm_size_bytes),
      niu: fileOf(row.niu_data_url, row.niu_mime_type, row.niu_size_bytes),
      logo: row.logo_data_url ? { dataUrl: row.logo_data_url } : null,
      updatedAt: row.updated_at,
    }
  })

  // spec §9.0: creates the businesses row (kyc_status = ATTENTE) and its two KYC documents in one
  // go — the wizard's own steps are a frontend-only concern, this is the single submission at the
  // end of step 3. One business per owner account (§17 #31): a second submission is rejected.
  fastify.post('/submit', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireSessionUser(db, request)
    if (user.role !== 'business_owner') throw Errors.forbidden()
    if (await ownerHasBusiness(db, user.id)) throw Errors.invalidTransition()

    const body = onboardingSubmitBodySchema.parse(request.body)
    if (!body.name.trim()) throw Errors.validation('name', 'REQUIRED')

    const categoryResult = await db.query<{ id: number }>('SELECT id FROM business_categories WHERE slug = $1 AND is_active = true', [
      body.categorySlug,
    ])
    const categoryId = categoryResult.rows[0]?.id
    if (!categoryId) throw Errors.validation('categorySlug', 'INVALID')

    const normalizedPhone = normalizeCmPhone(body.phone)
    if (!normalizedPhone) throw Errors.validation('phone', 'PHONE_INVALID')
    if (!body.address.trim()) throw Errors.validation('address', 'REQUIRED')
    if (!body.area.trim()) throw Errors.validation('area', 'REQUIRED')
    if (!body.city.trim()) throw Errors.validation('city', 'REQUIRED')
    const emailError = validateEmailField(body.email)
    if (emailError) throw Errors.validation('email', emailError)

    const rccm = requireDocument(body.rccm, 'rccm')
    const niu = requireDocument(body.niu, 'niu')
    if (!body.rccmNumber.trim()) throw Errors.validation('rccmNumber', 'REQUIRED')
    if (!body.niuNumber.trim()) throw Errors.validation('niuNumber', 'REQUIRED')

    const logo = validateLogo(body.logo)

    const slug = await generateUniqueSlug(db, body.name.trim())
    const refResult = await db.query<{ n: string }>("SELECT nextval('businesses_public_ref_seq') AS n")
    const publicRef = `KL-${refResult.rows[0]?.n}`

    // The id is chosen here rather than by the database so the files can be stored under it
    // *before* any row exists. The other order would leave a business without its documents when
    // an upload fails — and one business per owner means the owner could never submit again.
    const businessId = randomUUID()

    // Uploaded first, then written. The three uploads are independent, so they run together, and
    // every one that succeeded is recorded before anything is decided: if any of them failed, or
    // the write below fails, all the stored files are deleted. A refused submission therefore never
    // leaves an identity document in the bucket with no row pointing at it, and so no retention
    // rule ever reaching it.
    const uploads = await Promise.allSettled([
      kycDocumentStore.save({ businessId, kind: 'RCCM', mimeType: rccm.mimeType, bytes: rccm.bytes }),
      kycDocumentStore.save({ businessId, kind: 'NIU', mimeType: niu.mimeType, bytes: niu.bytes }),
      logo ? imageStore.put({ kind: 'logo', businessId, contentType: logo.mimeType, bytes: logo.bytes }).then((stored) => stored.url) : null,
    ])
    const [rccmUpload, niuUpload, logoUpload] = uploads
    const storedDocuments = [rccmUpload, niuUpload].flatMap((upload) => (upload.status === 'fulfilled' ? [upload.value] : []))
    const storedImages = logoUpload.status === 'fulfilled' && logoUpload.value ? [logoUpload.value] : []
    const discard = () => discardStoredFiles({ imageStore, kycDocumentStore, images: storedImages, documents: storedDocuments, log: request.log })

    if (rccmUpload.status !== 'fulfilled' || niuUpload.status !== 'fulfilled' || logoUpload.status !== 'fulfilled') {
      await discard()
      throw uploads.find((upload) => upload.status === 'rejected')?.reason
    }

    // Every row of the submission in ONE statement, which Postgres runs as a single implicit
    // transaction: the business, its two documents, its default hours, and the draft's removal.
    // As separate statements, a failure after the business row left a business without its
    // documents — and one business per owner meant that owner could never submit again. Same
    // pattern, and same reason not to use BEGIN/COMMIT, as lib/paymentsStore.ts.
    //
    // spec §8.3 defaults for the hours: Mon-Sat 08:00-19:00, Sunday (weekday 6) closed. Reopening a
    // closed day resets to this same default, so the two share one shape.
    try {
      await db.query(
        `WITH business AS (
           INSERT INTO businesses (
             id, public_ref, slug, owner_user_id, legal_name, category_id, address, area, city,
             phone_e164, email, owner_full_name, logo_url, rccm, niu, kyc_status, kyc_submitted_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'ATTENTE', now())
           RETURNING id
         ), documents AS (
           INSERT INTO kyc_documents (business_id, kind, file_url, mime_type, size_bytes)
           SELECT business.id, d.kind::kyc_doc_kind, d.file_url, d.mime_type, d.size_bytes
             FROM business,
                  (VALUES ('RCCM', $16::text, $17::text, $18::int), ('NIU', $19::text, $20::text, $21::int))
                    AS d (kind, file_url, mime_type, size_bytes)
         ), hours AS (
           INSERT INTO business_hours (business_id, weekday, is_closed, opens_at, closes_at)
           SELECT business.id, weekday, weekday = 6,
                  CASE WHEN weekday = 6 THEN NULL ELSE TIME '08:00' END,
                  CASE WHEN weekday = 6 THEN NULL ELSE TIME '19:00' END
             FROM business, generate_series(0, 6) AS weekday
         ), draft AS (
           -- Served its purpose: leaving it would keep a second copy of both documents for a
           -- dossier already under review, which the owner can no longer reach anyway.
           DELETE FROM onboarding_drafts WHERE owner_user_id = $4
         )
         SELECT id FROM business`,
        [
          businessId,
          publicRef,
          slug,
          user.id,
          body.name.trim(),
          categoryId,
          body.address.trim(),
          body.area.trim(),
          body.city.trim(),
          `+237${normalizedPhone}`,
          body.email.trim(),
          user.fullName,
          logoUpload.value,
          body.rccmNumber.trim(),
          body.niuNumber.trim(),
          rccmUpload.value,
          rccm.mimeType,
          rccm.bytes.length,
          niuUpload.value,
          niu.mimeType,
          niu.bytes.length,
        ],
      )
    } catch (err) {
      await discard()
      // The check above and this insert are not atomic: a second submission running at the same
      // time passes the check too. The unique index (migration 0016) is what decides; the loser
      // gets the same answer as if it had come second.
      if (isUniqueViolation(err, 'businesses_owner_uniq')) throw Errors.invalidTransition()
      throw err
    }

    // §15/§9.0: the acknowledgement that makes the "réponse sous 48 heures ouvrées" promise
    // somewhere the owner can find it again after closing the confirmation screen. First
    // submission, hence submission_no 1.
    await notifyKycSubmitted(db, businessId, 1, request.log)

    reply.code(201).send({ id: businessId, slug, publicRef })
  })
}
