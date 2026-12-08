import { describe, expect, it } from 'vitest'
import { MARQUEE_RESUME_DELAY_MS, slideIndex, SWIPE_THRESHOLD_PX, swipeDirection, wrapMarqueePosition } from './carousel'

// Asked for on 2026-12-08: once the finger is lifted, the strips drift on within a second.
it('resumes the strips within a second of letting go', () => {
  expect(MARQUEE_RESUME_DELAY_MS).toBeLessThan(1000)
})

describe('wrapMarqueePosition', () => {
  it('keeps a position inside the first copy unchanged', () => {
    expect(wrapMarqueePosition(120.5, 800)).toBe(120.5)
  })

  // Drifting or swiping past the end of the first copy lands on the same picture in the first.
  it('brings a position past the first copy back by one period', () => {
    expect(wrapMarqueePosition(830, 800)).toBe(30)
  })

  // A swipe backwards past the start.
  it('wraps a negative position to the end of the first copy', () => {
    expect(wrapMarqueePosition(-30, 800)).toBe(770)
  })

  // Before layout the track has no width; dividing by it would produce NaN and freeze the strip.
  it('leaves the position alone while the track has no width', () => {
    expect(wrapMarqueePosition(42, 0)).toBe(42)
  })
})

describe('slideIndex', () => {
  it('steps forward and backward', () => {
    expect(slideIndex(2, 1, 5)).toBe(3)
    expect(slideIndex(2, -1, 5)).toBe(1)
  })

  it('wraps at both ends', () => {
    expect(slideIndex(4, 1, 5)).toBe(0)
    expect(slideIndex(0, -1, 5)).toBe(4)
  })

  it('returns 0 when there are no slides', () => {
    expect(slideIndex(3, 1, 0)).toBe(0)
  })
})

describe('swipeDirection', () => {
  it('reads a drag to the left as next and to the right as previous', () => {
    expect(swipeDirection(-80, 5)).toBe(1)
    expect(swipeDirection(80, -5)).toBe(-1)
  })

  // A tap, or the start of a hesitant drag, must not change the photo.
  it('ignores a drag shorter than the threshold', () => {
    expect(swipeDirection(SWIPE_THRESHOLD_PX - 1, 0)).toBe(0)
  })

  // Scrolling the page down over the photo is not a swipe.
  it('ignores a mostly vertical drag', () => {
    expect(swipeDirection(60, 120)).toBe(0)
  })
})
