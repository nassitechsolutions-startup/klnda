/** The ellipse the elements around the phone story's phone rest on. */
export interface OrbitShape {
  /** Horizontal radius, in px. */
  rx: number
  /** Vertical radius, in px. */
  ry: number
  /** Small chips, for a phone screen. */
  small: boolean
}

/**
 * On a computer, a wide ellipse with room to spare. On a phone, one that hugs the device's
 * outline, so the elements move around it without covering its screen (they did, on a 390 px
 * screen), while staying inside the viewport. The phone's size follows its own CSS:
 * min(50dvh, 540px) by min(25dvh, 264px).
 */
export function orbitShape(width: number, height: number): OrbitShape {
  if (width >= 1024) return { rx: 265, ry: 220, small: false }
  const phoneW = Math.min(height * 0.25, 264)
  const phoneH = Math.min(height * 0.5, 540)
  return { rx: Math.min(phoneW / 2 + 46, width / 2 - 44), ry: phoneH / 2 + 14, small: true }
}
