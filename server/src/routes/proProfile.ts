import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import { normalizeCmPhone } from '../lib/cmPhone.js'
import { z } from 'zod'
import type { Queryable } from '../db.js'
import { Errors } from '../lib/errors.js'
import { IMAGE_LIMITS, uploadErrorCode, validateUpload, type ImageKind, type ImageStore } from '../lib/imageStore.js'
import { requirePro, requireWritable } from '../lib/proAuth.js'
import { validateEmailField } from '../lib/validation.js'
import { categoryOtherFor } from '../lib/categories.js'

interface ProfileRow {
  slug: string
  legal_name: string
  category_slug: string
  category_other: string | null
  address: string
  area: string
  city: string
  phone_e164: string
  email: string
  logo_url: string | null
  banner_url: string | null
}

const SELECT_COLUMNS = `
  b.slug, b.legal_name, c.slug AS category_slug, b.category_other, b.address, b.area, b.city,
  b.phone_e164, b.email, b.logo_url, b.banner_url
`

function profileView(row: ProfileRow) {
  return {
    slug: row.slug,
    name: row.legal_name,
    categorySlug: row.category_slug,
    categoryOther: row.category_other,
    address: row.address,
    area: row.area,
    city: row.city,
    phone: row.phone_e164,
    email: row.email,
    logoUrl: row.logo_url,
    bannerUrl: row.banner_url,
  }
}

async function readProfile(db: Queryable, businessId: string): Promise<ProfileRow> {
  const result = await db.query<ProfileRow>(
    `SELECT ${SELECT_COLUMNS} FROM businesses b JOIN business_categories c ON c.id = b.category_id WHERE b.id = $1`,
    [businessId],
  )
  const row = result.rows[0]
  if (!row) throw Errors.notFound()
  return row
}

const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(160),
  categorySlug: z.string().trim().min(1).max(60),
  categoryOther: z.string().max(200).nullable().optional(),
  address: z.string().trim().min(1).max(300),
  area: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(1).max(40),
  email: z.string().trim().min(1).max(320),
})

export interface ProProfileRoutesOptions extends FastifyPluginOptions {
  db: Queryable
  imageStore: ImageStore
}

/**
 * Espace pro › Profil (spec §9.1, §16 GET/PUT /api/pro/profile plus the two uploads).
 *
 * `slug` is returned and never accepted. The booking link of §9.2 is built from it and may
 * already be printed on flyers or pasted into an Instagram bio, so changing it from a profile
 * form would silently break links the business has already handed out.
 *
 * `city` is likewise read-only here: it was set at onboarding and is part of the KYC file an
 * admin validated (§9.4), so moving town is a re-verification, not a field edit.
 */
export async function proProfileRoutes(fastify: FastifyInstance, opts: ProProfileRoutesOptions) {
  const { db, imageStore } = opts

  fastify.get('/profile', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(db, request)
    reply.send(profileView(await readProfile(db, business.id)))
  })

  fastify.put('/profile', async (request: FastifyRequest, reply: FastifyReply) => {
    const { business } = await requirePro(db, request)
    requireWritable(business)
    const body = updateProfileSchema.parse(request.body)

    const emailError = validateEmailField(body.email)
    if (emailError) throw Errors.validation('email', emailError)

    // The same rule and the same stored form as the onboarding: this column is read as E.164.
    const phoneDigits = normalizeCmPhone(body.phone)
    if (!phoneDigits) throw Errors.validation('phone', 'PHONE_INVALID')

    // A hidden category takes no new business, as at sign-up; one already in it keeps it.
    const category = await db.query<{ id: number }>(
      'SELECT id FROM business_categories WHERE slug = $1 AND (is_active OR id = (SELECT category_id FROM businesses WHERE id = $2))',
      [body.categorySlug, business.id],
    )
    const categoryId = category.rows[0]?.id
    if (categoryId === undefined) throw Errors.validation('categorySlug', 'INVALID')
    const categoryOther = categoryOtherFor(body.categorySlug, body.categoryOther)
    if (!categoryOther.ok) throw Errors.validation('categoryOther', 'REQUIRED')

    const updated = await db.query<{ id: string }>(
      `UPDATE businesses
         SET legal_name = $2, category_id = $3, address = $4, area = $5, phone_e164 = $6, email = $7,
             category_other = $8, updated_at = now()
       WHERE id = $1
       RETURNING id`,
      [business.id, body.name.trim(), categoryId, body.address.trim(), body.area.trim(), `+237${phoneDigits}`, body.email.trim(), categoryOther.value],
    )
    if (!updated.rows[0]) throw Errors.notFound()

    reply.send(profileView(await readProfile(db, business.id)))
  })

  for (const kind of ['logo', 'banner'] as const satisfies readonly ImageKind[]) {
    fastify.post(`/profile/${kind}`, async (request: FastifyRequest, reply: FastifyReply) => {
      const { business } = await requirePro(db, request)
      requireWritable(business)

      // The parser's own ceiling stops an oversized stream early rather than buffering it all
      // to reject it afterwards. It surfaces as a thrown error, mapped here so the answer is a
      // specific 413 instead of the generic framework 400.
      let bytes: Buffer
      let contentType: string
      try {
        const file = await request.file({ limits: { fileSize: IMAGE_LIMITS[kind].maxBytes } })
        if (!file) throw Errors.validation('file', 'REQUIRED')
        contentType = file.mimetype
        bytes = await file.toBuffer()
      } catch (err) {
        if (isFileTooLarge(err)) throw Errors.fileTooLarge()
        throw err
      }

      // The declared Content-Type is attacker-controlled, so the bytes are read as well. See
      // lib/imageStore.ts: a file claiming to be a PNG that does not start like one is refused,
      // because the public page serves whatever is stored under this URL.
      // Kept as a second line of defence: the parser limit only fires when limits are applied,
      // and this also covers the type and content checks the parser knows nothing about.
      const rejection = validateUpload({ kind, contentType, bytes })
      if (rejection) {
        if (rejection === 'size') throw Errors.fileTooLarge()
        throw Errors.validation('file', uploadErrorCode(rejection))
      }

      const stored = await imageStore.put({ kind, ownerId: business.id, contentType, bytes })

      // The previous image is read in the same statement that replaces it, so two uploads racing
      // each delete the image they actually replaced and never the one that won.
      const column = kind === 'logo' ? 'logo_url' : 'banner_url'
      let previous: string | null
      try {
        const replaced = await db.query<{ previous: string | null }>(
          `WITH old AS (SELECT ${column} AS previous FROM businesses WHERE id = $1 FOR UPDATE)
           UPDATE businesses SET ${column} = $2, updated_at = now() FROM old WHERE id = $1
           RETURNING old.previous`,
          [business.id, stored.url],
        )
        previous = replaced.rows[0]?.previous ?? null
      } catch (err) {
        // Not saved, so nothing points at the new image: it goes rather than lingering forever.
        await imageStore.remove(stored.url).catch(() => request.log.error({ url: stored.url }, 'could not delete an unsaved image'))
        throw err
      }

      // After the change is saved, and best effort: the upload succeeded, and a leftover file is a
      // storage cost rather than a failure the business should see.
      if (previous && previous !== stored.url) {
        await imageStore.remove(previous).catch(() => request.log.error({ url: previous }, 'could not delete a replaced image'))
      }

      reply.send(kind === 'logo' ? { logoUrl: stored.url } : { bannerUrl: stored.url })
    })
  }
}

/** @fastify/multipart signals its own file-size ceiling with this code. */
function isFileTooLarge(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code: unknown }).code === 'FST_REQ_FILE_TOO_LARGE'
}

