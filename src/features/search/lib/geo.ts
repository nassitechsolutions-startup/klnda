// Coordinates projected linearly onto the decorative search-results map (not a real map tile
// provider — matches the source mockup's own fake-map treatment).

export interface Bounds {
  lat: readonly [number, number]
  lng: readonly [number, number]
}

/** Douala's bounding box: the frame when there is nothing to fit. */
export const DOUALA_BOUNDS: Bounds = { lat: [4.02, 4.092], lng: [9.68, 9.76] }

/**
 * Smallest span shown, in degrees (about 5 km): a single business, or several on one street,
 * would otherwise be stretched across the whole map or divide by zero.
 */
const MIN_SPAN = 0.05

/**
 * The frame that holds every result. The search covers the whole of Cameroon by default, so a
 * fixed Douala frame put a business in Yaoundé or Bafoussam off the map.
 */
export function boundsFor(points: readonly { lat: number | null; lng: number | null }[]): Bounds {
  const placed = points.filter((p): p is { lat: number; lng: number } => p.lat !== null && p.lng !== null)
  if (placed.length === 0) return DOUALA_BOUNDS
  const lats = placed.map((p) => p.lat)
  const lngs = placed.map((p) => p.lng)
  const widen = (min: number, max: number): [number, number] => {
    const middle = (min + max) / 2
    const half = Math.max((max - min) / 2, MIN_SPAN / 2)
    return [middle - half, middle + half]
  }
  return { lat: widen(Math.min(...lats), Math.max(...lats)), lng: widen(Math.min(...lngs), Math.max(...lngs)) }
}

export function projectToMap(lat: number, lng: number, bounds: Bounds = DOUALA_BOUNDS): { xPercent: number; yPercent: number } {
  const xPercent = ((lng - bounds.lng[0]) / (bounds.lng[1] - bounds.lng[0])) * 74 + 13
  const yPercent = (1 - (lat - bounds.lat[0]) / (bounds.lat[1] - bounds.lat[0])) * 74 + 12
  return { xPercent, yPercent }
}
