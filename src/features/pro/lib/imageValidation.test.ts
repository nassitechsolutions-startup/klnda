import { afterEach, describe, expect, it, vi } from 'vitest'
import { BANNER_RULES, LOGO_RULES, readImageDimensions, validateBanner, validateImageMeta, validateLogo, LOGO_CROP, BANNER_CROP, validateImageDimensions } from './imageValidation'

const PNG = { type: 'image/png', size: 100_000 }
const JPEG = { type: 'image/jpeg', size: 100_000 }

describe('validateLogo', () => {
  it('accepts a square PNG at the minimum side', () => {
    expect(validateLogo(PNG, { width: 500, height: 500 })).toBeNull()
  })

  it('accepts a JPEG too — both formats are offered to the user', () => {
    expect(validateLogo(JPEG, { width: 800, height: 800 })).toBeNull()
  })

  it.each(['image/webp', 'image/gif', 'application/pdf', ''])('rejects %s on type', (type) => {
    expect(validateLogo({ type, size: 1000 }, { width: 800, height: 800 })).toBe('type')
  })

  it('rejects a file over 2 MB', () => {
    expect(validateLogo({ ...PNG, size: LOGO_RULES.maxBytes + 1 }, { width: 800, height: 800 })).toBe('size')
  })

  // Order matters: a 6 MB file is refused on size without waiting to measure it, so the user
  // is not told about proportions when the real problem is the weight.
  it('reports size before dimensions when both are wrong', () => {
    expect(validateLogo({ ...PNG, size: LOGO_RULES.maxBytes + 1 }, { width: 10, height: 400 })).toBe('size')
  })

  it('rejects an image below 500 px on either side', () => {
    expect(validateLogo(PNG, { width: 499, height: 499 })).toBe('dimensions')
    expect(validateLogo(PNG, { width: 600, height: 499 })).toBe('dimensions')
  })

  it('rejects a non-square image that is otherwise big enough', () => {
    expect(validateLogo(PNG, { width: 1000, height: 600 })).toBe('ratio')
  })

  // A 500x502 export from a phone should not be refused over a two-pixel rounding artefact.
  it('tolerates a near-square image within the stated tolerance', () => {
    expect(validateLogo(PNG, { width: 500, height: 502 })).toBeNull()
  })

  it('reports an unreadable file when the browser could not decode it', () => {
    expect(validateLogo(PNG, null)).toBe('unreadable')
  })
})

describe('validateBanner', () => {
  it('accepts the recommended 1600 × 500', () => {
    expect(validateBanner(PNG, { width: 1600, height: 500 })).toBeNull()
  })

  it('accepts a larger image at the same 16:5 ratio', () => {
    expect(validateBanner(PNG, { width: 3200, height: 1000 })).toBeNull()
  })

  it('rejects a file over 4 MB', () => {
    expect(validateBanner({ ...PNG, size: BANNER_RULES.maxBytes + 1 }, { width: 1600, height: 500 })).toBe('size')
  })

  it('rejects an image narrower or shorter than the minimum', () => {
    expect(validateBanner(PNG, { width: 1599, height: 500 })).toBe('dimensions')
    expect(validateBanner(PNG, { width: 1600, height: 499 })).toBe('dimensions')
  })

  it('rejects a square image, which would crop badly as a banner', () => {
    expect(validateBanner(PNG, { width: 2000, height: 2000 })).toBe('ratio')
  })

  // The banner tolerance is wider than the logo's because an exact 16:5 crop is hard to produce
  // by hand, and the server crops to 1600 × 500 anyway.
  it('tolerates a close-enough landscape ratio', () => {
    expect(validateBanner(PNG, { width: 1600, height: 520 })).toBeNull()
  })

  it('rejects a zero-height image rather than dividing by zero', () => {
    expect(validateBanner(PNG, { width: 1600, height: 0 })).toBe('dimensions')
  })
})

describe('validateImageMeta', () => {
  // The split exists so format and weight are decided without a decode. That ordering is what
  // keeps a GIF from being reported as an unreadable file.
  it('decides format and weight without any dimensions', () => {
    expect(validateImageMeta(PNG, LOGO_RULES)).toBeNull()
    expect(validateImageMeta({ type: 'image/gif', size: 10 }, LOGO_RULES)).toBe('type')
    expect(validateImageMeta({ ...PNG, size: LOGO_RULES.maxBytes + 1 }, LOGO_RULES)).toBe('size')
  })
})

describe('readImageDimensions', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  // A corrupt file can leave both onload and onerror unfired. Without the timeout the picker
  // would sit on "Envoi…" forever with no way back, which is how this was found.
  it('gives up and reports unreadable when the decode never settles', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'Image',
      class {
        onload: (() => void) | null = null
        onerror: (() => void) | null = null
        naturalWidth = 0
        naturalHeight = 0
        set src(_value: string) {
          // Deliberately never fires either handler.
        }
      },
    )

    const pending = readImageDimensions(new Blob(['x'], { type: 'image/png' }), 3000)
    await vi.advanceTimersByTimeAsync(3000)

    await expect(pending).resolves.toBeNull()
  })

  it('resolves with the decoded size when the image loads', async () => {
    vi.stubGlobal(
      'Image',
      class {
        onload: (() => void) | null = null
        onerror: (() => void) | null = null
        naturalWidth = 1600
        naturalHeight = 500
        set src(_value: string) {
          queueMicrotask(() => this.onload?.())
        }
      },
    )

    await expect(readImageDimensions(new Blob(['x'], { type: 'image/png' }))).resolves.toEqual({ width: 1600, height: 500 })
  })
})

// A rule expressed twice drifts: the crop output (what is drawn) and the rules (what is accepted)
// live side by side. The client no longer re-measures a framed image, so this is what keeps them
// in step.
describe('the crop targets', () => {
  it.each([
    ['logo', LOGO_CROP, LOGO_RULES],
    ['banner', BANNER_CROP, BANNER_RULES],
  ] as const)('produce a %s the rules accept', (_name, crop, rules) => {
    expect(validateImageDimensions(crop.output, rules)).toBeNull()
    expect(crop.output.width / crop.output.height).toBeCloseTo(crop.aspect)
    expect(crop.maxBytes).toBeLessThanOrEqual(rules.maxBytes)
  })
})
