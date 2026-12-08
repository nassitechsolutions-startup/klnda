import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Queryable } from '../db.js'
import { requireAdmin } from '../lib/adminAuth.js'
import { CATEGORY_ICONS, slugify } from '../lib/categories.js'
import { Errors } from '../lib/errors.js'
import { IMAGE_LIMITS, uploadErrorCode, validateUpload, type ImageStore } from '../lib/imageStore.js'
import { isUniqueViolation } from '../lib/pgErrors.js'
import { publiclyVisibleSql } from '../lib/visibility.js'

export interface AdminCategoryRoutesOptions extends FastifyPluginOptions {
  db: Queryable
  imageStore: ImageStore
}

interface CategoryRow {
  id: number
  slug: string
  name_fr: string
  name_en: string
  icon: string
  position: number
  is_active: boolean
  image_url: string | null
  business_count: string
  visible_count: string
}

// Every business that points at the category (deleted ones too: the foreign key still holds), and
// the ones a visitor can see (lib/visibility.ts), which is what the landing page counts.
const LIST_SQL = `
  SELECT c.id, c.slug, c.name_fr, c.name_en, c.icon, c.position, c.is_active, c.image_url,
         (SELECT count(*) FROM businesses b WHERE b.category_id = c.id) AS business_count,
         (SELECT count(*) FROM businesses b LEFT JOIN subscriptions sub ON sub.business_id = b.id
           WHERE b.category_id = c.id AND ${publiclyVisibleSql('b', 'sub')}) AS visible_count
    FROM business_categories c
`

function view(row: CategoryRow) {
  return {
    id: row.id,
    slug: row.slug,
    nameFr: row.name_fr,
    nameEn: row.name_en,
    icon: row.icon,
    position: row.position,
    isActive: row.is_active,
    imageUrl: row.image_url,
    businessCount: Number(row.business_count),
    visibleCount: Number(row.visible_count),
  }
}

/** Migration 0025: two categories must not share a French name, whatever its case or spaces. */
const NAME_INDEX = 'business_categories_name_fr_key'

const name = z.string().trim().min(1).max(60)
const createSchema = z.object({ nameFr: name, nameEn: name, icon: z.enum(CATEGORY_ICONS) }).strict()
const updateSchema = z
  .object({ nameFr: name.optional(), nameEn: name.optional(), icon: z.enum(CATEGORY_ICONS).optional(), isActive: z.boolean().optional() })
  .strict()
const moveSchema = z.object({ direction: z.enum(['up', 'down']) }).strict()
const idSchema = z.coerce.number().int().min(1).max(32767)

/**
 * Back-office › Catégories: the list businesses choose from at sign-up, the search filters, and the
 * landing page's category cards. Admin only (requireAdmin on every route). Every change is written
 * to the moderation journal.
 *
 * A category's slug is made from its first French name and never changes: it is in search links
 * already shared. A category in use cannot be deleted (the foreign key would refuse it anyway),
 * only hidden; and the last visible category can neither be hidden nor deleted, because the
 * sign-up must always offer one.
 */
export async function adminCategoryRoutes(fastify: FastifyInstance, opts: AdminCategoryRoutesOptions) {
  const { db, imageStore } = opts

  async function readOne(id: number) {
    const result = await db.query<CategoryRow>(`${LIST_SQL} WHERE c.id = $1`, [id])
    const row = result.rows[0]
    if (!row) throw Errors.notFound()
    return view(row)
  }

  async function journal(actorId: string, action: 'category_create' | 'category_update' | 'category_delete', label: string, metadata: Record<string, unknown>) {
    await db.query(
      `INSERT INTO moderation_log (actor_user_id, action, target_type, target_id, target_label, metadata)
       VALUES ($1, $2, 'category', NULL, $3, $4)`,
      [actorId, action, label, JSON.stringify(metadata)],
    )
  }

  /** Refuses to leave the sign-up with nothing to offer. */
  async function assertAnotherActive(id: number) {
    const others = await db.query('SELECT 1 FROM business_categories WHERE is_active AND id <> $1 LIMIT 1', [id])
    if (others.rows.length === 0) throw Errors.lastCategory()
  }

  fastify.get('/', async (request: FastifyRequest, reply: FastifyReply) => {
    await requireAdmin(db, request)
    const result = await db.query<CategoryRow>(`${LIST_SQL} ORDER BY c.position, c.id`)
    reply.send({ categories: result.rows.map(view) })
  })

  fastify.post('/', async (request: FastifyRequest, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const body = createSchema.parse(request.body)
    const base = slugify(body.nameFr) || 'categorie'

    // The first free slug among base, base-2, base-3…, chosen in the INSERT itself. Two admins
    // creating look-alike names at the same instant can still collide on the slug: the second gets
    // a 409 and saves again, rather than a slug picked from a stale read.
    let inserted
    try {
      inserted = await db.query<{ id: number; slug: string }>(
        `INSERT INTO business_categories (slug, name_fr, name_en, icon, position)
         SELECT candidate, $2, $3, $4, (SELECT coalesce(max(position), -1) + 1 FROM business_categories)
           FROM (SELECT $1::text AS candidate, 1 AS rank
                 UNION ALL SELECT $1::text || '-' || g, g FROM generate_series(2, 99) AS g) candidates
          WHERE NOT EXISTS (SELECT 1 FROM business_categories WHERE slug = candidates.candidate)
          ORDER BY rank
          LIMIT 1
         RETURNING id, slug`,
        [base, body.nameFr, body.nameEn, body.icon],
      )
    } catch (err) {
      if (isUniqueViolation(err, NAME_INDEX) || isUniqueViolation(err, 'business_categories_slug_key')) throw Errors.categoryNameTaken()
      throw err
    }
    const created = inserted.rows[0]
    if (!created) throw Errors.categoryNameTaken()
    await journal(admin.id, 'category_create', body.nameFr, { categoryId: created.id, slug: created.slug })
    reply.code(201).send(await readOne(created.id))
  })

  fastify.patch('/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const id = idSchema.parse(request.params.id)
    const body = updateSchema.parse(request.body ?? {})
    if (body.isActive === false) await assertAnotherActive(id)

    let updated
    try {
      updated = await db.query<{ name_fr: string }>(
        `UPDATE business_categories
            SET name_fr = coalesce($2, name_fr), name_en = coalesce($3, name_en),
                icon = coalesce($4, icon), is_active = coalesce($5, is_active), updated_at = now()
          WHERE id = $1
          RETURNING name_fr`,
        [id, body.nameFr ?? null, body.nameEn ?? null, body.icon ?? null, body.isActive ?? null],
      )
    } catch (err) {
      if (isUniqueViolation(err, NAME_INDEX)) throw Errors.categoryNameTaken()
      throw err
    }
    const row = updated.rows[0]
    if (!row) throw Errors.notFound()
    await journal(admin.id, 'category_update', row.name_fr, { categoryId: id, fields: Object.keys(body) })
    reply.send(await readOne(id))
  })

  /** Swaps the category with its neighbour, in one statement so two clicks cannot interleave. */
  fastify.post('/:id/move', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    await requireAdmin(db, request)
    const id = idSchema.parse(request.params.id)
    const { direction } = moveSchema.parse(request.body)
    const neighbour = direction === 'up' ? 'n.position < c.position ORDER BY n.position DESC, n.id DESC' : 'n.position > c.position ORDER BY n.position ASC, n.id ASC'
    const exists = await db.query('SELECT 1 FROM business_categories WHERE id = $1', [id])
    if (exists.rows.length === 0) throw Errors.notFound()
    await db.query(
      `WITH c AS (SELECT id, position FROM business_categories WHERE id = $1 FOR UPDATE),
            n AS (SELECT n.id, n.position FROM business_categories n, c WHERE ${neighbour} LIMIT 1 FOR UPDATE OF n)
       UPDATE business_categories t
          SET position = CASE WHEN t.id = c.id THEN n.position ELSE c.position END, updated_at = now()
         FROM c, n
        WHERE t.id IN (c.id, n.id)`,
      [id],
    )
    const result = await db.query<CategoryRow>(`${LIST_SQL} ORDER BY c.position, c.id`)
    reply.send({ categories: result.rows.map(view) })
  })

  fastify.post('/:id/image', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const id = idSchema.parse(request.params.id)
    const current = await db.query<{ name_fr: string }>('SELECT name_fr FROM business_categories WHERE id = $1', [id])
    if (!current.rows[0]) throw Errors.notFound()

    let bytes: Buffer
    let contentType: string
    try {
      const file = await request.file({ limits: { fileSize: IMAGE_LIMITS.category.maxBytes } })
      if (!file) throw Errors.validation('file', 'REQUIRED')
      contentType = file.mimetype
      bytes = await file.toBuffer()
    } catch (err) {
      if (isFileTooLarge(err)) throw Errors.fileTooLarge()
      throw err
    }
    // The declared type is the client's word: the bytes are checked too (lib/imageStore.ts).
    const rejection = validateUpload({ kind: 'category', contentType, bytes })
    if (rejection) {
      if (rejection === 'size') throw Errors.fileTooLarge()
      throw Errors.validation('file', uploadErrorCode(rejection))
    }

    const stored = await imageStore.put({ kind: 'category', ownerId: String(id), contentType, bytes })
    let previous: string | null
    try {
      // The replaced photo is read in the statement that replaces it, so two uploads racing each
      // delete the one they actually replaced.
      const replaced = await db.query<{ previous: string | null }>(
        `WITH old AS (SELECT image_url AS previous FROM business_categories WHERE id = $1 FOR UPDATE)
         UPDATE business_categories SET image_url = $2, updated_at = now() FROM old WHERE id = $1
         RETURNING old.previous`,
        [id, stored.url],
      )
      previous = replaced.rows[0]?.previous ?? null
    } catch (err) {
      await imageStore.remove(stored.url).catch(() => request.log.error({ url: stored.url }, 'could not delete an unsaved image'))
      throw err
    }
    if (previous && previous !== stored.url) {
      await imageStore.remove(previous).catch(() => request.log.error({ url: previous }, 'could not delete a replaced image'))
    }
    await journal(admin.id, 'category_update', current.rows[0].name_fr, { categoryId: id, fields: ['image'] })
    reply.send(await readOne(id))
  })

  fastify.delete('/:id/image', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const id = idSchema.parse(request.params.id)
    const cleared = await db.query<{ previous: string | null; name_fr: string }>(
      `WITH old AS (SELECT image_url AS previous FROM business_categories WHERE id = $1 FOR UPDATE)
       UPDATE business_categories SET image_url = NULL, updated_at = now() FROM old WHERE id = $1
       RETURNING old.previous, name_fr`,
      [id],
    )
    const row = cleared.rows[0]
    if (!row) throw Errors.notFound()
    if (row.previous) await imageStore.remove(row.previous).catch(() => request.log.error({ url: row.previous }, 'could not delete a removed image'))
    await journal(admin.id, 'category_update', row.name_fr, { categoryId: id, fields: ['image'] })
    reply.send(await readOne(id))
  })

  fastify.delete('/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const id = idSchema.parse(request.params.id)
    await assertAnotherActive(id)
    // In one statement: a business joining the category meanwhile makes the delete find nothing
    // to delete rather than fail on the foreign key halfway.
    const deleted = await db.query<{ name_fr: string; image_url: string | null }>(
      `DELETE FROM business_categories c
        WHERE c.id = $1 AND NOT EXISTS (SELECT 1 FROM businesses b WHERE b.category_id = c.id)
        RETURNING name_fr, image_url`,
      [id],
    )
    const row = deleted.rows[0]
    if (!row) {
      const exists = await db.query('SELECT 1 FROM business_categories WHERE id = $1', [id])
      if (exists.rows.length === 0) throw Errors.notFound()
      throw Errors.categoryInUse()
    }
    if (row.image_url) await imageStore.remove(row.image_url).catch(() => request.log.error({ url: row.image_url }, 'could not delete a removed image'))
    await journal(admin.id, 'category_delete', row.name_fr, { categoryId: id })
    reply.code(204).send()
  })
}

/** @fastify/multipart signals its own file-size ceiling with this code. */
function isFileTooLarge(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code: unknown }).code === 'FST_REQ_FILE_TOO_LARGE'
}
