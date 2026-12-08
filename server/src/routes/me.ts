import type { FastifyInstance, FastifyPluginOptions, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { listInApp, markInAppRead } from '../lib/notifications/inApp.js'
import type { Queryable } from '../db.js'
import { requireSessionUser } from '../lib/sessions.js'

interface MeRoutesOptions extends FastifyPluginOptions {
  db: Queryable
}

interface ClientAppointmentRow {
  id: string
  public_ref: string
  status: string
  starts_at: Date
  ends_at: Date
  requested_at: Date
  proposed_starts_at: Date | null
  service_name_snapshot: string
  duration_minutes: number
  price_xaf: number
  business_slug: string
  business_name: string
  business_area: string
  business_city: string
  business_address: string
  business_phone: string
  business_logo_url: string | null
  business_banner_url: string | null
}

function serializeClientAppointment(row: ClientAppointmentRow) {
  return {
    id: row.id,
    publicRef: row.public_ref,
    status: row.status,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at.toISOString(),
    requestedAt: row.requested_at.toISOString(),
    proposedStartsAt: row.proposed_starts_at?.toISOString() ?? null,
    service: { name: row.service_name_snapshot, durationMinutes: row.duration_minutes, priceXaf: row.price_xaf },
    business: {
      slug: row.business_slug,
      name: row.business_name,
      area: row.business_area,
      city: row.business_city,
      address: row.business_address,
      phone: row.business_phone,
      logoUrl: row.business_logo_url,
      bannerUrl: row.business_banner_url,
    },
  }
}

// spec §7.6: "À venir" is every non-final status, "Confirmés" filters CONFIRME alone (a subset of
// "À venir", not a distinct pool), "Passés"/"Annulés" are the two ways a booking ends. Built from
// our own fixed literal-string map (never the raw query param) so interpolating it into the SQL
// IN-clause carries no injection risk.
const TAB_STATUS_SQL: Record<string, string> = {
  upcoming: `'EN_ATTENTE','CONFIRME','MODIFIE'`,
  confirmed: `'CONFIRME'`,
  past: `'TERMINE','NO_SHOW'`,
  cancelled: `'ANNULE','REFUSE'`,
}
const TAB_ORDER_DESC = new Set(['past', 'cancelled'])

// A dedicated "who am I" read the frontend can call on load to know whether a session exists —
// every /api/me/* resource that follows (appointments, and whatever a later version adds) is
// scoped the same way, so this is the one place that state gets resolved.
/** Some ids (at most a page), or none to mark everything read. */
const markReadBodySchema = z.object({ ids: z.array(z.string().uuid()).max(100).optional() }).strict()

export async function meRoutes(fastify: FastifyInstance, opts: MeRoutesOptions) {
  const { db } = opts

  fastify.get('/', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireSessionUser(db, request)
    // A business owner's business, read with the same rule as every /api/pro route
    // (lib/businesses.ts loadOwnedBusiness: not deleted, not banned) plus whether it is banned, so
    // the site sends the owner where something works: the onboarding, the espace pro, or a screen
    // saying the business was banned. A rule expressed twice drifts: test/routes/appointments.test.ts
    // checks both against a banned business.
    const business =
      user.role === 'business_owner'
        ? (
            await db.query<{ banned: boolean }>(
              'SELECT banned_at IS NOT NULL AS banned FROM businesses WHERE owner_user_id = $1 AND deleted_at IS NULL ORDER BY created_at, id LIMIT 1',
              [user.id],
            )
          ).rows[0]
        : undefined
    reply.send({
      id: user.id,
      role: user.role,
      fullName: user.fullName,
      email: user.email,
      phoneVerifiedAt: user.phoneVerifiedAt,
      // §9.5 point 2: the business page shows the block instead of the Réserver button. The status
      // is the effective one (lib/suspension.ts), so a suspension that has ended reads false here.
      accountSuspended: user.status === 'suspended',
      // Whether a business owner has sent their onboarding yet. Without a business, every /api/pro
      // call answers 404, so the site sends them to the onboarding instead of an espace pro that
      // can only show errors. False for any other role.
      hasBusiness: business !== undefined && !business.banned,
      businessBanned: business?.banned === true,
      // An admin on a temporary password: every back-office call is refused until it is changed
      // (lib/adminAuth.ts), so the site sends them to the change page.
      mustChangePassword: user.mustChangePassword,
    })
  })

  /**
   * GET /api/me/notifications — the bell: the latest notifications of the signed-in person and how
   * many are unread. POST /api/me/notifications/read — marks the given ones (or all) read. Both
   * scoped to the session's user in the query: an id of someone else's notification changes nothing.
   */
  fastify.get('/notifications', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireSessionUser(db, request)
    reply.send(await listInApp(db, user.id))
  })

  fastify.post('/notifications/read', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireSessionUser(db, request)
    const body = markReadBodySchema.parse(request.body ?? {})
    const marked = await markInAppRead(db, user.id, body.ids)
    reply.send({ marked })
  })

  fastify.get('/appointments', async (request: FastifyRequest<{ Querystring: { tab?: string } }>, reply: FastifyReply) => {
    const user = await requireSessionUser(db, request)
    // Own keys only: 'constructor' or '__proto__' are truthy on any object and would otherwise be
    // taken for a tab, put "[object Object]" into the SQL and answer 500.
    const requested = request.query.tab
    const tab = requested && Object.hasOwn(TAB_STATUS_SQL, requested) ? requested : 'upcoming'
    const order = TAB_ORDER_DESC.has(tab) ? 'DESC' : 'ASC'

    const result = await db.query<ClientAppointmentRow>(
      `SELECT a.id, a.public_ref, a.status, a.starts_at, a.ends_at, a.requested_at, a.proposed_starts_at,
              a.service_name_snapshot, a.duration_minutes, a.price_xaf,
              b.slug AS business_slug, b.legal_name AS business_name, b.area AS business_area, b.city AS business_city,
              b.address AS business_address, b.phone_e164 AS business_phone, b.logo_url AS business_logo_url, b.banner_url AS business_banner_url
       FROM appointments a JOIN businesses b ON b.id = a.business_id
       WHERE a.client_user_id = $1 AND a.status IN (${TAB_STATUS_SQL[tab]})
       ORDER BY a.starts_at ${order}`,
      [user.id],
    )
    reply.send({ appointments: result.rows.map(serializeClientAppointment) })
  })
}
