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

/** Slugs the search gives a meaning of its own: `?categorie=all` means no filter. */
const RESERVED_SLUGS = ['all']

/** Migration 0025: two categories must not share a French name, whatever its case or spaces. */
const NAME_INDEX = 'business_categories_name_fr_key'

const name = z.string().trim().min(1).max(60)
const createSchema = z.object({ nameFr: name, nameEn: name, icon: z.enum(CATEGORY_ICONS) }).strict()
const updateSchema = z
  .object({ nameFr: name.optional(), nameEn: name.optional(), icon: z.enum(CATEGORY_ICONS).optional(), isActive: z.boolean().optional() })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'nothing to change' })
const moveSchema = z.object({ direction: z.enum(['up', 'down']) }).strict()
/**
 * A category's number in the path. Categories are the one table keyed by a small integer, not a
 * UUID, so the parameter is not named `id`: the app's global check (lib/ids.ts) answers 404 to any
 * `id` that is not a UUID. A malformed number gets the same 404 here.
 */
function categoryNumberOf(raw: string): number {
  const parsed = z.coerce.number().int().min(1).max(32767).safeParse(raw)
  if (!parsed.success) throw Errors.notFound()
  return parsed.data
}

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

  /**
   * Hiding or deleting a category must leave another one visible, or the sign-up has nothing to
   * offer. Checked inside the write: this CTE locks the visible categories, so a second admin
   * hiding the other one at the same instant waits, then sees it hidden and is refused.
   */
  const OTHERS_VISIBLE_CTE = `visible AS (SELECT id FROM business_categories WHERE is_active FOR UPDATE)`
  const ANOTHER_VISIBLE = `EXISTS (SELECT 1 FROM visible WHERE visible.id <> $1)`

  /** Why a guarded write changed nothing: the category is gone, or it was the last visible one. */
  async function refusal(id: number): Promise<never> {
    const exists = await db.query('SELECT 1 FROM business_categories WHERE id = $1', [id])
    if (exists.rows.length === 0) throw Errors.notFound()
    throw Errors.lastCategory()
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
            -- The search's "every category" key (search.ts, the Tout chip).
            AND candidate NOT IN (SELECT unnest($5::text[]))
          ORDER BY rank
          LIMIT 1
         RETURNING id, slug`,
        [base, body.nameFr, body.nameEn, body.icon, RESERVED_SLUGS],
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

  fastify.patch('/:categoryNumber', async (request: FastifyRequest<{ Params: { categoryNumber: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const id = categoryNumberOf(request.params.categoryNumber)
    const body = updateSchema.parse(request.body ?? {})

    let updated
    try {
      updated = await db.query<{ name_fr: string }>(
        `WITH ${OTHERS_VISIBLE_CTE}
         UPDATE business_categories
            SET name_fr = coalesce($2, name_fr), name_en = coalesce($3, name_en),
                icon = coalesce($4, icon), is_active = coalesce($5, is_active), updated_at = now()
          WHERE id = $1 AND ($5::boolean IS DISTINCT FROM false OR ${ANOTHER_VISIBLE})
          RETURNING name_fr`,
        [id, body.nameFr ?? null, body.nameEn ?? null, body.icon ?? null, body.isActive ?? null],
      )
    } catch (err) {
      if (isUniqueViolation(err, NAME_INDEX)) throw Errors.categoryNameTaken()
      throw err
    }
    const row = updated.rows[0]
    if (!row) return refusal(id)
    await journal(admin.id, 'category_update', row.name_fr, { categoryId: id, fields: Object.keys(body) })
    reply.send(await readOne(id))
  })

  /**
   * Swaps the category with its neighbour in the displayed order (position, then id), renumbering
   * every category 0, 1, 2… in the same statement: two categories created at the same instant can
   * share a position, and a plain swap of two equal positions would change nothing.
   */
  fastify.post('/:categoryNumber/move', async (request: FastifyRequest<{ Params: { categoryNumber: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const id = categoryNumberOf(request.params.categoryNumber)
    const { direction } = moveSchema.parse(request.body)
    const moved = await db.query<{ name_fr: string }>(
      `WITH ordered AS (SELECT id, (row_number() OVER (ORDER BY position, id) - 1)::int AS rank FROM business_categories),
            me AS (SELECT rank FROM ordered WHERE id = $1),
            target AS (SELECT CASE WHEN $2 = 'up' THEN me.rank - 1 ELSE me.rank + 1 END AS rank FROM me),
            renumbered AS (
              UPDATE business_categories t
                 SET position = CASE
                       WHEN target.rank < 0 OR target.rank >= (SELECT count(*) FROM ordered) THEN o.rank
                       WHEN o.rank = me.rank THEN target.rank
                       WHEN o.rank = target.rank THEN me.rank
                       ELSE o.rank END,
                     updated_at = now()
                FROM ordered o, me, target
               WHERE t.id = o.id
              RETURNING t.id, t.name_fr)
       SELECT name_fr FROM renumbered WHERE id = $1`,
      [id, direction],
    )
    const row = moved.rows[0]
    if (!row) throw Errors.notFound()
    await journal(admin.id, 'category_update', row.name_fr, { categoryId: id, fields: ['position'], direction })
    const result = await db.query<CategoryRow>(`${LIST_SQL} ORDER BY c.position, c.id`)
    reply.send({ categories: result.rows.map(view) })
  })

  fastify.post('/:categoryNumber/image', async (request: FastifyRequest<{ Params: { categoryNumber: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const id = categoryNumberOf(request.params.categoryNumber)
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
      if (replaced.rows.length === 0) throw Errors.notFound()
      previous = replaced.rows[0]?.previous ?? null
    } catch (err) {
      // Not saved (an error, or the category deleted while the photo was uploading): nothing
      // points at the new photo, so it goes rather than lingering in the public bucket.
      await imageStore.remove(stored.url).catch(() => request.log.error({ url: stored.url }, 'could not delete an unsaved image'))
      throw err
    }
    if (previous && previous !== stored.url) {
      await imageStore.remove(previous).catch(() => request.log.error({ url: previous }, 'could not delete a replaced image'))
    }
    await journal(admin.id, 'category_update', current.rows[0].name_fr, { categoryId: id, fields: ['image'] })
    reply.send(await readOne(id))
  })

  fastify.delete('/:categoryNumber/image', async (request: FastifyRequest<{ Params: { categoryNumber: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const id = categoryNumberOf(request.params.categoryNumber)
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

  fastify.delete('/:categoryNumber', async (request: FastifyRequest<{ Params: { categoryNumber: string } }>, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const id = categoryNumberOf(request.params.categoryNumber)
    // In one statement: a business joining the category meanwhile makes the delete find nothing
    // to delete rather than fail on the foreign key halfway, and the last-visible guard holds.
    const deleted = await db.query<{ name_fr: string; image_url: string | null }>(
      `WITH ${OTHERS_VISIBLE_CTE}
       DELETE FROM business_categories c
        WHERE c.id = $1 AND NOT EXISTS (SELECT 1 FROM businesses b WHERE b.category_id = c.id)
          AND (NOT c.is_active OR ${ANOTHER_VISIBLE})
        RETURNING name_fr, image_url`,
      [id],
    )
    const row = deleted.rows[0]
    if (!row) {
      const used = await db.query('SELECT 1 FROM businesses WHERE category_id = $1 LIMIT 1', [id])
      if (used.rows.length > 0) throw Errors.categoryInUse()
      return refusal(id)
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
