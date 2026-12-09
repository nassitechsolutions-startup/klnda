import { describe, expect, it } from 'vitest'
import { riseDelay } from './motion'

const delay = (style: ReturnType<typeof riseDelay>) => (style as Record<string, string>)['--rise-delay']

describe('riseDelay', () => {
  it('waits one step more for each element', () => {
    expect(delay(riseDelay(0))).toBe('0ms')
    expect(delay(riseDelay(1))).toBe('70ms')
    expect(delay(riseDelay(3, 50))).toBe('150ms')
  })

  it('stops growing after the cap, so a long list never waits', () => {
    expect(delay(riseDelay(40))).toBe('420ms')
    expect(delay(riseDelay(40, 70, 2))).toBe('140ms')
  })

  it('never goes negative', () => {
    expect(delay(riseDelay(-3))).toBe('0ms')
  })
})
