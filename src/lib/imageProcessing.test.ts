import { describe, expect, it } from 'vitest'
import { clampOffset, coverScale, cropSourceRect, fitWithin, renameAsJpeg } from './imageProcessing'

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
