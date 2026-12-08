// Pure helpers behind the landing page's moving strips (components/Marquee.tsx) and hero photos
// (features/landing/components/HeroCarousel.tsx), kept apart so they are tested without a DOM.

/**
 * How long a strip stays still after a visitor lets go of it, before it drifts on again. Under a
 * second, asked for on 2026-12-08: long enough not to snatch a card from under a finger
 * that is about to touch again, short enough that the strip is plainly alive.
 */
export const MARQUEE_RESUME_DELAY_MS = 800

/** Time each hero photo stays before the next, and the slower pace asked for by reduced motion. */
export const HERO_SLIDE_MS = 4000
export const HERO_SLIDE_REDUCED_MS = 6000

/** Horizontal travel, in pixels, that turns a finger drag into a change of photo. */
export const SWIPE_THRESHOLD_PX = 40

/**
 * Brings a scroll position back into the first copy of a strip's track.
 *
 * The track holds its items twice, so a position `period` pixels further along shows exactly the
 * same thing: wrapping is invisible, in either direction.
 */
export function wrapMarqueePosition(position: number, period: number): number {
  if (period <= 0) return position
  const wrapped = position % period
  return wrapped < 0 ? wrapped + period : wrapped
}

/** The index `delta` steps away, wrapping at both ends. */
export function slideIndex(current: number, delta: number, count: number): number {
  if (count <= 0) return 0
  return (((current + delta) % count) + count) % count
}

/**
 * What a finger drag means for the hero photos: +1 (next), -1 (previous) or 0 (not a swipe).
 * Only a drag that is long enough and mostly horizontal counts; a vertical one is the page
 * scrolling.
 */
export function swipeDirection(dx: number, dy: number): 1 | -1 | 0 {
  if (Math.abs(dx) < SWIPE_THRESHOLD_PX || Math.abs(dx) <= Math.abs(dy)) return 0
  return dx < 0 ? 1 : -1
}
