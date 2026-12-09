import type { CSSProperties } from 'react'

/**
 * The delay of one element of a `.rise-in` sequence (styles/animations.css): the `index`-th element
 * waits `step` ms more than the one before, up to `cap` elements, so a long list never makes the
 * last ones wait.
 */
export function riseDelay(index: number, step = 70, cap = 6): CSSProperties {
  return { '--rise-delay': `${Math.min(Math.max(index, 0), cap) * step}ms` } as CSSProperties
}
