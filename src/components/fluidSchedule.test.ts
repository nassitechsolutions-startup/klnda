import { describe, expect, it } from 'vitest'
import { FLUID_MAX_STEP_SECONDS, fluidPixelRatio, frameDue, stepSeconds } from './fluidSchedule'

describe('fluidPixelRatio', () => {
  // A phone at devicePixelRatio 2 or 3 used to draw at 2: four times the pixels drawn now.
  it('draws at half the device resolution, capped like before', () => {
    expect(fluidPixelRatio(1)).toBe(0.5)
    expect(fluidPixelRatio(2)).toBe(1)
    expect(fluidPixelRatio(3)).toBe(1)
  })
})

describe('frameDue', () => {
  it('draws the first frame at once', () => {
    expect(frameDue(1000, null)).toBe(true)
  })

  // On a 60 Hz screen requestAnimationFrame fires every ~16.7 ms; every other one is drawn.
  it('draws every other frame of a 60 Hz display', () => {
    const drawn: number[] = []
    let last: number | null = null
    for (let i = 0; i < 60; i++) {
      const now = i * (1000 / 60)
      if (frameDue(now, last)) {
        drawn.push(now)
        last = now
      }
    }
    expect(drawn).toHaveLength(30)
  })

  it('skips a frame that comes too soon', () => {
    expect(frameDue(1010, 1000)).toBe(false)
  })
})

describe('stepSeconds', () => {
  it('advances by the real time between two drawn frames', () => {
    expect(stepSeconds(1033, 1000)).toBeCloseTo(0.033)
  })

  // After scrolling back to a paused section, or returning to the tab, the flow must not leap.
  it('caps the step after a pause', () => {
    expect(stepSeconds(60_000, 1000)).toBe(FLUID_MAX_STEP_SECONDS)
  })

  it('never goes backwards', () => {
    expect(stepSeconds(900, 1000)).toBe(0)
    expect(stepSeconds(1000, null)).toBe(0)
  })
})
