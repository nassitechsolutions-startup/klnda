// Pure rules behind the contact-message endpoints (spec §13.3, §14.1, §5.7).

export type ContactMessageStatus = 'new' | 'read' | 'done'

export interface ContactMessageRow {
  id: string
  name: string
  email: string
  body: string
  status: ContactMessageStatus
  received_at: Date
}

export interface ContactMessageView {
  id: string
  name: string
  email: string
  body: string
  status: ContactMessageStatus
  receivedAt: string
}

export function contactMessageView(row: ContactMessageRow): ContactMessageView {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    body: row.body,
    status: row.status,
    receivedAt: row.received_at.toISOString(),
  }
}

/**
 * Whether a status change is allowed.
 *
 * `read` only ever moves forward from `new`: §13.3 has the admin open a message to mark it read,
 * and re-reading a handled message must not drag it back into the unhandled pile. `done` is
 * reachable from anywhere, including from `done` itself, so a double click is harmless rather
 * than an error the admin has to understand.
 */
export function canTransition(from: ContactMessageStatus, to: Exclude<ContactMessageStatus, 'new'>): boolean {
  if (to === 'done') return true
  return from === 'new'
}

/** Per-IP ceiling for the public form, counted over the window below. */
export const PUBLIC_SUBMISSIONS_PER_WINDOW = 5
export const PUBLIC_SUBMISSION_WINDOW_MINUTES = 60

/**
 * The public form is an unauthenticated write, which makes it the one endpoint anyone on the
 * internet can use to put rows in the database. Without a ceiling, a single script fills the
 * back-office inbox and buries real messages, which is a denial of service against the support
 * process rather than against the server.
 *
 * Counted per source IP in Postgres rather than in memory, so the limit survives a restart and
 * holds across instances — the app processes are meant to be stateless (Twelve-Factor, factor 6).
 */
export function isOverPublicLimit(recentCount: number): boolean {
  return recentCount >= PUBLIC_SUBMISSIONS_PER_WINDOW
}
