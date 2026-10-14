// MboaSMS client: SMS delivery, with direct routing to MTN, Orange and Camtel in Cameroon.
// Reference: https://mboasms.com/api-docs
//
//   POST {baseUrl}/api/v1/developer/sms/send
//   X-API-Key: <key>
//   Idempotency-Key: <key>            -- max 255 chars; 409 if reused with different content
//   { phoneNumbers: ['+237…'], message, senderId? }
//   → 200/202 { requestId, status: 'ACCEPTED'|'PENDING'|'PARTIAL'|'FAILED', success, results[…] }
//
// Two things matter for §15 compliance. The Idempotency-Key header maps directly onto the spec's
// "jamais deux envois pour le même idempotency_key" rule, so the queue's logical key suffixed by
// channel can be passed straight through. And the body is normalised to the GSM 7-bit alphabet
// provider-side: accents survive, emoji and the euro sign do not, so SMS copy must stay plain.

import { DEFAULT_TIMEOUT_MS, MessagingError, withTimeout, type FetchLike } from './types.js'

export const MBOASMS_BASE_URL = 'https://api.mboasms.com'

/** Provider limit: a single send call accepts at most 100 recipients. */
export const MBOASMS_MAX_RECIPIENTS = 100

/** Provider limit: Idempotency-Key is capped at 255 characters. */
export const MBOASMS_MAX_IDEMPOTENCY_KEY_LENGTH = 255

export interface MboaSmsClientOptions {
  apiKey: string
  /** Pre-validated sender ID. Omitted, the account's company identifier is used instead. */
  senderId?: string
  baseUrl?: string
  fetchImpl?: FetchLike
  timeoutMs?: number
}

export interface MboaSmsSendRequest {
  phoneNumbers: string[]
  message: string
  idempotencyKey?: string
}

interface MboaSmsSendResponse {
  requestId?: string
  status?: 'ACCEPTED' | 'PENDING' | 'PARTIAL' | 'FAILED'
  success?: boolean
  failedCount?: number
  remainingCredit?: number
}

/**
 * 402 means the account is out of credit and 409 means the idempotency key was replayed with a
 * different body. Neither is fixed by retrying on another channel, and both need a human: the
 * first a top-up, the second a bug fix. 401/400/404 are likewise ours to fix. Everything else —
 * 429 rate limit, 5xx — is worth retrying.
 */
function isFallbackEligible(status: number): boolean {
  return status === 429 || status >= 500
}

export class MboaSmsClient {
  private readonly apiKey: string
  private readonly senderId?: string
  private readonly baseUrl: string
  private readonly fetchImpl: FetchLike
  private readonly timeoutMs: number

  constructor(options: MboaSmsClientOptions) {
    if (!options.apiKey) throw new Error('MboaSmsClient requires an API key')
    this.apiKey = options.apiKey
    this.senderId = options.senderId
    this.baseUrl = (options.baseUrl ?? MBOASMS_BASE_URL).replace(/\/+$/, '')
    this.fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike)
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  }

  async send(request: MboaSmsSendRequest): Promise<{ requestId?: string }> {
    if (request.phoneNumbers.length === 0) throw new Error('MboaSmsClient.send requires at least one recipient')
    if (request.phoneNumbers.length > MBOASMS_MAX_RECIPIENTS) {
      throw new Error(`MboaSMS accepts at most ${MBOASMS_MAX_RECIPIENTS} recipients per request`)
    }

    const headers: Record<string, string> = {
      'X-API-Key': this.apiKey,
      'Content-Type': 'application/json',
    }
    if (request.idempotencyKey) {
      if (request.idempotencyKey.length > MBOASMS_MAX_IDEMPOTENCY_KEY_LENGTH) {
        throw new Error(`Idempotency key exceeds MboaSMS's ${MBOASMS_MAX_IDEMPOTENCY_KEY_LENGTH}-character limit`)
      }
      headers['Idempotency-Key'] = request.idempotencyKey
    }

    const body: Record<string, unknown> = { phoneNumbers: request.phoneNumbers, message: request.message }
    if (this.senderId) body.senderId = this.senderId

    return withTimeout(this.timeoutMs, 'sms', async (signal) => {
      const response = await this.fetchImpl(`${this.baseUrl}/api/v1/developer/sms/send`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
      })

      const raw = await response.text()
      let payload: MboaSmsSendResponse = {}
      try {
        payload = raw ? (JSON.parse(raw) as MboaSmsSendResponse) : {}
      } catch {
        payload = {}
      }

      if (!response.ok) {
        throw new MessagingError(`MboaSMS rejected a send with HTTP ${response.status}`, {
          channel: 'sms',
          status: response.status,
          fallbackEligible: isFallbackEligible(response.status),
        })
      }

      // PENDING is a success: credits are reserved and the final result is polled from
      // statusUrl. FAILED means no recipient was accepted at all.
      if (payload.status === 'FAILED' || payload.success === false) {
        throw new MessagingError('MboaSMS accepted the request but no recipient was queued', {
          channel: 'sms',
          status: response.status,
          fallbackEligible: false,
        })
      }

      return { requestId: payload.requestId }
    })
  }
}
