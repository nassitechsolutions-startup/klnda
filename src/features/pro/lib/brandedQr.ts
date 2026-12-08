// The branded booking QR card (spec §9.2): the business's name, the klnda colours and logo, the QR
// and the address under it, drawn on a canvas so it can be shown, downloaded as a PNG and printed.
//
// The QR itself is encoded by the server at level H (server/src/lib/bookingLink.ts); only the
// drawing happens here, with the site's own fonts. Scanning comes first, before looks:
// - the modules are the darkest brand rose on white (contrast well above what readers need), and
//   the corner "eyes" a deep rose: a light pink QR is one that phones in a dim salon fail to read;
// - a white quiet zone of four modules surrounds the symbol, as the standard requires;
// - the logo in the middle covers far less than the ~30% level H can lose.

export interface QrCardInput {
  /** One string per row, '1' for a dark module (GET /api/pro/booking-link `qrModules`). */
  modules: string[]
  businessName: string
  /** The booking address, printed under the code for whoever cannot scan. */
  url: string
  /** "Scannez pour réserver", in the owner's language. */
  scanLabel: string
  /** Small line at the foot of the card. */
  footerLabel: string
}

/** Card size in pixels: 4:5, sharp when printed at A6 and the shape WhatsApp and Instagram show whole. */
export const CARD = { width: 1080, height: 1350 } as const

export const COLORS = {
  band: ['#FF3D77', '#C41149'] as const,
  module: '#5C0823',
  eyeOuter: '#C41149',
  eyeInner: '#5C0823',
  name: '#17171B',
  scan: '#C41149',
  url: '#3E3E46',
  footer: '#8A8A94',
  ringMuted: '#74747F',
  ringBrand: '#FF3D77',
}

const QUIET_ZONE_MODULES = 4
/** Share of the QR's width covered by the logo badge: about 5% of the area, far under level H's 30%. */
export const LOGO_SHARE = 0.22

/** The largest font size, from `max` down to `min`, at which `text` fits in `maxWidth`. */
export function fitFontSize(text: string, maxWidth: number, max: number, min: number, measure: (text: string, size: number) => number): number {
  for (let size = max; size > min; size -= 2) if (measure(text, size) <= maxWidth) return size
  return min
}

/**
 * Splits a long business name over two lines at the space closest to the middle, so the card can
 * keep it large; a short name, or one without spaces, stays on one line.
 */
export function splitName(name: string): [string] | [string, string] {
  const trimmed = name.trim().replace(/\s+/g, ' ')
  if (trimmed.length <= 22 || !trimmed.includes(' ')) return [trimmed]
  const middle = trimmed.length / 2
  let best = -1
  for (let i = 0; i < trimmed.length; i++) if (trimmed[i] === ' ' && (best === -1 || Math.abs(i - middle) < Math.abs(best - middle))) best = i
  return [trimmed.slice(0, best), trimmed.slice(best + 1)]
}

/** Whether a module sits in one of the three finder patterns (drawn separately as rounded eyes). */
export function inFinder(row: number, col: number, size: number): boolean {
  const corner = (r: number, c: number) => row >= r && row < r + 7 && col >= c && col < c + 7
  return corner(0, 0) || corner(0, size - 7) || corner(size - 7, 0)
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** The klnda mark: two overlapping rings, grey then rose (components/Logo.tsx). */
function drawRings(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, colors = { muted: COLORS.ringMuted, brand: COLORS.ringBrand }) {
  const radius = size * 0.355
  const offset = size * 0.14
  ctx.lineWidth = size * 0.075
  ctx.strokeStyle = colors.muted
  ctx.beginPath()
  ctx.arc(cx - offset, cy, radius, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = colors.brand
  ctx.beginPath()
  ctx.arc(cx + offset, cy, radius, 0, Math.PI * 2)
  ctx.stroke()
}

/** Draws the whole card at CARD size on `ctx`. */
export function drawQrCard(ctx: CanvasRenderingContext2D, input: QrCardInput): void {
  const { width, height } = CARD
  const measure = (text: string, size: number, weight = 600, family = 'Outfit') => {
    ctx.font = `${weight} ${size}px ${family}, Arial, sans-serif`
    return ctx.measureText(text).width
  }

  // Card and brand band.
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, width, height)
  const bandHeight = 190
  const gradient = ctx.createLinearGradient(0, 0, width, bandHeight)
  gradient.addColorStop(0, COLORS.band[0])
  gradient.addColorStop(1, COLORS.band[1])
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, bandHeight)
  drawRings(ctx, width / 2 - 92, bandHeight / 2, 74, { muted: '#FFFFFF', brand: '#FFD3E0' })
  ctx.fillStyle = '#FFFFFF'
  ctx.font = '600 64px Outfit, Arial, sans-serif'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText('klnda', width / 2 - 34, bandHeight / 2 + 2)

  // Business name, as large as it fits, on one or two lines.
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = COLORS.name
  const lines = splitName(input.businessName)
  const maxName = lines.length === 1 ? 76 : 62
  const nameSize = Math.min(...lines.map((line) => fitFontSize(line, width - 140, maxName, 34, (t, s) => measure(t, s))))
  ctx.font = `600 ${nameSize}px Outfit, Arial, sans-serif`
  let y = bandHeight + 40 + nameSize
  for (const line of lines) {
    ctx.fillText(line, width / 2, y)
    y += nameSize * 1.12
  }

  // "Scannez pour réserver".
  ctx.fillStyle = COLORS.scan
  ctx.font = '700 34px Manrope, Arial, sans-serif'
  y += 18
  ctx.fillText(input.scanLabel, width / 2, y)

  // The QR, centred in the room left between the label and the footer.
  const size = input.modules.length
  const footerTop = height - 170
  const qrTop = y + 40
  const room = Math.min(700, footerTop - qrTop - 20)
  const moduleSize = Math.floor(room / (size + QUIET_ZONE_MODULES * 2))
  const symbol = moduleSize * size
  const quiet = moduleSize * QUIET_ZONE_MODULES
  const boxSize = symbol + quiet * 2
  const boxX = Math.round((width - boxSize) / 2)
  const boxY = Math.round(qrTop)
  ctx.fillStyle = '#FFFFFF'
  roundedRect(ctx, boxX, boxY, boxSize, boxSize, 36)
  ctx.fill()
  ctx.strokeStyle = '#F1E4E9'
  ctx.lineWidth = 4
  ctx.stroke()

  const originX = boxX + quiet
  const originY = boxY + quiet
  const logoBox = Math.round(symbol * LOGO_SHARE)
  const logoX = originX + (symbol - logoBox) / 2
  const logoY = originY + (symbol - logoBox) / 2
  const underLogo = (x: number, y: number) => x + moduleSize > logoX - moduleSize * 0.5 && x < logoX + logoBox + moduleSize * 0.5 && y + moduleSize > logoY - moduleSize * 0.5 && y < logoY + logoBox + moduleSize * 0.5

  ctx.fillStyle = COLORS.module
  const radius = moduleSize * 0.32
  for (let row = 0; row < size; row++) {
    const line = input.modules[row] ?? ''
    for (let col = 0; col < size; col++) {
      if (line[col] !== '1' || inFinder(row, col, size)) continue
      const x = originX + col * moduleSize
      const yy = originY + row * moduleSize
      if (underLogo(x, yy)) continue
      roundedRect(ctx, x + 0.5, yy + 0.5, moduleSize - 1, moduleSize - 1, radius)
      ctx.fill()
    }
  }

  // The three eyes: a rounded ring and a rounded centre, as solid as the standard pattern.
  for (const [row, col] of [[0, 0], [0, size - 7], [size - 7, 0]] as const) {
    const x = originX + col * moduleSize
    const yy = originY + row * moduleSize
    ctx.fillStyle = COLORS.eyeOuter
    roundedRect(ctx, x, yy, moduleSize * 7, moduleSize * 7, moduleSize * 2)
    ctx.fill()
    ctx.fillStyle = '#FFFFFF'
    roundedRect(ctx, x + moduleSize, yy + moduleSize, moduleSize * 5, moduleSize * 5, moduleSize * 1.4)
    ctx.fill()
    ctx.fillStyle = COLORS.eyeInner
    roundedRect(ctx, x + moduleSize * 2, yy + moduleSize * 2, moduleSize * 3, moduleSize * 3, moduleSize)
    ctx.fill()
  }

  // The logo badge in the middle.
  ctx.fillStyle = '#FFFFFF'
  roundedRect(ctx, logoX, logoY, logoBox, logoBox, logoBox * 0.24)
  ctx.fill()
  drawRings(ctx, logoX + logoBox / 2, logoY + logoBox / 2, logoBox * 0.78)

  // Address and foot line.
  ctx.fillStyle = COLORS.url
  const address = input.url.replace(/^https?:\/\//, '')
  const urlSize = fitFontSize(address, width - 140, 40, 22, (t, s) => measure(t, s, 700, 'Manrope'))
  ctx.font = `700 ${urlSize}px Manrope, Arial, sans-serif`
  ctx.fillText(address, width / 2, footerTop + 70)
  ctx.fillStyle = COLORS.footer
  ctx.font = '500 26px Manrope, Arial, sans-serif'
  ctx.fillText(input.footerLabel, width / 2, footerTop + 118)
}

/** Waits for the fonts the card uses, so the first drawing is not in a fallback face. */
export async function loadCardFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts?.load) return
  await Promise.allSettled([document.fonts.load('600 64px Outfit'), document.fonts.load('700 34px Manrope'), document.fonts.load('500 26px Manrope')])
}
