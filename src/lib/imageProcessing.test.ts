import { afterEach, describe, expect, it, vi } from 'vitest'
import { clampOffset, coverScale, cropSourceRect, fitWithin, renameAsJpeg, renderImage, shrinkPhoto } from './imageProcessing'

const PHOTO = { width: 4000, height: 3000 } // a 4:3 phone photo
const SQUARE = { width: 300, height: 300 }
const BANNER = { width: 320, height: 100 } // 16:5

describe('coverScale', () => {
  it('fills the frame on the tighter axis', () => {
    expect(coverScale(PHOTO, SQUARE)).toBeCloseTo(300 / 3000)
    expect(coverScale(PHOTO, BANNER)).toBeCloseTo(320 / 4000)
  })
})

describe('cropSourceRect', () => {
  it('at zoom 1 and no offset, takes the centred square of a landscape photo', () => {
    expect(cropSourceRect(PHOTO, SQUARE, 1, { x: 0, y: 0 })).toEqual({ x: 500, y: 0, width: 3000, height: 3000 })
  })

  it('keeps the frame proportions: a 4:3 photo cropped for a 16:5 banner', () => {
    const rect = cropSourceRect(PHOTO, BANNER, 1, { x: 0, y: 0 })
    expect(rect.width / rect.height).toBeCloseTo(16 / 5)
    expect(rect.width).toBeCloseTo(4000)
    expect(rect.y).toBeCloseTo((3000 - 1250) / 2)
  })

  it('zooming in takes a smaller part of the image', () => {
    const rect = cropSourceRect(PHOTO, SQUARE, 2, { x: 0, y: 0 })
    expect(rect.width).toBeCloseTo(1500)
    expect(rect.x).toBeCloseTo(1250)
    expect(rect.y).toBeCloseTo(750)
  })

  it('moving the image right shows more of its left side', () => {
    const rect = cropSourceRect(PHOTO, SQUARE, 1, { x: 30, y: 0 })
    expect(rect.x).toBeCloseTo(500 - 300)
  })

  it('never reaches outside the image, however far it is dragged', () => {
    const rect = cropSourceRect(PHOTO, SQUARE, 1, { x: 10_000, y: -10_000 })
    expect(rect.x).toBe(0)
    expect(rect.y).toBe(0)
    expect(rect.x + rect.width).toBeLessThanOrEqual(PHOTO.width)
    expect(rect.y + rect.height).toBeLessThanOrEqual(PHOTO.height)
  })
})

describe('clampOffset', () => {
  it('lets the image move only as far as it still covers the frame', () => {
    // At zoom 1 the photo is 400 × 300 in a 300 × 300 frame: 50 px of play each side horizontally, none vertically.
    expect(clampOffset({ x: 999, y: 999 }, PHOTO, SQUARE, 1)).toEqual({ x: 50, y: 0 })
    expect(clampOffset({ x: -999, y: 0 }, PHOTO, SQUARE, 1)).toEqual({ x: -50, y: 0 })
  })
})

describe('fitWithin', () => {
  it('shrinks the longest side to the limit, keeping proportions', () => {
    expect(fitWithin(PHOTO, 2200)).toEqual({ width: 2200, height: 1650 })
    expect(fitWithin({ width: 3000, height: 4000 }, 2200)).toEqual({ width: 1650, height: 2200 })
  })

  it('never enlarges a small image', () => {
    expect(fitWithin({ width: 800, height: 600 }, 2200)).toEqual({ width: 800, height: 600 })
  })
})

describe('renameAsJpeg', () => {
  it('gives the shrunk photo a .jpg name', () => {
    expect(renameAsJpeg('IMG_2041.HEIC')).toBe('IMG_2041.jpg')
    expect(renameAsJpeg('rccm scan.png')).toBe('rccm scan.jpg')
    expect(renameAsJpeg('noextension')).toBe('noextension.jpg')
    expect(renameAsJpeg('.png')).toBe('photo.jpg')
  })
})

// --- The browser glue, with a stand-in canvas (jsdom has none) -----------------------------------

/** A canvas whose encoded size depends on the format and quality, like a real one. */
function fakeCanvas(sizes: { png: number; jpeg: (quality: number) => number }) {
  const context = { imageSmoothingQuality: 'low', fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() }
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => context,
    toBlob: (done: (blob: Blob) => void, type: string, quality = 0.92) =>
      done(new Blob([new Uint8Array(type === 'image/png' ? sizes.png : sizes.jpeg(quality))], { type })),
  }
  const create = document.createElement.bind(document)
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (tag === 'canvas' ? canvas : create(tag))) as typeof document.createElement)
  return { canvas, context }
}

afterEach(() => vi.restoreAllMocks())

const source = { x: 0, y: 0, width: 4000, height: 3000 }

describe('renderImage', () => {
  it('keeps a light PNG as PNG (a logo keeps its transparency)', async () => {
    fakeCanvas({ png: 300_000, jpeg: () => 100_000 })
    const blob = await renderImage({} as CanvasImageSource, source, { width: 600, height: 600 }, { type: 'image/png', maxBytes: 1_800_000 })
    expect(blob.type).toBe('image/png')
  })

  it('turns a PNG too heavy for the limit into a JPEG on white', async () => {
    const { context } = fakeCanvas({ png: 5_000_000, jpeg: () => 200_000 })
    const blob = await renderImage({} as CanvasImageSource, source, { width: 600, height: 600 }, { type: 'image/png', maxBytes: 1_800_000 })
    expect(blob.type).toBe('image/jpeg')
    expect(context.fillStyle).toBe('#ffffff')
    expect(context.fillRect).toHaveBeenCalled()
  })

  it('lowers the JPEG quality until the file is under the limit', async () => {
    fakeCanvas({ png: 0, jpeg: (quality) => Math.round(quality * 2_000_000) })
    const blob = await renderImage({} as CanvasImageSource, source, { width: 2200, height: 1650 }, { type: 'image/jpeg', maxBytes: 1_400_000 })
    expect(blob.size).toBeLessThanOrEqual(1_400_000)
    expect(blob.size).toBe(Math.round(0.65 * 2_000_000))
  })

  it('draws the chosen part of the image at the output size', async () => {
    const { canvas, context } = fakeCanvas({ png: 0, jpeg: () => 1000 })
    await renderImage({} as CanvasImageSource, { x: 500, y: 0, width: 3000, height: 3000 }, { width: 600, height: 600 }, { type: 'image/jpeg', maxBytes: 1_800_000 })
    expect([canvas.width, canvas.height]).toEqual([600, 600])
    expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 500, 0, 3000, 3000, 0, 0, 600, 600)
  })
})

describe('shrinkPhoto', () => {
  it('turns a big phone photo into a JPEG of at most the given edge, renamed .jpg', async () => {
    const { canvas } = fakeCanvas({ png: 0, jpeg: () => 900_000 })
    // jsdom has no object URLs either.
    URL.createObjectURL = vi.fn(() => 'blob:photo')
    URL.revokeObjectURL = vi.fn()
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 4000
        naturalHeight = 3000
        onload: (() => void) | null = null
        set src(_value: string) {
          setTimeout(() => this.onload?.(), 0)
        }
      },
    )

    const file = await shrinkPhoto(new File([new Uint8Array(10)], 'IMG_2041.HEIC', { type: 'image/heic' }), { maxEdge: 2200, maxBytes: 1_500_000 })

    expect(file.type).toBe('image/jpeg')
    expect(file.name).toBe('IMG_2041.jpg')
    expect([canvas.width, canvas.height]).toEqual([2200, 1650])
    vi.unstubAllGlobals()
  })
})
