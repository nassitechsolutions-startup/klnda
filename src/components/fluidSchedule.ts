// Frame pacing for the animated hero background, kept free of WebGL so it can be unit-tested.

/** Frames per second the background is drawn at. It moves slowly: 30 looks the same as 60. */
export const FLUID_FPS = 30

/**
 * Share of the device's resolution the field is drawn at; the browser stretches the rest. The field
 * is a soft blur, so half resolution is invisible, and it costs a quarter of the pixels. A quarter
 * of the resolution was tried and showed stair-steps along the veins.
 */
export const FLUID_RENDER_SCALE = 0.5

/** The pixel ratio to draw at on a screen of this devicePixelRatio. */
export function fluidPixelRatio(devicePixelRatio: number): number {
  return Math.max(Math.min(devicePixelRatio, 2), 1) * FLUID_RENDER_SCALE
}

/** Longest time step one frame may advance: after a pause, the flow resumes instead of jumping. */
export const FLUID_MAX_STEP_SECONDS = 0.1

/**
 * Whether a frame is due, given the timestamp of the last frame drawn (null before the first).
 * The small tolerance keeps a 60 Hz display at a steady 30 instead of skipping irregularly.
 */
export function frameDue(now: number, lastDrawn: number | null, fps: number = FLUID_FPS): boolean {
  if (lastDrawn === null) return true
  return now - lastDrawn >= 1000 / fps - 2
}

/** The animation time step for one drawn frame, capped so a pause never shows as a jump. */
export function stepSeconds(now: number, lastDrawn: number | null): number {
  if (lastDrawn === null) return 0
  return Math.min(Math.max(now - lastDrawn, 0) / 1000, FLUID_MAX_STEP_SECONDS)
}
