// Zindua client: transactional e-mail and WhatsApp notices behind a single send endpoint.
// Reference: https://zindua.run/developers
//
//   POST {baseUrl}/api/v1/send
//   Authorization: Bearer znd_live_… | znd_test_…
//   { to, channel: 'email' | 'whatsapp', template: '<slug>', lang: 'fr' | 'en', variables: {…} }
//   → 202 { success, status: 'queued', logId, channel, langUsed, langFallback, testMode }
//
// Content lives in dashboard-side templates addressed by slug, so the server never ships copy;
// it ships a slug plus variables. That is also why §15's `template_key` column maps one-to-one
// onto a Zindua template slug.

import { DEFAULT_TIMEOUT_MS, MessagingError, withTimeout, type FetchLike, type Locale, type MessagingChannel } from './types.js'

export const ZINDUA_BASE_URL = 'https://zindua.run'

export interface ZinduaClientOptions {
  apiKey: string
  baseUrl?: string
  fetchImpl?: FetchLike
  timeoutMs?: number
}

export interface ZinduaSendRequest {
  /** E-mail address for the `email` channel, E.164 phone number for `whatsapp`. */
  to: string
  channel: Extract<MessagingChannel, 'email' | 'whatsapp'>
  /** Dashboard template slug — the spec's `template_key` (§15). */
  template: string
  locale: Locale
  variables?: Record<string, string>
  /** E-mail only; ignored by Zindua on the WhatsApp channel. */
  replyTo?: string
}

interface ZinduaSendResponse {
  success?: boolean
  status?: string
  logId?: string
  langUsed?: string
  langFallback?: boolean
}

/**
 * Statuses that mean "this channel is unusable right now, try the other one":
 *   403 plan limit reached / subscription issue
 *   422 WhatsApp not connected, or the template has no WhatsApp body
 *   429 rate limited
 *   5xx provider-side failure
 * Everything else is a bug on our side — a bad key (401), an unknown slug (404), a malformed
 * body (400). Falling back on those would hide a misconfiguration behind a working SMS, which is
 * exactly the kind of silent downgrade the project's security baseline forbids.
 */
function isFallbackEligible(status: number): boolean {
  return status === 403 || status === 422 || status === 429 || status >= 500
}

function parseRetryAfterSeconds(payload: unknown): number | undefined {
  if (typeof payload !== 'object' || payload === null || !('retryAfterSec' in payload)) return undefined
  const value = (payload as { retryAfterSec: unknown }).retryAfterSec
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export class ZinduaClient {
  private readonly apiKey: string
  private readonly baseUrl: string
  private readonly fetchImpl: FetchLike
  private readonly timeoutMs: number

  constructor(options: ZinduaClientOptions) {
    if (!options.apiKey) throw new Error('ZinduaClient requires an API key')
    this.apiKey = options.apiKey
    this.baseUrl = (options.baseUrl ?? ZINDUA_BASE_URL).replace(/\/+$/, '')
    this.fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike)
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  }

  async send(request: ZinduaSendRequest): Promise<{ logId?: string }> {
    const body: Record<string, unknown> = {
      to: request.to,
      channel: request.channel,
      template: request.template,
      lang: request.locale,
    }
    if (request.variables) body.variables = request.variables
    if (request.replyTo && request.channel === 'email') body.replyTo = request.replyTo

    return withTimeout(this.timeoutMs, request.channel, async (signal) => {
      const response = await this.fetchImpl(`${this.baseUrl}/api/v1/send`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal,
      })

      const raw = await response.text()
      let payload: ZinduaSendResponse = {}
      try {
        payload = raw ? (JSON.parse(raw) as ZinduaSendResponse) : {}
      } catch {
        payload = {}
      }

      if (!response.ok) {
        throw new MessagingError(`Zindua rejected a ${request.channel} send with HTTP ${response.status}`, {
          channel: request.channel,
          status: response.status,
          fallbackEligible: isFallbackEligible(response.status),
          retryAfterSeconds: parseRetryAfterSeconds(payload),
        })
      }

      // A 2xx with success:false has been observed on partially-accepted sends; treating it as a
      // success would drop the message silently, which §15 point 3 explicitly forbids.
      if (payload.success === false) {
        throw new MessagingError(`Zindua accepted the request but reported failure on ${request.channel}`, {
          channel: request.channel,
          status: response.status,
          fallbackEligible: true,
        })
      }

      return { logId: payload.logId }
    })
  }
}
