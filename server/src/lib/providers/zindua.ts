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

/**
 * Supplied as `{{appName}}` on every send.
 *
 * Zindua's template editor offers `appName` as a built-in token and its stock models use it, so a
 * template can reference it without the server knowing. Injecting it centrally means a template
 * that uses it renders correctly instead of leaving a blank in a subject line, and the next
 * twenty templates of §15 get it for free. Always lowercase: the brand is written `klnda` even at
 * the start of a sentence.
 */
export const APP_NAME = 'klnda'

/**
 * Converts a §15 template key into the slug Zindua stores.
 *
 * `notifications.template_key` uses underscores, because it is the spec's own vocabulary and a
 * Postgres enum-like value. Zindua's dashboard writes template names with hyphens — typing
 * `appt_requested_client` into its "Template name (reference)" field saves
 * `appt-requested-client` — which is why the two templates that already exist there are called
 * `otp-verification` and `password-reset`.
 *
 * Without this, every §15 notification would answer TEMPLATE_NOT_FOUND: the key would be correct
 * on our side, the template would exist on theirs, and nothing would match. Translating here
 * rather than renaming the keys keeps the spec's vocabulary intact in the database, the matrix and
 * the idempotency keys, and confines the provider's naming convention to the provider's client.
 *
 * Idempotent on a slug that is already hyphenated, so the two configured by environment variable
 * pass through unchanged.
 */
export function toTemplateSlug(templateKey: string): string {
  return templateKey.replace(/_/g, '-')
}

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
  /** Machine-readable error code on a failure, e.g. "TEMPLATE_NOT_FOUND". */
  code?: string
  error?: string
  hint?: string
}

/**
 * Provider codes that no retry and no other channel can fix, whatever HTTP status carries them.
 * Observed against the live API: a missing template and a malformed number both arrive with a
 * 4xx, but pinning the code as well means a later status change cannot silently turn a
 * misconfiguration into an endless retry.
 */
const PERMANENT_PROVIDER_CODES = new Set(['TEMPLATE_NOT_FOUND', 'INVALID_PHONE', 'EMAIL_SERVICE_NOT_CONFIGURED'])

/**
 * Whether the *other* channel is worth trying.
 *
 * Statuses that mean "this channel is unusable right now": 402 account out of credit, 403 plan
 * limit, 422 channel not connected, 429 rate limited, 5xx provider-side failure. 402 was missing
 * until an empty Zindua account blocked every sign-up at the phone step in production: an unpaid
 * account is as unusable as an exhausted plan, and nothing about it is our misconfiguration. Everything else is a bug on our side,
 * a bad key (401), an unknown slug (404) or a malformed body (400); falling back on those would
 * hide a misconfiguration behind a working SMS, exactly the silent downgrade the project's
 * security baseline forbids.
 *
 * Two refinements, both learned by probing the live API rather than reading the docs:
 *
 *  - a known-permanent provider code always wins over the status, so a missing template or a
 *    malformed number can never become a retry loop;
 *  - on the **email** channel nothing is fallback-eligible, because there is no second e-mail
 *    transport. `EMAIL_SERVICE_NOT_CONFIGURED` arrives as a 422, the same status that on
 *    WhatsApp legitimately means "fall back to SMS" — treating it as retryable would have the
 *    queue hammering a provider that cannot deliver until a human connects one.
 */
function isFallbackEligible(status: number, channel: 'email' | 'whatsapp', providerCode: string | undefined): boolean {
  if (providerCode && PERMANENT_PROVIDER_CODES.has(providerCode)) return false
  if (channel === 'email') return false
  return status === 402 || status === 403 || status === 422 || status === 429 || status >= 500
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
      template: toTemplateSlug(request.template),
      lang: request.locale,
      // appName first so an explicit caller value still wins.
      variables: { appName: APP_NAME, ...request.variables },
    }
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
        const providerCode = payload.code
        throw new MessagingError(
          `Zindua rejected a ${request.channel} send with HTTP ${response.status}${providerCode ? ` (${providerCode})` : ''}`,
          {
            channel: request.channel,
            status: response.status,
            providerCode,
            fallbackEligible: isFallbackEligible(response.status, request.channel, providerCode),
            retryAfterSeconds: parseRetryAfterSeconds(payload),
          },
        )
      }

      // A 2xx with success:false has been observed on partially-accepted sends; treating it as a
      // success would drop the message silently, which §15 point 3 explicitly forbids.
      if (payload.success === false) {
        // The request was accepted and the message still did not go out, so the other channel is
        // worth trying — the 2xx status itself says nothing about retryability here, which is why
        // this does not go through isFallbackEligible's status rules. The two exceptions that do
        // apply are a permanent provider code, and the e-mail channel having no second transport.
        const permanent = payload.code !== undefined && PERMANENT_PROVIDER_CODES.has(payload.code)
        throw new MessagingError(`Zindua accepted the request but reported failure on ${request.channel}`, {
          channel: request.channel,
          status: response.status,
          providerCode: payload.code,
          fallbackEligible: !permanent && request.channel !== 'email',
        })
      }

      return { logId: payload.logId }
    })
  }
}
