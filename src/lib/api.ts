// Thin fetch wrapper for the klnda API (server/, see server/src/app.ts). Every call carries
// credentials so the session cookie round-trips, and every non-2xx response is parsed into the
// server's stable `{ error: { code, field?, retryAfterSeconds? } }` shape (server/src/lib/errors.ts)
// rather than a generic HTTP error — callers branch on `code`, never on status text or a message.
const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8787'

export class ApiRequestError extends Error {
  readonly code: string
  readonly field?: string
  readonly retryAfterSeconds?: number

  constructor(code: string, field?: string, retryAfterSeconds?: number) {
    super(code)
    this.code = code
    this.field = field
    this.retryAfterSeconds = retryAfterSeconds
  }
}

interface ErrorBody {
  error?: { code?: string; field?: string; retryAfterSeconds?: number }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      credentials: 'include',
      // Only set when there's an actual JSON body: Fastify's parser rejects a request that
      // declares Content-Type: application/json but sends an empty body (bodyless POSTs like
      // phone/send-code and logout), which surfaced as a 500 until this was found by actually
      // driving the app against the real API.
      headers: options.body ? { 'Content-Type': 'application/json', ...options.headers } : options.headers,
    })
  } catch {
    // Network failure, CORS block, or the API being down — none of these are the server's own
    // {error:{code}} shape, so they get one dedicated code the caller can still branch on.
    throw new ApiRequestError('NETWORK_ERROR')
  }

  const body: unknown = response.status === 204 ? null : await response.json().catch(() => null)

  if (!response.ok) {
    const errorBody = (body ?? {}) as ErrorBody
    throw new ApiRequestError(errorBody.error?.code ?? 'UNKNOWN_ERROR', errorBody.error?.field, errorBody.error?.retryAfterSeconds)
  }

  return body as T
}

// For endpoints that return a file rather than JSON (payment receipts) — same credentials/error
// handling as apiFetch, minus the JSON parsing.
export async function apiFetchBlob(path: string): Promise<Blob> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { credentials: 'include' })
  } catch {
    throw new ApiRequestError('NETWORK_ERROR')
  }
  if (!response.ok) throw new ApiRequestError(response.status === 404 ? 'NOT_FOUND' : 'UNKNOWN_ERROR')
  return response.blob()
}
