/** Shortest accepted scheduler secret: 32 bytes of entropy, as base64url. */
export const MIN_SCHEDULER_SECRET_LENGTH = 43

/**
 * SCHEDULER_SECRET, the bearer secret of POST /internal/tasks/:name (routes/scheduledTasks.ts).
 * Unset means the route does not exist; a secret too short to resist guessing is refused outright.
 */
export function parseSchedulerSecret(raw: string | undefined): string | undefined {
  const secret = raw?.trim() || undefined
  if (secret !== undefined && secret.length < MIN_SCHEDULER_SECRET_LENGTH) {
    throw new Error(`SCHEDULER_SECRET must be at least ${MIN_SCHEDULER_SECRET_LENGTH} characters (32 random bytes, base64url).`)
  }
  return secret
}

/**
 * An on/off setting: unset or empty is off, and only `true` or `false` are accepted. A typo such
 * as `yes` or `True ` fails at start-up instead of silently meaning off.
 */
export function parseBooleanFlag(name: string, raw: string | undefined): boolean {
  const value = raw?.trim()
  if (!value || value === 'false') return false
  if (value === 'true') return true
  throw new Error(`${name} must be "true" or "false".`)
}
