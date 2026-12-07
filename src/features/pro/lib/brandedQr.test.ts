import { describe, expect, it, vi } from 'vitest'
import { COLORS, drawQrCard, fitFontSize, inFinder, LOGO_SHARE, splitName } from './brandedQr'

describe('fitFontSize', () => {
  const measure = (text: string, size: number) => text.length * size * 0.5

  it('keeps the largest size that fits', () => {
    expect(fitFontSize('Salon Éclat', 1000, 76, 34, measure)).toBe(76)
    expect(fitFontSize('Institut de beauté Grâce et Lumière', 800, 76, 34, measure)).toBeLessThan(76)
  })

  it('never goes under the minimum, even for a name that cannot fit', () => {
    expect(fitFontSize('x'.repeat(500), 800, 76, 34, measure)).toBe(34)
  })
})

describe('splitName', () => {
  it('keeps a short name on one line', () => {
    expect(splitName('Salon Éclat')).toEqual(['Salon Éclat'])
  })

  it('breaks a long name at the space nearest its middle', () => {
    expect(splitName('Institut de beauté Grâce et Lumière')).toEqual(['Institut de beauté', 'Grâce et Lumière'])
  })

  it('does not break a long name without spaces', () => {
    expect(splitName('Supercalifragilisticexpialidocious')).toEqual(['Supercalifragilisticexpialidocious'])
  })
})

describe('inFinder', () => {
  it('recognises the three corner patterns and nothing else', () => {
    expect(inFinder(0, 0, 33)).toBe(true)
    expect(inFinder(6, 32, 33)).toBe(true)
    expect(inFinder(32, 6, 33)).toBe(true)
    expect(inFinder(32, 32, 33)).toBe(false)
    expect(inFinder(16, 16, 33)).toBe(false)
  })
})

describe('the logo badge', () => {
  // Level H loses up to about 30% of the symbol; the badge must stay far below that.
  it('covers far less of the code than level H can recover', () => {
    expect(LOGO_SHARE * LOGO_SHARE).toBeLessThan(0.08)
  })
})

describe('drawQrCard', () => {
  function recordingContext() {
    const texts: string[] = []
    const fills: string[] = []
    const ctx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 0,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      fillRect: vi.fn(),
      fillText: vi.fn((text: string) => texts.push(text)),
      measureText: vi.fn((text: string) => ({ width: text.length * 20 })),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      arcTo: vi.fn(),
      arc: vi.fn(),
      closePath: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(function (this: { fillStyle: string }) {
        fills.push(this.fillStyle)
      }),
    }
    return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, fills }
  }

  const modules = Array.from({ length: 29 }, (_, row) => Array.from({ length: 29 }, (_, col) => ((row * 7 + col * 3) % 2 === 0 ? '1' : '0')).join(''))

  it('prints the business name, the call to scan, the address and the foot line', () => {
    const { ctx, texts } = recordingContext()
    drawQrCard(ctx, { modules, businessName: 'Salon Éclat', url: 'https://klnda.cm/salon-eclat', scanLabel: 'Scannez pour réserver', footerLabel: 'klnda' })

    expect(texts).toContain('Salon Éclat')
    expect(texts).toContain('Scannez pour réserver')
    expect(texts).toContain('klnda.cm/salon-eclat')
    expect(texts).toContain('klnda')
  })

  it('draws the modules in the dark brand rose, the readable colour', () => {
    const { ctx, fills } = recordingContext()
    drawQrCard(ctx, { modules, businessName: 'Salon Éclat', url: 'https://klnda.cm/salon-eclat', scanLabel: 'Scan', footerLabel: 'klnda' })

    expect(fills.filter((color) => color === COLORS.module).length).toBeGreaterThan(100)
  })
})
