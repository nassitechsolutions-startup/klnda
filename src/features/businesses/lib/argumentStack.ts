import { easeInOut, segment } from '@/lib/scrollProgress'

/** Where one card of the pinned "why klnda" stack is, for a scroll progress through the section. */
export interface StackCard {
  /** 0 while the card waits below the screen, 1 once it has landed on the stack. */
  arrival: number
  /** How many cards (fractionally, while they move) have landed on top of this one. */
  depth: number
}

/**
 * The section is split into one equal step per card. The first card is on the stack from the
 * start; each later one flies in across the boundary into its step (from 35 % before it to 15 %
 * after), so the change happens where the chapter changes and the end of each step holds still
 * long enough to read.
 */
export function arrivalAt(progress: number, index: number, count: number): number {
  if (index <= 0 || count <= 1) return 1
  const step = 1 / count
  return easeInOut(segment(progress, (index - 0.35) * step, (index + 0.15) * step))
}

export function stackCard(progress: number, index: number, count: number): StackCard {
  let depth = 0
  for (let above = index + 1; above < count; above++) depth += arrivalAt(progress, above, count)
  return { arrival: arrivalAt(progress, index, count), depth }
}
