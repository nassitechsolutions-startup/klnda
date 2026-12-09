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
import { normalizeSocialLink, SOCIAL_NETWORKS, type SocialNetwork } from '../lib/socialLinks.js'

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

// Shape only: each link's content is checked by lib/socialLinks.ts after parsing, so a refusal
// can name the network (Errors.validation) and the form can point at the right field.
const socialsSchema = z
  .object(Object.fromEntries(SOCIAL_NETWORKS.map((network) => [network, z.string().max(2000).nullable().optional()])) as Record<SocialNetwork, z.ZodOptional<z.ZodNullable<z.ZodString>>>)
  .strict()

/** The links a save sends, checked, by network; a network left out is absent. */
function checkedSocialLinks(sent: Partial<Record<SocialNetwork, string | null | undefined>> | undefined): Partial<Record<SocialNetwork, string | null>> {
  const checked: Partial<Record<SocialNetwork, string | null>> = {}
  for (const network of SOCIAL_NETWORKS) {
    const value = sent?.[network]
    if (value === undefined) continue
    const result = normalizeSocialLink(network, value)
    if (!result.ok) throw Errors.validation(`socials.${network}`, 'INVALID_SOCIAL_LINK')
    checked[network] = result.value
  }
  return checked
}

const updateSettingsSchema = z.object({
  priceMonthlyXaf: z.number().int().min(0).max(100_000_000),
  priceYearlyXaf: z.number().int().min(0).max(100_000_000),
  // Computed from the two prices by the database (migration 0027). Accepted and ignored, so a
  // client built before the change can still save; a value sent here changes nothing.
  yearlyDiscountPct: z.number().optional(),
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

    const socials = checkedSocialLinks(body.socials)
    const before = await readSettings(db)

    const updated = await db.query<SettingsRow>(
      `UPDATE platform_settings SET
         price_monthly_xaf = $1, price_yearly_xaf = $2,
         -- yearly_discount_pct is generated from the two prices (migration 0027): never written.
         trial_length = $3, trial_unit = $4,
         contact_phone = $5, contact_email = $6, contact_address = $7,
         platform_status = $8, maintenance_message = $9, maintenance_eta = $10,
         updated_by = $11, updated_at = now(),
         -- A network the save did not send keeps its stored link, decided in this statement
         -- rather than from an earlier read, so two admins saving at once never undo each
         -- other's link. ->> of a JSON null is NULL: an emptied link is cleared. The network
         -- names written into the SQL come from the SOCIAL_NETWORKS constant, never from input.
         ${SOCIAL_NETWORKS.map((network) => `social_${network} = CASE WHEN $12::jsonb ? '${network}' THEN $12::jsonb ->> '${network}' ELSE social_${network} END`).join(',\n         ')}
       WHERE id = 1
       RETURNING ${SELECT_COLUMNS}`,
      [
        body.priceMonthlyXaf,
        body.priceYearlyXaf,
        body.trialLength,
        body.trialUnit,
        body.contactPhone.trim(),
        body.contactEmail.trim(),
        body.contactAddress.trim(),
        body.platformStatus,
        maintenanceMessage,
        maintenanceEta,
        admin.id,
        JSON.stringify(socials),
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
