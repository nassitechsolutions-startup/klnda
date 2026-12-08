import type { Queryable } from '../../db.js'

/**
 * The bell in each space: one notification per event and person, beside the WhatsApp and e-mail
 * messages for the same event. Written where those are queued (queue.ts enqueue), and for the
 * admins on events that concern the back-office (notifyAdmins).
 *
 * Kept short on personal data: only the fields the text shows (names, the slot, a reference, an
 * amount), never a phone number, an address or a link carrying a secret. Removed after
 * IN_APP_RETENTION_DAYS (lib/jobs/runJobs.ts).
 */

/** Payload fields a notification may keep; everything else in a message's payload is dropped. */
const KEPT_FIELDS = ['businessName', 'clientName', 'serviceName', 'slot', 'proposedSlot', 'currentSlot', 'publicRef', 'reason', 'declineReason', 'daysBefore', 'amountXaf', 'slotAt', 'proposedSlotAt', 'currentSlotAt', 'timeZone'] as const

export const IN_APP_RETENTION_DAYS = 90

/** How many notifications the bell shows. */
export const IN_APP_PAGE_SIZE = 30

export function inAppPayload(payload: Record<string, unknown> | undefined): Record<string, string | number> {
  const kept: Record<string, string | number> = {}
  for (const field of KEPT_FIELDS) {
    const value = payload?.[field]
    if (typeof value === 'string' && value.length > 0) kept[field] = value.slice(0, 200)
    else if (typeof value === 'number' && Number.isFinite(value)) kept[field] = value
  }
  return kept
}

export async function recordInApp(
  db: Queryable,
  notification: { userId: string; kind: string; logicalKey: string; payload?: Record<string, unknown> },
): Promise<void> {
  await db.query(
    `INSERT INTO in_app_notifications (user_id, kind, payload, logical_key)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, logical_key) DO NOTHING`,
    [notification.userId, notification.kind, JSON.stringify(inAppPayload(notification.payload)), notification.logicalKey],
  )
}

/** The same notification for every active admin of the back-office. */
export async function notifyAdmins(db: Queryable, notification: { kind: string; logicalKey: string; payload?: Record<string, unknown> }): Promise<void> {
  await db.query(
    `INSERT INTO in_app_notifications (user_id, kind, payload, logical_key)
     SELECT id, $1, $2, $3 FROM users
      WHERE role IN ('admin', 'superadmin') AND deleted_at IS NULL AND status = 'active'
     ON CONFLICT (user_id, logical_key) DO NOTHING`,
    [notification.kind, JSON.stringify(inAppPayload(notification.payload)), notification.logicalKey],
  )
}

export interface InAppNotification {
  id: string
  kind: string
  payload: Record<string, string | number>
  createdAt: string
  readAt: string | null
}

/** The latest notifications of one person, and how many are unread. Scoped to that person only. */
export async function listInApp(db: Queryable, userId: string): Promise<{ items: InAppNotification[]; unread: number }> {
  const [items, unread] = await Promise.all([
    db.query<{ id: string; kind: string; payload: Record<string, string | number>; created_at: Date; read_at: Date | null }>(
      `SELECT id, kind, payload, created_at, read_at FROM in_app_notifications
        WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [userId, IN_APP_PAGE_SIZE],
    ),
    db.query<{ count: string }>('SELECT count(*) FROM in_app_notifications WHERE user_id = $1 AND read_at IS NULL', [userId]),
  ])
  return {
    items: items.rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      payload: row.payload,
      createdAt: row.created_at.toISOString(),
      readAt: row.read_at?.toISOString() ?? null,
    })),
    unread: Number(unread.rows[0]?.count ?? 0),
  }
}

/** Marks some (or all) of one person's notifications read. Another person's ids change nothing. */
export async function markInAppRead(db: Queryable, userId: string, ids?: readonly string[]): Promise<number> {
  const result = ids
    ? await db.query('UPDATE in_app_notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2::uuid[]) AND read_at IS NULL', [userId, ids])
    : await db.query('UPDATE in_app_notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [userId])
  return result.rowCount ?? 0
}
