import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

// Session/reset tokens: high-entropy random values, so a fast hash is the correct choice (see
// lib/passwords.ts's header comment for the split with bcrypt).
export function generateToken(): string {
  return randomBytes(32).toString('base64url')
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

/** Compares two hex digests in constant time, so the comparison says nothing about a near miss. */
export function sameDigest(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex')
  const right = Buffer.from(b, 'hex')
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right)
}

/** Constant-time equality of two strings (an OAuth state, a nonce). False when lengths differ. */
export function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8')
  const right = Buffer.from(b, 'utf8')
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right)
}
