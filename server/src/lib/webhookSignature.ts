/**
 * Verifies an HMAC-SHA256 webhook signature over the raw body (Zindua's delivery-status webhook).
 *
 * `rawBody` must be the bytes as received: re-serialising the parsed JSON would change key order
 * and whitespace and break every signature, which is why the webhook routes keep the raw string.
 *
 * Accepts a bare hex digest or one prefixed `sha256=` (Zindua documents the prefixed form), in any
 * case. Everything else is refused: a missing secret or header, a digest of the wrong length, a
 * non-hex digest. The comparison is constant-time: one that stops at the first differing byte
 * leaks, through its timing, how much of a guess was right.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

export function verifyWebhookSignature(rawBody: string, header: string | undefined, secret: string): boolean {
  if (!secret) return false
  if (!header) return false

  const provided = header.trim().replace(/^sha256=/i, '').toLowerCase()
  if (!/^[0-9a-f]+$/.test(provided)) return false

  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')
  // Length is not a secret, and timingSafeEqual throws on a length mismatch.
  if (provided.length !== expected.length) return false

  return timingSafeEqual(Buffer.from(provided, 'hex'), Buffer.from(expected, 'hex'))
}
