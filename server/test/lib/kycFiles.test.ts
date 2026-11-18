import { describe, expect, it } from 'vitest'
import { sniffDocumentType, validateDocument, validateLogo } from '../../src/lib/kycFiles.js'

function dataUrl(mimeType: string, bytes: Buffer): { dataUrl: string } {
  return { dataUrl: `data:${mimeType};base64,${bytes.toString('base64')}` }
}

const PDF = Buffer.from('%PDF-1.7\n...')
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])
const HTML = Buffer.from('<html><script>alert(1)</script></html>')

describe('sniffDocumentType', () => {
  it('recognises the two formats §9.0 accepts by their content', () => {
    expect(sniffDocumentType(PDF)).toBe('application/pdf')
    expect(sniffDocumentType(JPEG)).toBe('image/jpeg')
  })

  it('recognises nothing else', () => {
    expect(sniffDocumentType(HTML)).toBeNull()
    expect(sniffDocumentType(PNG)).toBeNull()
    expect(sniffDocumentType(Buffer.alloc(0))).toBeNull()
  })
})

describe('validateDocument', () => {
  it('accepts a PDF or a JPEG that is what it claims', () => {
    expect(validateDocument(dataUrl('application/pdf', PDF), 'rccm')?.mimeType).toBe('application/pdf')
    expect(validateDocument(dataUrl('image/jpeg', JPEG), 'niu')?.mimeType).toBe('image/jpeg')
  })

  // The stored document is later served with the type it was accepted as. Anything that only
  // *claims* to be a PDF would be served as one.
  it('refuses a file whose content contradicts its declared type', () => {
    expect(() => validateDocument(dataUrl('application/pdf', HTML), 'rccm')).toThrow()
    expect(() => validateDocument(dataUrl('image/jpeg', PDF), 'niu')).toThrow()
  })
})

describe('validateLogo', () => {
  it('accepts a PNG that is a PNG', () => {
    expect(validateLogo(dataUrl('image/png', PNG))?.mimeType).toBe('image/png')
  })

  it('refuses a logo whose content contradicts its declared type', () => {
    expect(() => validateLogo(dataUrl('image/png', HTML))).toThrow()
    expect(() => validateLogo(dataUrl('image/png', JPEG))).toThrow()
  })
})

describe('sniffDocumentType and the PDF header window', () => {
  // The format allows the header anywhere in the first 1024 bytes, and some scanners use that.
  it('accepts a PDF whose header follows a short preamble', () => {
    expect(sniffDocumentType(Buffer.concat([Buffer.from('\xEF\xBB\xBF\r\n'), PDF]))).toBe('application/pdf')
  })

  it('does not look for the header past the first 1024 bytes', () => {
    expect(sniffDocumentType(Buffer.concat([Buffer.alloc(1024, 0x20), PDF]))).toBeNull()
  })
})
