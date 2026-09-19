import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { Queryable } from '../db.js'
import { loadOwnedBusiness } from '../lib/businesses.js'
import { Errors } from '../lib/errors.js'
import { requireSessionUser } from '../lib/sessions.js'
import { onboardingSubmitBodySchema, validateEmailField } from '../lib/validation.js'

interface ProOnboardingRoutesOptions extends FastifyPluginOptions {
  db: Queryable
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

const MAX_DOC_BYTES = 5 * 1024 * 1024
const ALLOWED_DOC_MIME_TYPES = new Set(['application/pdf', 'image/jpeg'])
const ALLOWED_LOGO_MIME_TYPES = new Set(['image/jpeg', 'image/png'])
const DATA_URL_RE = /^data:([^;]+);base64,(.+)$/

interface ParsedDataUrl {
  mimeType: string
  bytes: Buffer
}

function parseDataUrl(dataUrl: string): ParsedDataUrl | null {
  const match = DATA_URL_RE.exec(dataUrl)
  if (!match) return null
  const [, mimeType, base64] = match
  if (!mimeType || !base64) return null
  try {
    return { mimeType, bytes: Buffer.from(base64, 'base64') }
  } catch {
    return null
  }
}

function validateKycFile(file: { dataUrl: string; mimeType: string } | null, field: string): ParsedDataUrl {
  if (!file || !file.dataUrl) throw Errors.validation(field, 'REQUIRED')
  const parsed = parseDataUrl(file.dataUrl)
  if (!parsed) throw Errors.validation(field, 'INVALID')
  if (!ALLOWED_DOC_MIME_TYPES.has(parsed.mimeType)) throw Errors.validation(field, 'INVALID_TYPE')
  if (parsed.bytes.length > MAX_DOC_BYTES) throw Errors.validation(field, 'TOO_LARGE')
  return parsed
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
  const { db } = opts

  // spec §9.0: creates the businesses row (kyc_status = ATTENTE) and its two KYC documents in one
  // go — the wizard's own steps are a frontend-only concern, this is the single submission at the
  // end of step 3. One business per owner account (§17 #31): a second submission is rejected.
  fastify.post('/submit', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireSessionUser(db, request)
    if (user.role !== 'business_owner') throw Errors.forbidden()
    const existing = await loadOwnedBusiness(db, user.id)
    if (existing) throw Errors.invalidTransition()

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

    const rccm = validateKycFile(body.rccm, 'rccm')
    const niu = validateKycFile(body.niu, 'niu')
    const rccmDataUrl = body.rccm?.dataUrl ?? ''
    const niuDataUrl = body.niu?.dataUrl ?? ''
    if (!body.rccmNumber.trim()) throw Errors.validation('rccmNumber', 'REQUIRED')
    if (!body.niuNumber.trim()) throw Errors.validation('niuNumber', 'REQUIRED')

    let logoDataUrl: string | null = null
    if (body.logo?.dataUrl) {
      const logo = parseDataUrl(body.logo.dataUrl)
      if (!logo || !ALLOWED_LOGO_MIME_TYPES.has(logo.mimeType)) throw Errors.validation('logo', 'INVALID')
      logoDataUrl = body.logo.dataUrl
    }

    const slug = await generateUniqueSlug(db, body.name.trim())
    const refResult = await db.query<{ n: string }>("SELECT nextval('businesses_public_ref_seq') AS n")
    const publicRef = `KL-${refResult.rows[0]?.n}`

    // STUB: real object storage (S3/R2/...) isn't wired up yet — the data URL itself is stored as
    // file_url, so kyc_documents.file_url is directly usable by an <img>/<a> today and just needs
    // swapping for a real https URL later, no schema or consumer change required.
    const businessResult = await db.query<{ id: string }>(
      `INSERT INTO businesses (
         public_ref, slug, owner_user_id, legal_name, category_id, address, area, city,
         phone_e164, email, owner_full_name, logo_url, rccm, niu, kyc_status, kyc_submitted_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'ATTENTE', now())
       RETURNING id`,
      [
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
        logoDataUrl,
        body.rccmNumber.trim(),
        body.niuNumber.trim(),
      ],
    )
    const businessId = businessResult.rows[0]?.id
    if (!businessId) throw new Error('business insert returned no row')

    await db.query(
      `INSERT INTO kyc_documents (business_id, kind, file_url, mime_type, size_bytes) VALUES
         ($1, 'RCCM', $2, $3, $4), ($1, 'NIU', $5, $6, $7)`,
      [businessId, rccmDataUrl, rccm.mimeType, rccm.bytes.length, niuDataUrl, niu.mimeType, niu.bytes.length],
    )

    // spec §8.3 defaults: Mon-Sat 08:00-19:00, Sunday closed — reopening a closed day already
    // resets to this same default, so the initial row and that reset share one constant shape.
    for (let weekday = 0; weekday <= 6; weekday++) {
      const isClosed = weekday === 6
      await db.query(`INSERT INTO business_hours (business_id, weekday, is_closed, opens_at, closes_at) VALUES ($1, $2, $3, $4, $5)`, [
        businessId,
        weekday,
        isClosed,
        isClosed ? null : '08:00',
        isClosed ? null : '19:00',
      ])
    }

    reply.code(201).send({ id: businessId, slug, publicRef })
  })
}
