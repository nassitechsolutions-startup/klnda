// pg wraps Postgres errors as plain objects (not always `instanceof Error` after passing through
// async boundaries), so a structural check is more reliable than instanceof here.
export function isUniqueViolation(err: unknown, constraint: string): boolean {
  if (typeof err !== 'object' || err === null) return false
  const candidate = err as { code?: unknown; constraint?: unknown }
  return candidate.code === '23505' && candidate.constraint === constraint
}
