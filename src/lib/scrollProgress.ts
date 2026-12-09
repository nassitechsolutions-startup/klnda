// Pure arithmetic behind the landing page's scroll-driven sections (hooks/useScrollProgress.ts),
// kept apart so it is tested without a browser.

export function clamp01(value: number): number {
  // <= 0 also turns -0 into 0.
  return value <= 0 ? 0 : value > 1 ? 1 : value
}

/**
 * How far a pinned section has been scrolled through: 0 when its top reaches the top of the
 * viewport, 1 when its bottom reaches the bottom. The section is taller than the viewport and its
 * content is sticky, so this is the distance travelled while the content stays on screen.
 */
export function pinnedProgress(rectTop: number, sectionHeight: number, viewportHeight: number): number {
  const travel = sectionHeight - viewportHeight
  if (travel <= 0) return rectTop <= 0 ? 1 : 0
  return clamp01(-rectTop / travel)
}

/**
 * How far an ordinary (not pinned) element has travelled through the viewport: 0 as its top
 * enters at the bottom, 1 once its middle reaches the middle of the viewport.
 */
export function revealProgress(rectTop: number, elementHeight: number, viewportHeight: number): number {
  const start = viewportHeight
  const end = viewportHeight / 2 - elementHeight / 2
  if (start === end) return 1
  return clamp01((start - rectTop) / (start - end))
}

/** The local 0..1 progress inside the [start, end] slice of an overall progress. */
export function segment(progress: number, start: number, end: number): number {
  if (end <= start) return progress >= end ? 1 : 0
  return clamp01((progress - start) / (end - start))
}

/** Which of `count` equal steps an overall progress falls in, 0-based. */
export function stepAt(progress: number, count: number): number {
  if (count <= 0) return 0
  return Math.min(count - 1, Math.floor(clamp01(progress) * count))
}

/** Which frame of a sequence of `frameCount` images to show at this progress. */
export function frameAt(progress: number, frameCount: number): number {
  if (frameCount <= 0) return 0
  return Math.min(frameCount - 1, Math.round(clamp01(progress) * (frameCount - 1)))
}

/** Smooth start and end, for motion that should not feel mechanical. */
export function easeInOut(t: number): number {
  const x = clamp01(t)
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}

/**
 * How far an element has scrolled out through the top of the viewport: 0 while its top is still
 * at or below the top edge, 1 once it has gone by its whole height.
 */
export function leaveProgress(rectTop: number, elementHeight: number): number {
  if (elementHeight <= 0) return rectTop < 0 ? 1 : 0
  return clamp01(-rectTop / elementHeight)
}
