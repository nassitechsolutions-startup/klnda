import { createHash, randomBytes } from 'node:crypto'

// Session/reset tokens: high-entropy random values, so a fast hash is the correct choice (see
// lib/passwords.ts's header comment for the split with bcrypt).
export function generateToken(): string {
  return randomBytes(32).toString('base64url')
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}
