// Shared vocabulary for the outbound messaging providers (spec §15).
//
// The spec's notification matrix routes every client-facing appointment message "WhatsApp first,
// automatic SMS fallback". That rule needs two things from a provider layer: a per-channel
// transport, and a way to tell a *retryable* failure (fall back to the other channel) from a
// *permanent* one (give up, the message is undeliverable either way). `MessagingError` carries
// that distinction so the routing policy in otpRouting.ts never has to inspect HTTP statuses.

export type MessagingChannel = 'whatsapp' | 'sms' | 'email'

export type Locale = 'fr' | 'en'

export class MessagingError extends Error {
  readonly channel: MessagingChannel
  readonly status?: number
  /**
   * The provider's own machine-readable code when it sends one, e.g. Zindua's
   * `EMAIL_SERVICE_NOT_CONFIGURED` or `TEMPLATE_NOT_FOUND`. More precise than the HTTP status,
   * which the same provider reuses for unrelated causes, and what the notification queue will
   * branch on to decide whether a retry could ever succeed.
   */
  readonly providerCode?: string
  /** True when the *other* channel is worth trying: API error, plan/rate limit, timeout, 5xx. */
  readonly fallbackEligible: boolean
  readonly retryAfterSeconds?: number

  constructor(
    message: string,
    opts: {
      channel: MessagingChannel
      status?: number
      providerCode?: string
      fallbackEligible: boolean
      retryAfterSeconds?: number
      cause?: unknown
    },
  ) {
    super(message, { cause: opts.cause })
    this.name = 'MessagingError'
    this.channel = opts.channel
    this.status = opts.status
    this.providerCode = opts.providerCode
    this.fallbackEligible = opts.fallbackEligible
    this.retryAfterSeconds = opts.retryAfterSeconds
  }
}

/**
 * Minimal `fetch` shape the provider clients depend on. Declaring it explicitly, rather than
 * reusing the global `typeof fetch`, is what lets a unit test inject a fake without a network
 * stack or a running server (testing baseline: dependency injection over mocking the world).
 */
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{
  ok: boolean
  status: number
  text(): Promise<string>
}>

export const DEFAULT_TIMEOUT_MS = 10_000

/**
 * Wraps a provider call in an AbortController so a hung HTTP request becomes a fallback-eligible
 * failure instead of blocking the notification worker forever. Spec §15 point 2 asks for the SMS
 * fallback on "absence d'accusé de livraison au bout de 120 secondes"; neither provider exposes a
 * WhatsApp delivery receipt (see providers/README.md), so a request-level timeout is the closest
 * honest equivalent and is deliberately much shorter.
 */
export async function withTimeout<T>(timeoutMs: number, channel: MessagingChannel, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await run(controller.signal)
  } catch (err) {
    if (err instanceof MessagingError) throw err
    const aborted = controller.signal.aborted
    throw new MessagingError(aborted ? `${channel} request timed out after ${timeoutMs}ms` : `${channel} request failed`, {
      channel,
      fallbackEligible: true,
      cause: err,
    })
  } finally {
    clearTimeout(timer)
  }
}
