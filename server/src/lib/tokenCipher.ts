import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

// Encryption at rest for the Google Calendar OAuth tokens (spec §5.3: "chiffré au repos, jamais
// renvoyé par l'API"). A refresh token is a standing key to a business's calendar: a database dump
// alone must not be enough to use it.
//
// AES-256-GCM from Node's crypto (no custom cryptography), a fresh 96-bit IV per value, and
// additional authenticated data naming the row and the field, so a ciphertext copied into another
// row or another column fails to decrypt instead of being used there.
//
// Keys come from TOKEN_ENCRYPTION_KEYS as `id:base64key[,id:base64key…]`. The first key encrypts;
// every listed key can decrypt, which is what makes rotation possible: add a new key first, let
// values be rewritten (each token refresh re-encrypts), then drop the old one.

const VERSION = 'v1'
const KEY_BYTES = 32
const IV_BYTES = 12

export class TokenCipherError extends Error {}

export interface TokenCipher {
  encrypt(plaintext: string, context: string): string
  decrypt(sealed: string, context: string): string
}

export function parseTokenKeys(raw: string): Map<string, Buffer> {
  const keys = new Map<string, Buffer>()
  for (const entry of raw.split(',').map((e) => e.trim()).filter(Boolean)) {
    const separator = entry.indexOf(':')
    const id = entry.slice(0, separator)
    const key = Buffer.from(entry.slice(separator + 1), 'base64')
    if (separator <= 0 || !/^[a-z0-9-]{1,16}$/i.test(id)) throw new TokenCipherError('TOKEN_ENCRYPTION_KEYS: each entry is id:base64key, id in [a-z0-9-]{1,16}')
    if (key.length !== KEY_BYTES) throw new TokenCipherError(`TOKEN_ENCRYPTION_KEYS: key "${id}" must decode to ${KEY_BYTES} bytes`)
    if (keys.has(id)) throw new TokenCipherError(`TOKEN_ENCRYPTION_KEYS: key id "${id}" is listed twice`)
    keys.set(id, key)
  }
  if (keys.size === 0) throw new TokenCipherError('TOKEN_ENCRYPTION_KEYS is empty')
  return keys
}

export class AesGcmTokenCipher implements TokenCipher {
  private readonly currentId: string

  constructor(private readonly keys: Map<string, Buffer>) {
    const first = keys.keys().next()
    if (first.done) throw new TokenCipherError('no encryption key')
    this.currentId = first.value
  }

  encrypt(plaintext: string, context: string): string {
    const key = this.keys.get(this.currentId) as Buffer
    const iv = randomBytes(IV_BYTES)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(Buffer.from(context, 'utf8'))
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
    const tag = cipher.getAuthTag()
    return [VERSION, this.currentId, iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join(':')
  }

  decrypt(sealed: string, context: string): string {
    const parts = sealed.split(':')
    if (parts.length !== 5 || parts[0] !== VERSION) throw new TokenCipherError('unreadable sealed value')
    const [, keyId, iv, tag, ciphertext] = parts as [string, string, string, string, string]
    const key = this.keys.get(keyId)
    if (!key) throw new TokenCipherError(`sealed with unknown key "${keyId}"`)
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'))
      decipher.setAAD(Buffer.from(context, 'utf8'))
      decipher.setAuthTag(Buffer.from(tag, 'base64url'))
      return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8')
    } catch {
      // Wrong key, wrong row, or tampered: all the same to the caller, and nothing is echoed.
      throw new TokenCipherError('sealed value failed authentication')
    }
  }

  /** Whether a value was sealed with an older key, so a caller can re-encrypt it. */
  isStale(sealed: string): boolean {
    return sealed.split(':')[1] !== this.currentId
  }
}
