// The status the API answers an error with. One function, used both by the error handler that
// answers (app.ts) and by error reporting to decide what is a server fault (lib/sentry.ts): a rule
// expressed twice drifts, and here the drift would either hide real 500s from Sentry or let every
// malformed request flood it.
import { ZodError } from 'zod'
import { ApiError } from './errors.js'
import { isInvalidTextRepresentation } from './pgErrors.js'

/** A framework error (malformed JSON, unsupported content type, …) carrying its own 4xx. */
export function hasClientStatusCode(err: unknown): err is { statusCode: number } {
  if (typeof err !== 'object' || err === null || !('statusCode' in err)) return false
  const statusCode = (err as { statusCode: unknown }).statusCode
  return typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500
}

export function statusForError(err: unknown): number {
  if (err instanceof ApiError) return err.statusCode
  if (err instanceof ZodError) return 400
  if (hasClientStatusCode(err)) return err.statusCode
  // A value of the wrong shape that still reaches a query is the caller's mistake, not a failure.
  if (isInvalidTextRepresentation(err)) return 400
  return 500
}

/** Whether an error is the server's fault: what error reporting is for. */
export function isServerFault(err: unknown): boolean {
  return statusForError(err) >= 500
}
