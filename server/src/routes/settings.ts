import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import type { PaymentsMode } from '../lib/paymentsMode.js'
import { z } from 'zod'
import type { Queryable } from '../db.js'
import { Errors } from '../lib/errors.js'
import {
  publicSettingsFrom,
  adminSettingsFrom,
  settingsDiff,
  type SettingsRow,
} from '../lib/settings.js'
import { normalizeSocialLink, SOCIAL_LINK_MAX_LENGTH, SOCIAL_NETWORKS, socialColumn, type SocialNetwork } from '../lib/socialLinks.js'

const SELECT_COLUMNS = `
  price_monthly_xaf, price_yearly_xaf, yearly_discount_pct,
  trial_length, trial_unit,
  contact_phone, contact_email, contact_address,
  platform_status, maintenance_message, maintenance_eta,
  social_facebook, social_instagram, social_tiktok, social_linkedin, social_youtube, social_x, social_whatsapp
`

async function readSettings(db: Queryable): Promise<SettingsRow> {
  const result = await db.query<SettingsRow>(`SELECT ${SELECT_COLUMNS} FROM platform_settings WHERE id = 1`)
  const row = result.rows[0]
  // The table is a singleton created by the migration and filled by the seed (§5.7). A missing
  // row is a broken deployment, not a 404 a client should ever see.
  if (!row) throw new Error('platform_settings row id=1 is missing — run the seed')
  return row
}

export interface PublicSettingsRoutesOptions extends FastifyPluginOptions {
  db: Queryable
  /** Shown to the site so it can say payments are test payments (lib/paymentsMode.ts). */
  paymentsMode?: PaymentsMode
}

/**
 * GET /api/settings/public — unauthenticated (spec §16).
 *
 * Deliberately narrow: prices, trial, public contact details and the platform status. The
 * superadmin code hash and the audit columns never leave the server, and the maintenance copy is
 * only included while maintenance is actually on, so a draft message an admin is still writing
 * is not readable by the world before it goes live.
 */
export async function publicSettingsRoutes(fastify: FastifyInstance, opts: PublicSettingsRoutesOptions) {
  const { db, paymentsMode = 'live' } = opts

  fastify.get('/public', async (_request: FastifyRequest, reply: FastifyReply) => {
    reply.send({ ...publicSettingsFrom(await readSettings(db)), paymentsMode })
  })
}

/** One network's link: empty clears it, anything else must pass lib/socialLinks.ts. */
function socialLinkSchema(network: SocialNetwork) {
  return z
    .string()
    .max(SOCIAL_LINK_MAX_LENGTH + 50)
    .nullable()
    .transform((value, ctx) => {
      const result = normalizeSocialLink(network, value)
      if (!result.ok) {
        ctx.addIssue({ code: 'custom', message: result.error, path: [network] })
        return z.NEVER
      }
      return result.value
    })
    .optional()
}

const socialsSchema = z
  .object(Object.fromEntries(SOCIAL_NETWORKS.map((network) => [network, socialLinkSchema(network)])) as Record<SocialNetwork, ReturnType<typeof socialLinkSchema>>)
  .strict()

const updateSettingsSchema = z.object({
  priceMonthlyXaf: z.number().int().min(0).max(100_000_000),
  priceYearlyXaf: z.number().int().min(0).max(100_000_000),
  // Free field, never derived from the two prices (§10.4). Bounded only so it fits a smallint.
  yearlyDiscountPct: z.number().int().min(0).max(100),
  trialLength: z.number().int().min(0).max(365),
  trialUnit: z.enum(['days', 'weeks', 'months']),
  contactPhone: z.string().trim().min(1).max(40),
  contactEmail: z.string().trim().min(1).max(320),
  contactAddress: z.string().trim().min(1).max(500),
  platformStatus: z.enum(['normal', 'maintenance']),
  maintenanceMessage: z.string().max(2000).nullable(),
  maintenanceEta: z.string().max(120).nullable(),
  // Optional: a client that does not send it leaves the links as they are; a network left out of
  // the object is unchanged too.
  socials: socialsSchema.optional(),
})

export interface AdminSettingsRoutesOptions extends FastifyPluginOptions {
  db: Queryable
  requireAdmin: (db: Queryable, request: FastifyRequest) => Promise<{ id: string }>
}

/**
 * GET/PUT /api/admin/settings (spec §13.3).
 *
 * Saving applies to the public side immediately — §10.4 is explicit that landing, the businesses
 * page and the espace pro all read this one row — so there is no staging step here. The write is
 * journalled twice on purpose: platform_settings_history keeps the field-level diff, and
 * moderation_log carries the human-readable entry the back-office journal already renders.
 */
export async function adminSettingsRoutes(fastify: FastifyInstance, opts: AdminSettingsRoutesOptions) {
  const { db, requireAdmin } = opts

  fastify.get('/settings', async (request: FastifyRequest, reply: FastifyReply) => {
    await requireAdmin(db, request)
    reply.send(adminSettingsFrom(await readSettings(db)))
  })

  fastify.put('/settings', async (request: FastifyRequest, reply: FastifyReply) => {
    const admin = await requireAdmin(db, request)
    const body = updateSettingsSchema.parse(request.body)

    // Normalised to null rather than stored empty: the maintenance page falls back to the §13.4
    // default message when it is null, and an empty string would defeat that fallback while
    // looking identical in the admin form.
    const maintenanceMessage = body.maintenanceMessage?.trim() ? body.maintenanceMessage.trim() : null
    const maintenanceEta = body.maintenanceEta?.trim() ? body.maintenanceEta.trim() : null

    const before = await readSettings(db)
    const socialValues = SOCIAL_NETWORKS.map((network) => {
      const sent = body.socials?.[network]
      return sent === undefined ? before[socialColumn(network) as keyof typeof before] : sent
    })

    const updated = await db.query<SettingsRow>(
      `UPDATE platform_settings SET
         price_monthly_xaf = $1, price_yearly_xaf = $2, yearly_discount_pct = $3,
         trial_length = $4, trial_unit = $5,
         contact_phone = $6, contact_email = $7, contact_address = $8,
         platform_status = $9, maintenance_message = $10, maintenance_eta = $11,
         updated_by = $12, updated_at = now(),
         social_facebook = $13, social_instagram = $14, social_tiktok = $15, social_linkedin = $16,
         social_youtube = $17, social_x = $18, social_whatsapp = $19
       WHERE id = 1
       RETURNING ${SELECT_COLUMNS}`,
      [
        body.priceMonthlyXaf,
        body.priceYearlyXaf,
        body.yearlyDiscountPct,
        body.trialLength,
        body.trialUnit,
        body.contactPhone.trim(),
        body.contactEmail.trim(),
        body.contactAddress.trim(),
        body.platformStatus,
        maintenanceMessage,
        maintenanceEta,
        admin.id,
        ...socialValues,
      ],
    )
    const after = updated.rows[0]
    if (!after) throw Errors.notFound()

    const diff = settingsDiff(before, after)

    // A save that changed nothing is not journalled: §13.3 asks for a trail of changes, and
    // filling it with no-op entries would bury the real ones.
    if (Object.keys(diff).length > 0) {
      await db.query('INSERT INTO platform_settings_history (changed_by, diff) VALUES ($1, $2)', [admin.id, JSON.stringify(diff)])
      await db.query(
        `INSERT INTO moderation_log (actor_user_id, action, target_type, target_id, target_label, metadata)
         VALUES ($1, 'settings_update', 'settings', NULL, 'Paramètres de la plateforme', $2)`,
        [admin.id, JSON.stringify({ fields: Object.keys(diff) })],
      )
    }

    reply.send(adminSettingsFrom(after))
  })
}
