/**
 * Parsing and validation of the KYC files carried as data URLs (spec §9.0 step 2).
 *
 * Extracted from routes/proOnboarding.ts because the draft endpoint and the submit endpoint must
 * agree on what an acceptable file is. They differ only in what they do with an incomplete form:
 * a draft tolerates a missing document, a submission does not. Letting each one carry its own
 * copy of the limits is how the two quietly drift apart.
 */
import { Errors } from './errors.js'
import { ACCEPTED_IMAGE_TYPES, sniffImageType } from './imageStore.js'

/** §9.0: "PDF ou JPG, 5 Mo maximum par pièce". */
export const MAX_DOC_BYTES = 5 * 1024 * 1024
/**
 * The document types §9.0 accepts and the extension each is stored under: one table, so the
 * validation here and the storage in kycDocuments.ts cannot accept different things.
 */
export const DOC_EXTENSION_BY_TYPE: Readonly<Record<string, string>> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg' }
export const ALLOWED_DOC_MIME_TYPES: ReadonlySet<string> = new Set(Object.keys(DOC_EXTENSION_BY_TYPE))
/** §9.1: the logo is JPG/PNG, max 2 MB. */
export const MAX_LOGO_BYTES = 2 * 1024 * 1024
/** The same set as the profile image upload (imageStore.ts), rather than a second copy of it. */
export const ALLOWED_LOGO_MIME_TYPES: ReadonlySet<string> = new Set(ACCEPTED_IMAGE_TYPES)

const DATA_URL_RE = /^data:([^;]+);base64,(.+)$/

export interface ParsedDataUrl {
  mimeType: string
  bytes: Buffer
}

export function parseDataUrl(dataUrl: string): ParsedDataUrl | null {
  const match = DATA_URL_RE.exec(dataUrl)
  if (!match) return null
  const [, mimeType, base64] = match
  if (!mimeType || !base64) return null
  try {
    return { mimeType, bytes: Buffer.from(base64, 'base64') }
  } catch {
    return null
  }
}

/**
 * The PDF header. The format allows it anywhere in the first 1024 bytes, and readers accept it
 * there, so some scanners and generators write a few bytes before it.
 */
const PDF_MAGIC = Buffer.from('%PDF-', 'ascii')
const PDF_HEADER_WINDOW_BYTES = 1024

/**
 * What the bytes actually are, whatever the data URL claims. The data URL's type is written by the
 * client like the bytes are, so it is a claim to check rather than a fact: a file served later as
 * application/pdf has to start like one.
 */
export function sniffDocumentType(bytes: Buffer): string | null {
  if (bytes.subarray(0, PDF_HEADER_WINDOW_BYTES).includes(PDF_MAGIC)) return 'application/pdf'
  if (sniffImageType(bytes) === 'image/jpeg') return 'image/jpeg'
  return null
}

/**
 * Validates a document that is present. Returns null when the file is absent, leaving the caller
 * to decide whether that is an error — which is the one thing the draft and the submit disagree
 * about.
 *
 * The declared mimeType on the envelope is ignored: only the one inside the data URL is trusted,
 * because the envelope's is a client-supplied label over bytes the client also supplied — and even
 * that one has to match what the bytes are. The size is checked before the content is examined.
 */
export function validateDocument(file: { dataUrl: string } | null | undefined, field: string): ParsedDataUrl | null {
  if (!file || !file.dataUrl) return null
  const parsed = parseDataUrl(file.dataUrl)
  if (!parsed) throw Errors.validation(field, 'INVALID')
  if (!ALLOWED_DOC_MIME_TYPES.has(parsed.mimeType)) throw Errors.validation(field, 'INVALID_TYPE')
  if (parsed.bytes.length > MAX_DOC_BYTES) throw Errors.validation(field, 'TOO_LARGE')
  if (sniffDocumentType(parsed.bytes) !== parsed.mimeType) throw Errors.validation(field, 'INVALID_TYPE')
  return parsed
}

/** Same, for step 1's optional logo, with the same check of the bytes as the profile upload. */
export function validateLogo(file: { dataUrl: string } | null | undefined): ParsedDataUrl | null {
  if (!file || !file.dataUrl) return null
  const parsed = parseDataUrl(file.dataUrl)
  if (!parsed || !ALLOWED_LOGO_MIME_TYPES.has(parsed.mimeType)) throw Errors.validation('logo', 'INVALID')
  if (parsed.bytes.length > MAX_LOGO_BYTES) throw Errors.validation('logo', 'TOO_LARGE')
  if (sniffImageType(parsed.bytes) !== parsed.mimeType) throw Errors.validation('logo', 'INVALID')
  return parsed
}

/** Required variant, for /submit: §9.0 makes both documents mandatory to send the dossier. */
export function requireDocument(file: { dataUrl: string } | null | undefined, field: string): ParsedDataUrl {
  const parsed = validateDocument(file, field)
  if (!parsed) throw Errors.validation(field, 'REQUIRED')
  return parsed
}
