import { describe, expect, it } from 'vitest'
import { clamp01, easeInOut, frameAt, leaveProgress, pinnedProgress, revealProgress, segment, stepAt } from './scrollProgress'

describe('pinnedProgress', () => {
  // A section 3 viewports tall, the viewport 800 px: 1600 px of travel while its content is pinned.
  it('runs from 0 to 1 while the pinned content stays on screen', () => {
    expect(pinnedProgress(100, 2400, 800)).toBe(0)
    expect(pinnedProgress(0, 2400, 800)).toBe(0)
    expect(pinnedProgress(-800, 2400, 800)).toBe(0.5)
    expect(pinnedProgress(-1600, 2400, 800)).toBe(1)
    expect(pinnedProgress(-3000, 2400, 800)).toBe(1)
  })

  it('does not divide by zero for a section no taller than the viewport', () => {
    expect(pinnedProgress(10, 800, 800)).toBe(0)
    expect(pinnedProgress(-10, 800, 800)).toBe(1)
  })
})

describe('revealProgress', () => {
  it('runs from 0 as the element enters to 1 once centred', () => {
    expect(revealProgress(800, 400, 800)).toBe(0)
    expect(revealProgress(200, 400, 800)).toBe(1)
    expect(revealProgress(500, 400, 800)).toBe(0.5)
  })
})

describe('segment, stepAt, frameAt', () => {
  it('maps a slice of the progress to its own 0..1', () => {
    expect(segment(0.5, 0.25, 0.75)).toBe(0.5)
    expect(segment(0.1, 0.25, 0.75)).toBe(0)
    expect(segment(0.9, 0.25, 0.75)).toBe(1)
  })

  it('picks the step, the last one included at the very end', () => {
    expect(stepAt(0, 3)).toBe(0)
    expect(stepAt(0.34, 3)).toBe(1)
    expect(stepAt(0.99, 3)).toBe(2)
    expect(stepAt(1, 3)).toBe(2)
  })

  it('picks the frame of an image sequence', () => {
    expect(frameAt(0, 120)).toBe(0)
    expect(frameAt(0.5, 121)).toBe(60)
    expect(frameAt(1, 120)).toBe(119)
    expect(frameAt(0.5, 0)).toBe(0)
  })
})

describe('easing and clamping', () => {
  it('starts and ends where it should', () => {
    expect(easeInOut(0)).toBe(0)
    expect(easeInOut(1)).toBe(1)
    expect(easeInOut(0.5)).toBeCloseTo(0.5)
    expect(clamp01(-2)).toBe(0)
    expect(clamp01(3)).toBe(1)
  })
})

describe('leaveProgress', () => {
  it('stays at 0 until the element starts leaving through the top', () => {
    expect(leaveProgress(120, 800)).toBe(0)
    expect(leaveProgress(0, 800)).toBe(0)
  })

  it('runs to 1 as the element scrolls out by its own height', () => {
    expect(leaveProgress(-400, 800)).toBe(0.5)
    expect(leaveProgress(-800, 800)).toBe(1)
    expect(leaveProgress(-2000, 800)).toBe(1)
  })

  it('does not divide by a zero height', () => {
    expect(leaveProgress(-1, 0)).toBe(1)
    expect(leaveProgress(5, 0)).toBe(0)
  })
})
