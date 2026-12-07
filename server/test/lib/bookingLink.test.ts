import { describe, expect, it } from 'vitest'
import { bookingQrDataUrl, bookingQrModules, bookingUrl, whatsappShareText } from '../../src/lib/bookingLink.js'
import { canResubmit, isBusinessFacingStatus, showsReason, statusDateFor, type VerificationStatus } from '../../src/lib/verification.js'

describe('bookingUrl', () => {
  it('joins the app URL and the slug', () => {
    expect(bookingUrl('https://klnda.cm', 'salon-eclat')).toBe('https://klnda.cm/salon-eclat')
  })

  it('tolerates a trailing slash on the configured URL', () => {
    expect(bookingUrl('https://klnda.cm/', 'salon-eclat')).toBe('https://klnda.cm/salon-eclat')
    expect(bookingUrl('https://klnda.cm///', 'salon-eclat')).toBe('https://klnda.cm/salon-eclat')
  })

  it('works against a local development origin', () => {
    expect(bookingUrl('http://localhost:5173', 'salon-eclat')).toBe('http://localhost:5173/salon-eclat')
  })
})

describe('whatsappShareText', () => {
  it('writes the message in the business owner locale', () => {
    const url = 'https://klnda.cm/salon-eclat'

    expect(whatsappShareText('fr', 'Salon Éclat', url)).toBe('Réservez chez Salon Éclat : https://klnda.cm/salon-eclat')
    expect(whatsappShareText('en', 'Salon Éclat', url)).toBe('Book at Salon Éclat: https://klnda.cm/salon-eclat')
  })

  // The client percent-encodes this into a wa.me URL, so the raw text must stay unencoded here or
  // it would be double-encoded and arrive mangled.
  it('leaves the text unencoded', () => {
    expect(whatsappShareText('fr', 'Salon Éclat', 'https://klnda.cm/x')).toContain('://')
    expect(whatsappShareText('fr', 'Salon Éclat', 'https://klnda.cm/x')).not.toContain('%3A')
  })
})

describe('bookingQrDataUrl', () => {
  it('renders a PNG data URL', async () => {
    const dataUrl = await bookingQrDataUrl('https://klnda.cm/salon-eclat')

    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true)
  })

  // Small enough that inlining it costs nothing, which is the whole reason it is a data URL
  // rather than a stored file behind an authenticated request.
  it('stays small enough to inline', async () => {
    const dataUrl = await bookingQrDataUrl('https://klnda.cm/salon-eclat')

    expect(dataUrl.length).toBeLessThan(20_000)
  })

  it('encodes the url it was given, so two slugs differ', async () => {
    const [first, second] = await Promise.all([
      bookingQrDataUrl('https://klnda.cm/salon-eclat'),
      bookingQrDataUrl('https://klnda.cm/barber-house'),
    ])

    expect(first).not.toBe(second)
  })
})

describe('isBusinessFacingStatus', () => {
  it.each(['ATTENTE', 'VALIDE', 'REJETE', 'SUSPENDU'])('accepts %s', (status) => {
    expect(isBusinessFacingStatus(status)).toBe(true)
  })

  // §9.7: a banned business has no espace pro at all, so BANNI must never reach a rendered state.
  it('rejects BANNI and anything unknown', () => {
    expect(isBusinessFacingStatus('BANNI')).toBe(false)
    expect(isBusinessFacingStatus('')).toBe(false)
    expect(isBusinessFacingStatus('valide')).toBe(false)
  })
})

describe('canResubmit', () => {
  // §9.3: resubmission is the documented way out of a rejection and of nothing else. A suspension
  // is lifted by an admin (§9.4), so offering it there promises a route that does not exist.
  it('allows a rejection only', () => {
    const statuses: VerificationStatus[] = ['ATTENTE', 'VALIDE', 'REJETE', 'SUSPENDU']

    expect(statuses.filter(canResubmit)).toEqual(['REJETE'])
  })
})

describe('showsReason', () => {
  // On an approved file the column may still hold an earlier rejection's motive, and showing that
  // next to "Validé" would be baffling.
  it('shows the motive only where an admin had to supply one', () => {
    const statuses: VerificationStatus[] = ['ATTENTE', 'VALIDE', 'REJETE', 'SUSPENDU']

    expect(statuses.filter(showsReason)).toEqual(['REJETE', 'SUSPENDU'])
  })
})

describe('statusDateFor', () => {
  const submitted = new Date('2026-07-14T09:00:00.000Z')
  const reviewed = new Date('2026-07-15T11:00:00.000Z')

  // The 48-working-hour promise of §9.3 is counted from the submission, so a pending file shows
  // when it was sent rather than nothing at all.
  it('shows the submission date while pending', () => {
    expect(statusDateFor('ATTENTE', submitted, reviewed)).toBe(submitted)
  })

  it.each(['VALIDE', 'REJETE', 'SUSPENDU'] as VerificationStatus[])('shows the review date on %s', (status) => {
    expect(statusDateFor(status, submitted, reviewed)).toBe(reviewed)
  })

  it('falls back to the submission date when no review is recorded', () => {
    expect(statusDateFor('VALIDE', submitted, null)).toBe(submitted)
  })

  it('returns null when neither date exists', () => {
    expect(statusDateFor('ATTENTE', null, null)).toBeNull()
  })
})

describe('bookingQrModules', () => {
  const grid = bookingQrModules('https://klnda.cm/salon-eclat')

  it('is a square grid of dark and light modules', () => {
    expect(grid.length).toBeGreaterThanOrEqual(21)
    for (const row of grid) {
      expect(row).toHaveLength(grid.length)
      expect(row).toMatch(/^[01]+$/)
    }
  })

  it('carries the three finder patterns in the corners, which every reader looks for', () => {
    const last = grid.length - 1
    expect(grid[0]?.slice(0, 7)).toBe('1111111')
    expect(grid[0]?.slice(last - 6)).toBe('1111111')
    expect(grid[last]?.slice(0, 7)).toBe('1111111')
    expect(grid[3]?.slice(0, 7)).toBe('1011101')
  })

  // Level H (about 30% recoverable) is what lets the card cover the centre with the logo.
  it('uses the highest error correction, so a larger symbol than level M for the same URL', async () => {
    const { default: QRCode } = await import('qrcode')
    const levelM = QRCode.create('https://klnda.cm/salon-eclat', { errorCorrectionLevel: 'M' }).modules.size
    expect(grid.length).toBeGreaterThan(levelM)
  })
})
