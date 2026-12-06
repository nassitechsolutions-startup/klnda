// pg wraps Postgres errors as plain objects (not always `instanceof Error` after passing through
// async boundaries), so a structural check is more reliable than instanceof here.
export function isUniqueViolation(err: unknown, constraint: string): boolean {
  if (typeof err !== 'object' || err === null) return false
  const candidate = err as { code?: unknown; constraint?: unknown }
  return candidate.code === '23505' && candidate.constraint === constraint
}

// The appointments_no_overlap EXCLUDE constraint (klnda-spec.md §5.5) is the final guard against
// a race between the availability re-check and the insert — spec §7.2's SLOT_TAKEN error covers
// both cases.
export function isExclusionViolation(err: unknown, constraint: string): boolean {
  if (typeof err !== 'object' || err === null) return false
  const candidate = err as { code?: unknown; constraint?: unknown }
  return candidate.code === '23P01' && candidate.constraint === constraint
}

// 22P02 (invalid_text_representation): a value that does not parse as its column's type, such as
// an id that is not a uuid. Inputs are checked before they reach a query; this is the safety net
// for one that was not, so the caller gets a 400 rather than a 500.
export function isInvalidTextRepresentation(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false
  return (err as { code?: unknown }).code === '22P02'
}

// The database could not be reached at all: no connection within the pool's timeout, the
// connection dropped while opening, the host did not resolve. Says nothing about the work itself,
// only that it never got a database to run on. Codes are node's (ECONN*, ETIMEDOUT, ENOTFOUND) and
// Postgres's connection class (08xxx, and 57P01 when the server shut the connection down).
const CONNECTION_CODES = new Set(['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', '57P01', '08000', '08001', '08003', '08006'])
const CONNECTION_MESSAGES = /timeout exceeded when trying to connect|Connection terminated (due to connection timeout|unexpectedly)/

export function isConnectionFailure(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false
  const { code, message } = err as { code?: unknown; message?: unknown }
  if (typeof code === 'string' && CONNECTION_CODES.has(code)) return true
  return typeof message === 'string' && CONNECTION_MESSAGES.test(message)
}
