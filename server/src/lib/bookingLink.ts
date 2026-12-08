import QRCode from 'qrcode'

export type Locale = 'fr' | 'en'

/**
 * The public booking URL (spec §9.2).
 *
 * Built from APP_URL rather than from the incoming request's Host header. The header is
 * attacker-controlled, and this string is what a business copies onto a flyer: a poisoned Host
 * would mint a link pointing at someone else's domain, printed and handed to clients.
 */
export function bookingUrl(appUrl: string, slug: string): string {
  return `${appUrl.replace(/\/+$/, '')}/${slug}`
}

/**
 * The WhatsApp share message (§9.2).
 *
 * Composed server-side so the copy lives in one place, as §15 does for every other message. The
 * client only percent-encodes it into a wa.me URL.
 */
export function whatsappShareText(locale: Locale, businessName: string, url: string): string {
  return locale === 'en' ? `Book at ${businessName}: ${url}` : `Réservez chez ${businessName} : ${url}`
}

/**
 * Error correction level for the QR.
 *
 * Medium recovers about 15% of a damaged symbol, which is the level that matters for a code
 * printed on a flyer that will be folded, taped to a window and photographed in poor light. The
 * cost is a slightly denser symbol, which is free here because the payload is one short URL.
 */
const ERROR_CORRECTION_LEVEL = 'M' as const

/** Pixel size of the generated PNG. Large enough to print at a few centimetres without blur. */
const QR_WIDTH_PX = 512

/**
 * Renders the booking URL as a PNG data URL.
 *
 * A data URL rather than a stored file: a QR for a short slug is a couple of kilobytes, so
 * inlining it costs nothing and avoids an authenticated image request, which the frontend cannot
 * make with a cookie when the API sits on another origin. The same string then serves the preview
 * and the download.
 */
export async function bookingQrDataUrl(url: string): Promise<string> {
  return await QRCode.toDataURL(url, {
    errorCorrectionLevel: ERROR_CORRECTION_LEVEL,
    width: QR_WIDTH_PX,
    margin: 2,
    // Explicit black on white: a themed QR is a QR that sometimes fails to scan.
    color: { dark: '#000000ff', light: '#ffffffff' },
  })
}

/**
 * The booking URL as a QR grid, for the branded card the espace pro draws (a logo in the middle,
 * the business name, the brand colours).
 *
 * Encoded here, like the plain PNG above (§9.2: a real QR generated server-side); only the drawing
 * is the browser's, so it can use the site's own fonts. Level H recovers about 30% of the symbol:
 * the logo laid over the centre hides well under that, and a folded flyer still scans.
 *
 * One string per row, '1' for a dark module, without the quiet zone (the card draws its own).
 */
export function bookingQrModules(url: string): string[] {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'H' })
  const rows: string[] = []
  for (let row = 0; row < modules.size; row++) {
    let line = ''
    for (let col = 0; col < modules.size; col++) line += modules.get(row, col) ? '1' : '0'
    rows.push(line)
  }
  return rows
}
