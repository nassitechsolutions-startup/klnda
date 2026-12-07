// Step 1 validation from docs/klnda-spec.md §9.0 — every field is required except the logo, and
// unlike the client auth flow there is no phone-format rule specified here, only presence.
export type RequiredFieldError = 'required'
export function validateRequired(value: string): RequiredFieldError | undefined {
  return value.trim() ? undefined : 'required'
}

/**
 * The business phone: 9 digits starting with 6, any spacing, with or without +237. The server
 * applies the same rule (server/src/lib/cmPhone.ts); both tests read one case table. Checked here
 * so the person is told at the field, not after sending the whole form.
 */
export function isValidBusinessPhone(raw: string): boolean {
  let digits = raw.replace(/\D/g, '')
  if (digits.startsWith('237') && digits.length === 12) digits = digits.slice(3)
  return digits.length === 9 && digits.startsWith('6')
}

// Step 2 (KYC documents, spec §9.0): PDF or JPG, 5 MB max per file.
export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024
const ACCEPTED_DOCUMENT_TYPES = ['application/pdf', 'image/jpeg']

export type DocumentFileError = 'unsupportedType' | 'tooLarge'
export function validateDocumentFile(file: File): DocumentFileError | undefined {
  if (!ACCEPTED_DOCUMENT_TYPES.includes(file.type)) return 'unsupportedType'
  if (file.size > MAX_DOCUMENT_BYTES) return 'tooLarge'
  return undefined
}

export function formatFileSize(bytes: number, lang: string): string {
  const units = lang === 'fr' ? ['o', 'Ko', 'Mo'] : ['B', 'KB', 'MB']
  if (bytes < 1024) return `${bytes} ${units[0]}`
  const kb = bytes / 1024
  if (kb < 1024) return `${Math.round(kb)} ${units[1]}`
  return `${(kb / 1024).toFixed(1)} ${units[2]}`
}
