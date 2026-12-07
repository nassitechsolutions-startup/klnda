import { describe, expect, it } from 'vitest'
import phoneTable from '../../../../server/test/fixtures/cm-business-phone.json'
import { formatFileSize, MAX_DOCUMENT_BYTES, validateDocumentFile, validateRequired, isValidBusinessPhone } from './validation'

describe('validateRequired', () => {
  it('flags blank and whitespace-only values', () => {
    expect(validateRequired('')).toBe('required')
    expect(validateRequired('   ')).toBe('required')
  })

  it('accepts a non-blank value', () => {
    expect(validateRequired('Salon Éclat')).toBeUndefined()
  })
})

describe('validateDocumentFile', () => {
  it('rejects an unsupported file type', () => {
    const file = new File(['x'], 'doc.png', { type: 'image/png' })
    expect(validateDocumentFile(file)).toBe('unsupportedType')
  })

  it('rejects a file over the 5 MB limit', () => {
    const file = new File([new Uint8Array(MAX_DOCUMENT_BYTES + 1)], 'rccm.pdf', { type: 'application/pdf' })
    expect(validateDocumentFile(file)).toBe('tooLarge')
  })

  it('accepts a PDF within the size limit', () => {
    const file = new File(['x'], 'rccm.pdf', { type: 'application/pdf' })
    expect(validateDocumentFile(file)).toBeUndefined()
  })

  it('accepts a JPEG within the size limit', () => {
    const file = new File(['x'], 'niu.jpg', { type: 'image/jpeg' })
    expect(validateDocumentFile(file)).toBeUndefined()
  })
})

describe('formatFileSize', () => {
  it('formats bytes, kilobytes, and megabytes in French', () => {
    expect(formatFileSize(500, 'fr')).toBe('500 o')
    expect(formatFileSize(740 * 1024, 'fr')).toBe('740 Ko')
    expect(formatFileSize(1.8 * 1024 * 1024, 'fr')).toBe('1.8 Mo')
  })

  it('formats the same sizes in English', () => {
    expect(formatFileSize(500, 'en')).toBe('500 B')
    expect(formatFileSize(740 * 1024, 'en')).toBe('740 KB')
    expect(formatFileSize(1.8 * 1024 * 1024, 'en')).toBe('1.8 MB')
  })
})

// A rule expressed twice drifts: the server's check reads the same table (server/test/lib/cmPhone.test.ts).
const phoneCases: { valid: string[]; invalid: string[] } = phoneTable

describe('isValidBusinessPhone', () => {
  it.each(phoneCases.valid)('accepts %j', (raw) => expect(isValidBusinessPhone(raw)).toBe(true))
  it.each(phoneCases.invalid)('refuses %j', (raw) => expect(isValidBusinessPhone(raw)).toBe(false))
})
