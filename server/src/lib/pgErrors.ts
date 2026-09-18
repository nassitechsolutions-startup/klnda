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
