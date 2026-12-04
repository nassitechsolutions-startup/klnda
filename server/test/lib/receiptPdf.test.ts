import { describe, expect, it } from 'vitest'
import { buildReceiptPdf, receiptFilename, type ReceiptData } from '../../src/lib/receiptPdf.js'

function aReceipt(overrides: Partial<ReceiptData> = {}): ReceiptData {
  return {
    businessName: 'Salon Éclat',
    periodLabel: 'juil. 2026',
    amountXaf: 12000,
    paidAt: new Date('2026-07-15T09:30:00Z'),
    providerRef: 'KPAY-20260715-ABC123',
    publicRef: 'KL-1042',
    msisdn: '+237655001122',
    ...overrides,
  }
}

/** The xref table is the fragile part of a hand-written PDF: every offset must be exact. */
function parseXref(pdf: string): { offsets: number[]; startxref: number } {
  const startxrefMatch = /startxref\n(\d+)\n%%EOF/.exec(pdf)
  if (!startxrefMatch) throw new Error('no startxref')
  const xrefIndex = pdf.indexOf('xref\n0 ')
  const entries = [...pdf.slice(xrefIndex).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]))
  return { offsets: entries, startxref: Number(startxrefMatch[1]) }
}

describe('buildReceiptPdf', () => {
  // A sandbox payment's receipt must not read as proof of payment.
  it('says so on the receipt of a test payment, and only there', () => {
    expect(buildReceiptPdf({ ...aReceipt(), isTest: true }).toString('latin1')).toContain('PAIEMENT DE TEST - AUCUN MONTANT ENCAISSE')
    expect(buildReceiptPdf(aReceipt()).toString('latin1')).not.toContain('PAIEMENT DE TEST')
  })

  it('produces a file a reader will recognise', () => {
    const pdf = buildReceiptPdf(aReceipt()).toString('latin1')

    expect(pdf.startsWith('%PDF-1.4')).toBe(true)
    expect(pdf.endsWith('%%EOF\n')).toBe(true)
    expect(pdf).toContain('trailer')
    expect(pdf).toContain('/Root 1 0 R')
  })

  // The whole structure hangs off this: a startxref pointing anywhere else makes the file
  // unopenable, and it is computed from byte offsets that are easy to get wrong.
  it('points startxref at the real xref table', () => {
    const pdf = buildReceiptPdf(aReceipt()).toString('latin1')
    const { startxref } = parseXref(pdf)

    expect(pdf.slice(startxref, startxref + 4)).toBe('xref')
  })

  it('records a correct byte offset for every object', () => {
    const pdf = buildReceiptPdf(aReceipt()).toString('latin1')
    const { offsets } = parseXref(pdf)

    expect(offsets).toHaveLength(6)
    offsets.forEach((offset, index) => {
      expect(pdf.slice(offset, offset + 8)).toContain(`${index + 1} 0 obj`)
    })
  })

  // Declared in the stream dictionary and checked by readers.
  it('declares the content stream length it actually wrote', () => {
    const pdf = buildReceiptPdf(aReceipt()).toString('latin1')
    const declared = Number(/<< \/Length (\d+) >>/.exec(pdf)?.[1])
    const stream = /stream\n([\s\S]*?)\nendstream/.exec(pdf)?.[1] ?? ''

    expect(Buffer.byteLength(stream, 'latin1')).toBe(declared)
  })

  it('carries the receipt values', () => {
    const pdf = buildReceiptPdf(aReceipt()).toString('latin1')

    expect(pdf).toContain('KL-1042')
    expect(pdf).toContain('juil. 2026')
    expect(pdf).toContain('12 000 FCFA')
    expect(pdf).toContain('KPAY-20260715-ABC123')
    expect(pdf).toContain('+237655001122')
  })

  // Parentheses delimit a PDF string. "Chez (Marlyse)" is an ordinary business name, and an
  // unescaped one truncates the object and produces a file nothing will open.
  it('escapes parentheses and backslashes in a business name', () => {
    const pdf = buildReceiptPdf(aReceipt({ businessName: 'Chez (Marlyse) \\ Co' })).toString('latin1')

    expect(pdf).toContain('Chez \\(Marlyse\\) \\\\ Co')
    // Still structurally valid afterwards, which is the point of escaping it.
    const { startxref } = parseXref(pdf)
    expect(pdf.slice(startxref, startxref + 4)).toBe('xref')
  })

  // WinAnsiEncoding covers "é", and the file is written as latin1 so one character is one byte —
  // otherwise every offset the xref recorded would be wrong.
  it('keeps accented characters without breaking the offsets', () => {
    const buffer = buildReceiptPdf(aReceipt({ businessName: 'Salon Éclat & Beauté' }))
    const pdf = buffer.toString('latin1')

    expect(pdf).toContain('Salon Éclat & Beauté')
    const { offsets } = parseXref(pdf)
    offsets.forEach((offset, index) => {
      expect(pdf.slice(offset, offset + 8)).toContain(`${index + 1} 0 obj`)
    })
  })

  // A name can hold characters Helvetica's standard encoding has no glyph for. Dropping them is
  // ugly; emitting them raw produces mojibake and shifts every byte offset.
  it('drops characters outside the font encoding rather than corrupting the file', () => {
    const pdf = buildReceiptPdf(aReceipt({ businessName: 'Salon 日本 Éclat' })).toString('latin1')

    expect(pdf).not.toContain('日本')
    expect(pdf).toContain('Salon')
    const { startxref } = parseXref(pdf)
    expect(pdf.slice(startxref, startxref + 4)).toBe('xref')
  })

  // Optional fields: a payment can legitimately have no provider reference yet, and a business no
  // public ref. Their rows are omitted rather than printed empty.
  it('omits the rows it has no value for', () => {
    const pdf = buildReceiptPdf(aReceipt({ providerRef: null, publicRef: null, msisdn: null })).toString('latin1')

    expect(pdf).not.toContain('Reference operateur')
    expect(pdf).not.toContain('Reference klnda')
    expect(pdf).not.toContain('Numero debite')
    const { offsets } = parseXref(pdf)
    expect(offsets).toHaveLength(6)
  })

  it('does not fall over without a payment date', () => {
    const pdf = buildReceiptPdf(aReceipt({ paidAt: null })).toString('latin1')

    expect(pdf).toContain('Paye le')
    expect(pdf.endsWith('%%EOF\n')).toBe(true)
  })

  // XAF has no subunit, so there is never a decimal part to render.
  it('formats the amount as whole XAF', () => {
    expect(buildReceiptPdf(aReceipt({ amountXaf: 120000 })).toString('latin1')).toContain('120 000 FCFA')
  })
})

describe('receiptFilename', () => {
  it('derives a safe filename from the period label', () => {
    expect(receiptFilename('juil. 2026')).toBe('recu-klnda-juil-2026.pdf')
    expect(receiptFilename('2026')).toBe('recu-klnda-2026.pdf')
  })

  // A label made entirely of characters that get stripped must still produce a usable name.
  it('falls back when the label leaves nothing behind', () => {
    expect(receiptFilename('///')).toBe('recu-klnda-paiement.pdf')
  })
})
