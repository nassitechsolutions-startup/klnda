import { randomUUID } from 'node:crypto'
import type { Queryable } from '../../db.js'
import { notifyCalendarSyncError } from '../notifications/businessNotices.js'
import { generateToken, sameDigest, sha256Hex } from '../tokens.js'
import type { TokenCipher } from '../tokenCipher.js'
import { GoogleApiError, type GoogleCalendarApi, type OwnedCalendar } from './calendarApi.js'
import { GoogleOAuthError, type GoogleTokenClient } from './oauth.js'

// Google Calendar synchronisation (spec §8.5), both ways, as one service the routes, the webhook
// and the scheduled process share.
//
// The rule that shapes everything here: a sync failure never blocks a booking. Nothing on the
// booking path calls Google. Status changes write a row in calendar_outbox (queueCalendarSync), a
// separate process drains it, and imported busy blocks only count while the integration is 'on'.

/** How far ahead busy events are imported: past the furthest day the booking grid shows. */
export const IMPORT_HORIZON_DAYS = 120
/** A watch channel is renewed when it has less than this left (Google caps channels at ~7 days). */
const CHANNEL_RENEW_BEFORE_MS = 24 * 3_600_000
/** Access tokens are refreshed this long before they expire. */
const ACCESS_TOKEN_MARGIN_MS = 60_000
/** Retry spacing for an outbox row, by attempt: 1 min, 5 min, 30 min, 2 h, then every 6 h. */
const BACKOFF_MINUTES = [1, 5, 30, 120, 360]
/** How long a claimed outbox row is held by the run that took it. */
const LEASE_MINUTES = 10
/** Appointment statuses that keep an event in the owner's calendar. */
const STATUSES_WITH_EVENT = ['CONFIRME', 'TERMINE', 'NO_SHOW']

export interface IntegrationRow {
  id: string
  business_id: string
  status: 'off' | 'on' | 'error'
  google_account_email: string | null
  calendar_id: string | null
  calendar_name: string | null
  access_token_enc: string | null
  refresh_token_enc: string | null
  token_expires_at: Date | null
  channel_id: string | null
  resource_id: string | null
  channel_token_hash: string | null
  channel_expires_at: Date | null
  error_notified_at: Date | null
}

export interface CalendarSyncDeps {
  db: Queryable
  cipher: TokenCipher
  tokens: GoogleTokenClient
  api: GoogleCalendarApi
  /** Public HTTPS address of the watch webhook; without it, the import runs on the schedule only. */
  webhookUrl?: string
  log?: { warn: (details: Record<string, unknown>, message: string) => void }
}

export const sealContext = (integrationId: string, field: 'access' | 'refresh') => `calendar_integrations:${integrationId}:${field}`

/** The token is no longer usable: the owner revoked access, or Google expired the grant. */
class AccessLostError extends Error {}

/**
 * Marks an appointment for synchronisation, in the same request as the status change. Cheap and
 * Google-free by design. Only queued when the business has a live integration and the appointment
 * either should have an event or has one to remove; otherwise there is nothing to do.
 */
export async function queueCalendarSync(
  db: Queryable,
  appointmentIds: string | string[],
  log?: { warn: (details: Record<string, unknown>, message: string) => void },
): Promise<void> {
  const ids = Array.isArray(appointmentIds) ? appointmentIds : [appointmentIds]
  if (ids.length === 0) return
  // Never allowed to fail the action it follows (a confirmation, a cancellation, a ban): §8.5's rule
  // is that the sync never stands in the way. A row that could not be written is logged; the event
  // is then simply not synced, which the owner can see in their calendar.
  try {
    await insertOutboxRows(db, ids)
  } catch (err) {
    log?.warn({ calendar: 'queue_failed', code: (err as { code?: string }).code }, 'could not queue a calendar sync')
  }
}

async function insertOutboxRows(db: Queryable, ids: string[]): Promise<void> {
  await db.query(
    `INSERT INTO calendar_outbox (appointment_id, business_id)
     SELECT a.id, a.business_id
       FROM appointments a
       JOIN calendar_integrations ci ON ci.business_id = a.business_id AND ci.provider = 'google' AND ci.status = 'on'
      WHERE a.id = ANY($1::uuid[])
        AND (a.status::text = ANY($2::text[]) OR a.google_event_id IS NOT NULL)
     ON CONFLICT (appointment_id) DO UPDATE SET attempts = 0, next_attempt_at = now(), last_error = NULL`,
    [ids, STATUSES_WITH_EVENT],
  )
}

export class CalendarSync {
  constructor(private readonly deps: CalendarSyncDeps) {}

  get cipher(): TokenCipher {
    return this.deps.cipher
  }

  get tokenClient(): GoogleTokenClient {
    return this.deps.tokens
  }

  /** The calendars the linked account owns: the only ones it may pick (§18.11). */
  async listOwnedCalendars(integration: IntegrationRow): Promise<OwnedCalendar[]> {
    return this.deps.api.listOwnedCalendars(await this.accessToken(integration))
  }

  async loadIntegration(businessId: string): Promise<IntegrationRow | undefined> {
    const result = await this.deps.db.query<IntegrationRow>(
      `SELECT id, business_id, status, google_account_email, calendar_id, calendar_name, access_token_enc, refresh_token_enc,
              token_expires_at, channel_id, resource_id, channel_token_hash, channel_expires_at, error_notified_at
         FROM calendar_integrations WHERE business_id = $1 AND provider = 'google'`,
      [businessId],
    )
    return result.rows[0]
  }

  /** A usable access token, refreshed and re-sealed when it is about to expire. */
  async accessToken(integration: IntegrationRow): Promise<string> {
    const { cipher, db, tokens } = this.deps
    if (!integration.refresh_token_enc) throw new AccessLostError('no refresh token')
    const fresh = integration.token_expires_at && integration.token_expires_at.getTime() - Date.now() > ACCESS_TOKEN_MARGIN_MS
    if (fresh && integration.access_token_enc) return cipher.decrypt(integration.access_token_enc, sealContext(integration.id, 'access'))

    const refreshToken = cipher.decrypt(integration.refresh_token_enc, sealContext(integration.id, 'refresh'))
    let refreshed
    try {
      refreshed = await tokens.refresh(refreshToken)
    } catch (err) {
      // 400/401 from the token endpoint is invalid_grant: access revoked or expired. Anything else
      // (a timeout, a 5xx) is transient and retried later without breaking the integration.
      if (err instanceof GoogleOAuthError && (err.status === 400 || err.status === 401)) throw new AccessLostError('refresh refused')
      throw err
    }
    const expiresAt = new Date(Date.now() + refreshed.expiresInSeconds * 1000)
    // Google may rotate the refresh token; when it does, the new one replaces the old.
    const newRefresh = refreshed.refreshToken ? cipher.encrypt(refreshed.refreshToken, sealContext(integration.id, 'refresh')) : integration.refresh_token_enc
    const newAccess = cipher.encrypt(refreshed.accessToken, sealContext(integration.id, 'access'))
    await db.query(
      `UPDATE calendar_integrations SET access_token_enc = $2, refresh_token_enc = $3, token_expires_at = $4, updated_at = now() WHERE id = $1`,
      [integration.id, newAccess, newRefresh, expiresAt],
    )
    integration.access_token_enc = newAccess
    integration.refresh_token_enc = newRefresh
    integration.token_expires_at = expiresAt
    return refreshed.accessToken
  }

  /**
   * §8.5: the sync is broken until the owner reconnects. Bookings carry on (imported blocks stop
   * counting, since availability only reads them while the integration is 'on'), and the owner is
   * told once by e-mail.
   */
  async markBroken(integration: IntegrationRow, reason: string): Promise<void> {
    const brokeAt = new Date()
    const updated = await this.deps.db.query<{ id: string }>(
      `UPDATE calendar_integrations SET status = 'error', last_error = $2, last_error_at = $3, updated_at = now(),
              error_notified_at = COALESCE(error_notified_at, $3)
        WHERE id = $1 AND status <> 'error'
        RETURNING id`,
      [integration.id, reason, brokeAt],
    )
    integration.status = 'error'
    // Only the transition into 'error' notifies; later failures find the status already set.
    if (updated.rows.length > 0) await notifyCalendarSyncError(this.deps.db, integration.business_id, brokeAt, this.deps.log)
  }

  /** Brings one appointment's Google event in line with the appointment, whatever happened before. */
  async syncAppointment(appointmentId: string): Promise<'done' | 'skipped'> {
    const { db, api } = this.deps
    const result = await db.query<{
      id: string
      public_ref: string
      business_id: string
      status: string
      starts_at: Date
      ends_at: Date
      google_event_id: string | null
      service_name_snapshot: string
      client_name_snapshot: string
      address: string
      area: string
      city: string
      timezone: string
    }>(
      `SELECT a.id, a.public_ref, a.business_id, a.status, a.starts_at, a.ends_at, a.google_event_id,
              a.service_name_snapshot, a.client_name_snapshot, b.address, b.area, b.city, b.timezone
         FROM appointments a JOIN businesses b ON b.id = a.business_id
        WHERE a.id = $1`,
      [appointmentId],
    )
    const appointment = result.rows[0]
    if (!appointment) return 'skipped'
    const integration = await this.loadIntegration(appointment.business_id)
    if (!integration || integration.status !== 'on' || !integration.calendar_id) return 'skipped'

    const token = await this.accessToken(integration)
    if (STATUSES_WITH_EVENT.includes(appointment.status)) {
      // §8.5: title = service + client name, duration of the service, place = the business.
      const eventId = await api.putEvent(token, integration.calendar_id, appointment.google_event_id, {
        appointmentId: appointment.id,
        summary: `${appointment.service_name_snapshot} — ${appointment.client_name_snapshot}`,
        description: `klnda ${appointment.public_ref}`,
        location: `${appointment.address}, ${appointment.area}, ${appointment.city}`,
        start: appointment.starts_at,
        end: appointment.ends_at,
        timeZone: appointment.timezone,
      })
      if (eventId !== appointment.google_event_id) {
        await db.query('UPDATE appointments SET google_event_id = $2 WHERE id = $1', [appointment.id, eventId])
      }
    } else if (appointment.google_event_id) {
      await api.deleteEvent(token, integration.calendar_id, appointment.google_event_id)
      await db.query('UPDATE appointments SET google_event_id = NULL WHERE id = $1', [appointment.id])
    }
    return 'done'
  }

  /**
   * Works through the outbox. Rows are claimed with SKIP LOCKED, so two runs never sync the same
   * appointment at once. A row is removed once done or once there is nothing left to do; a failure
   * pushes it back with a growing delay. Losing access breaks the integration (one e-mail) and
   * leaves the rows for after the reconnection.
   */
  async drainOutbox(limit = 100): Promise<{ done: number; failed: number }> {
    const { db, log } = this.deps
    // Claimed with a lease, in one statement: due rows are pushed LEASE_MINUTES into the future as
    // they are taken, so an overlapping run (a slow pass and the next one) sees them as not due and
    // never syncs the same appointment twice. A row whose run died simply becomes due again.
    // (SKIP LOCKED alone would not do it: outside a transaction its lock ends with the SELECT.)
    const due = await db.query<{ appointment_id: string; business_id: string; attempts: number }>(
      // The batch is chosen once (materialised CTE): a subquery may be run again by the planner,
      // each run skipping what the last locked, and claim more than `limit` (lib/notifications/queue.ts).
      `WITH due AS MATERIALIZED (
         SELECT appointment_id FROM calendar_outbox
          WHERE next_attempt_at <= now()
          ORDER BY next_attempt_at
          LIMIT $1
          FOR UPDATE SKIP LOCKED)
       UPDATE calendar_outbox o SET next_attempt_at = now() + make_interval(mins => $2)
         FROM due
        WHERE o.appointment_id = due.appointment_id
        RETURNING o.appointment_id, o.business_id, o.attempts`,
      [limit, LEASE_MINUTES],
    )
    let done = 0
    let failed = 0
    for (const row of due.rows) {
      try {
        await this.syncAppointment(row.appointment_id)
        await db.query('DELETE FROM calendar_outbox WHERE appointment_id = $1', [row.appointment_id])
        done += 1
      } catch (err) {
        failed += 1
        const code = err instanceof GoogleApiError ? `http_${err.status}` : err instanceof AccessLostError ? 'access_lost' : 'error'
        if (err instanceof AccessLostError || (err instanceof GoogleApiError && err.status === 401)) {
          const integration = await this.loadIntegration(row.business_id)
          if (integration) await this.markBroken(integration, 'access_lost')
        }
        const minutes = BACKOFF_MINUTES[Math.min(row.attempts, BACKOFF_MINUTES.length - 1)] as number
        await db.query(
          `UPDATE calendar_outbox SET attempts = attempts + 1, last_error = $2, next_attempt_at = now() + make_interval(mins => $3)
            WHERE appointment_id = $1`,
          [row.appointment_id, code, minutes],
        )
        log?.warn({ calendar: 'outbox_failed', appointmentId: row.appointment_id, code }, 'calendar sync of an appointment failed')
      }
    }
    return { done, failed }
  }

  /**
   * Google -> klnda (§8.5 point 2): replaces the business's imported busy blocks with the busy
   * events of the linked calendar over the import horizon. Events klnda created are left out.
   */
  async importBusy(integration: IntegrationRow): Promise<number> {
    const { db, api } = this.deps
    if (integration.status !== 'on' || !integration.calendar_id) return 0
    const timezone = (await db.query<{ timezone: string }>('SELECT timezone FROM businesses WHERE id = $1', [integration.business_id])).rows[0]?.timezone
    const token = await this.accessToken(integration)
    const from = new Date()
    const to = new Date(from.getTime() + IMPORT_HORIZON_DAYS * 86_400_000)
    const busy = await api.listBusy(token, integration.calendar_id, from, to, timezone ?? 'Africa/Douala')

    // One statement: the set is replaced atomically, never half old and half new.
    await db.query(
      `WITH incoming AS (
         SELECT * FROM unnest($2::text[], $3::timestamptz[], $4::timestamptz[]) AS t(external_event_id, starts_at, ends_at)
       ), removed AS (
         DELETE FROM calendar_busy_blocks
          WHERE integration_id = $1 AND external_event_id NOT IN (SELECT external_event_id FROM incoming)
       )
       INSERT INTO calendar_busy_blocks (integration_id, business_id, external_event_id, starts_at, ends_at)
       SELECT $1, $5, external_event_id, starts_at, ends_at FROM incoming
       ON CONFLICT (integration_id, external_event_id)
       DO UPDATE SET starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at, updated_at = now()`,
      [integration.id, busy.map((b) => b.id), busy.map((b) => b.start), busy.map((b) => b.end), integration.business_id],
    )
    await db.query('UPDATE calendar_integrations SET last_sync_at = now() WHERE id = $1', [integration.id])
    return busy.length
  }

  /** Keeps a "watch" channel open on the linked calendar, when a webhook address is configured. */
  async ensureWatch(integration: IntegrationRow): Promise<void> {
    const { db, api, webhookUrl } = this.deps
    if (!webhookUrl || integration.status !== 'on' || !integration.calendar_id) return
    if (integration.channel_id && integration.channel_expires_at && integration.channel_expires_at.getTime() - Date.now() > CHANNEL_RENEW_BEFORE_MS) return
    const token = await this.accessToken(integration)
    if (integration.channel_id && integration.resource_id) {
      await api.stopChannel(token, integration.channel_id, integration.resource_id).catch(() => undefined)
    }
    const channelId = randomUUID()
    const channelToken = generateToken()
    const watched = await api.watch(token, integration.calendar_id, { id: channelId, token: channelToken, address: webhookUrl })
    await db.query(
      `UPDATE calendar_integrations SET channel_id = $2, resource_id = $3, channel_token_hash = $4, channel_expires_at = $5, updated_at = now()
        WHERE id = $1`,
      [integration.id, channelId, watched.resourceId, sha256Hex(channelToken), watched.expiresAt],
    )
  }

  /** The scheduled pass (every 30 minutes; §8.5 says 15, see lib/scheduled/cadence.ts): import, and keep the channel alive, per business. */
  async syncAll(): Promise<{ synced: number; failed: number }> {
    const ids = await this.deps.db.query<{ business_id: string }>(
      `SELECT business_id FROM calendar_integrations WHERE provider = 'google' AND status = 'on' AND calendar_id IS NOT NULL`,
    )
    let synced = 0
    let failed = 0
    for (const { business_id } of ids.rows) {
      const integration = await this.loadIntegration(business_id)
      if (!integration) continue
      try {
        await this.importBusy(integration)
        await this.ensureWatch(integration)
        synced += 1
      } catch (err) {
        failed += 1
        await this.handleFailure(integration, err)
      }
    }
    return { synced, failed }
  }

  /** A failure during an import or a watch renewal: lost access breaks the integration, the rest is retried. */
  async handleFailure(integration: IntegrationRow, err: unknown): Promise<void> {
    if (err instanceof AccessLostError || (err instanceof GoogleApiError && (err.status === 401 || err.status === 403 || err.status === 404))) {
      // 403/404 on the linked calendar: it was deleted, or access to it was removed.
      await this.markBroken(integration, err instanceof GoogleApiError ? `http_${err.status}` : 'access_lost')
      return
    }
    this.deps.log?.warn({ calendar: 'sync_failed', businessId: integration.business_id, status: (err as { status?: number }).status }, 'calendar import failed')
  }

  /**
   * A "watch" notification (POST /api/webhooks/google-calendar). Authenticated by the channel token
   * Google echoes, compared as a hash in constant time against the one stored for that channel;
   * anything that does not match is ignored. Returns whether it was accepted.
   */
  async handleNotification(channelId: string | undefined, channelToken: string | undefined, resourceState: string | undefined): Promise<boolean> {
    if (!channelId || !channelToken) return false
    const result = await this.deps.db.query<{ business_id: string; channel_token_hash: string | null }>(
      `SELECT business_id, channel_token_hash FROM calendar_integrations WHERE channel_id = $1 AND provider = 'google'`,
      [channelId],
    )
    const row = result.rows[0]
    if (!row?.channel_token_hash || !sameDigest(sha256Hex(channelToken), row.channel_token_hash)) return false
    // "sync" is Google confirming the channel exists; there is nothing new to read.
    if (resourceState === 'sync') return true
    const integration = await this.loadIntegration(row.business_id)
    if (!integration) return true
    try {
      await this.importBusy(integration)
    } catch (err) {
      await this.handleFailure(integration, err)
    }
    return true
  }

  /**
   * Disconnect (§8.5): events already pushed stay in Google, appointments stay in klnda. The token
   * is revoked at Google and the row removed (its imported blocks go with it), so nothing keeps a
   * key to the calendar.
   */
  async disconnect(businessId: string): Promise<void> {
    const { db, api, tokens, cipher } = this.deps
    const integration = await this.loadIntegration(businessId)
    if (!integration) return
    try {
      if (integration.refresh_token_enc) {
        const token = await this.accessToken(integration)
        if (integration.channel_id && integration.resource_id) await api.stopChannel(token, integration.channel_id, integration.resource_id).catch(() => undefined)
        await tokens.revoke(cipher.decrypt(integration.refresh_token_enc, sealContext(integration.id, 'refresh')))
      }
    } catch (err) {
      // The owner asked to disconnect: that happens whatever Google answers.
      this.deps.log?.warn({ calendar: 'revoke_failed', businessId, status: (err as { status?: number }).status }, 'could not revoke at Google')
    }
    await db.query('DELETE FROM calendar_outbox WHERE business_id = $1', [businessId])
    // A later connection may target another calendar: its events must not be "updated" there.
    await db.query('UPDATE appointments SET google_event_id = NULL WHERE business_id = $1 AND google_event_id IS NOT NULL', [businessId])
    await db.query(`DELETE FROM calendar_integrations WHERE id = $1`, [integration.id])
  }
}
