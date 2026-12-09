import { describe, expect, it } from 'vitest'
import { arrivalAt, stackCard } from './argumentStack'

describe('argument stack', () => {
  it('starts with only the first card on the stack', () => {
    expect(stackCard(0, 0, 3)).toEqual({ arrival: 1, depth: 0 })
    expect(stackCard(0, 1, 3).arrival).toBe(0)
    expect(stackCard(0, 2, 3).arrival).toBe(0)
  })

  it('lands each card around the start of its own step', () => {
    // Step two starts at 1/3: the second card is on its way, the third still waiting.
    expect(arrivalAt(1 / 3, 1, 3)).toBeGreaterThan(0)
    expect(arrivalAt(1 / 3, 1, 3)).toBeLessThan(1)
    expect(arrivalAt(1 / 3, 2, 3)).toBe(0)
    // By the middle of step two it has landed.
    expect(arrivalAt(0.5, 1, 3)).toBe(1)
  })

  it('pushes the cards underneath back as new ones land', () => {
    expect(stackCard(0.5, 0, 3).depth).toBe(1)
    expect(stackCard(1, 0, 3)).toEqual({ arrival: 1, depth: 2 })
    expect(stackCard(1, 1, 3)).toEqual({ arrival: 1, depth: 1 })
    expect(stackCard(1, 2, 3)).toEqual({ arrival: 1, depth: 0 })
  })

  it('never moves backwards while scrolling forward', () => {
    let previous = 0
    for (let p = 0; p <= 1; p += 0.01) {
      const depth = stackCard(p, 0, 3).depth
      expect(depth).toBeGreaterThanOrEqual(previous)
      previous = depth
    }
  })

  it('holds a single card still', () => {
    expect(stackCard(0.7, 0, 1)).toEqual({ arrival: 1, depth: 0 })
  })
})
