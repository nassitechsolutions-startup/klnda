/**
 * A one-page PDF receipt (klnda-spec.md §10.5: "Reçu PDF téléchargeable pour chaque paiement
 * réussi").
 *
 * Written by hand rather than with a PDF library, deliberately. A receipt is a dozen lines of text
 * on one page in a standard font — the whole of what a library would do here is what this file
 * does, and the alternative was a new dependency in a workspace where adding one has already
 * broken the test runner once. If receipts ever need tables, logos or several pages, that is the
 * moment to take the dependency instead of growing this.
 *
 * The output targets PDF 1.4 with Helvetica, one of the fourteen fonts every reader is required to
 * provide, so nothing is embedded and the file stays a few kilobytes.
 */

export interface ReceiptData {
  businessName: string
  periodLabel: string
  amountXaf: number
  paidAt: Date | null
  providerRef: string | null
  publicRef: string | null
  msisdn: string | null
  /** A SasPay sandbox payment (PAYMENTS_MODE=test): the receipt must not read as proof of payment. */
  isTest?: boolean
}

/**
 * Escapes a string for a PDF literal.
 *
 * Backslashes and both parentheses are the delimiters of a PDF string, so an unescaped one in a
 * business name — "Chez (Marlyse)" is a perfectly ordinary name — truncates the object and
 * produces a file no reader will open.
 */
function escapePdfText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

/**
 * Transliterates to the Latin-1 range Helvetica's standard encoding covers.
 *
 * A business name is as likely to contain "é" as not, and WinAnsiEncoding does cover it — but not
 * everything a name can hold. Characters outside the range are dropped rather than emitted raw,
 * which would otherwise produce mojibake in the reader.
 */
function toLatin1(value: string): string {
  return value
    .normalize('NFC')
    .split('')
    .filter((char) => char.charCodeAt(0) <= 0xff)
    .join('')
}

function line(value: string): string {
  return escapePdfText(toLatin1(value))
}

/** Amounts are whole XAF: the currency has no subunit, so there is nothing to round. */
function formatXaf(amount: number): string {
  return `${amount.toLocaleString('fr-FR').replace(/ | /g, ' ')} FCFA`
}

function formatDate(date: Date | null): string {
  if (!date) return '-'
  return date.toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Africa/Douala' })
}

export function buildReceiptPdf(data: ReceiptData): Buffer {
  const rows: [string, string][] = [
    ...(data.isTest ? ([['ATTENTION', 'PAIEMENT DE TEST - AUCUN MONTANT ENCAISSE']] as [string, string][]) : []),
    ['Entreprise', data.businessName],
    ...(data.publicRef ? ([['Reference klnda', data.publicRef]] as [string, string][]) : []),
    ['Periode', data.periodLabel],
    ['Montant', formatXaf(data.amountXaf)],
    ['Paye le', formatDate(data.paidAt)],
    ['Moyen de paiement', 'Mobile Money'],
    ...(data.msisdn ? ([['Numero debite', data.msisdn]] as [string, string][]) : []),
    ...(data.providerRef ? ([['Reference operateur', data.providerRef]] as [string, string][]) : []),
  ]

  // A4 at 72 dpi. The text block starts below the title and steps down a fixed leading, which is
  // enough for a receipt whose row count is known and small.
  const content: string[] = [
    'BT',
    '/F2 20 Tf',
    '1 0 0 1 56 760 Tm',
    `(${line('klnda')}) Tj`,
    'ET',
    'BT',
    '/F1 11 Tf',
    '1 0 0 1 56 738 Tm',
    `(${line('Recu de paiement')}) Tj`,
    'ET',
    // A rule under the header.
    '0.8 w',
    '56 726 m 539 726 l S',
  ]

  let y = 696
  for (const [label, value] of rows) {
    content.push('BT', '/F1 10 Tf', `1 0 0 1 56 ${y} Tm`, `(${line(label)}) Tj`, 'ET')
    content.push('BT', '/F2 11 Tf', `1 0 0 1 220 ${y} Tm`, `(${line(value)}) Tj`, 'ET')
    y -= 26
  }

  content.push(
    'BT',
    '/F1 9 Tf',
    `1 0 0 1 56 ${Math.max(y - 20, 80)} Tm`,
    `(${line('Document genere automatiquement par klnda. Conservez-le pour votre comptabilite.')}) Tj`,
    'ET',
  )

  const stream = content.join('\n')

  // Objects are assembled in order and their byte offsets recorded as they go, because the xref
  // table has to state each one exactly. Computing those offsets after the fact is what makes
  // hand-written PDFs go wrong.
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ]

  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'))
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`
  })

  const xrefOffset = Buffer.byteLength(pdf, 'latin1')
  pdf += `xref\n0 ${objects.length + 1}\n`
  // The free-list head, which every xref table must start with.
  pdf += '0000000000 65535 f \n'
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`

  // latin1, matching WinAnsiEncoding: writing this as utf8 would make every accented character
  // two bytes and shift every offset the xref table just recorded.
  return Buffer.from(pdf, 'latin1')
}

/** A filename a reader will accept, derived from the period label. */
export function receiptFilename(periodLabel: string): string {
  const slug = toLatin1(periodLabel)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `recu-klnda-${slug || 'paiement'}.pdf`
}
