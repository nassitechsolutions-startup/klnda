// Douala's bounding box, projected linearly onto the decorative search-results map (not a real
// map tile provider — matches the source mockup's own fake-map treatment).
const LAT_RANGE: readonly [number, number] = [4.02, 4.092]
const LNG_RANGE: readonly [number, number] = [9.68, 9.76]

export function projectToMap(lat: number, lng: number): { xPercent: number; yPercent: number } {
  const xPercent = ((lng - LNG_RANGE[0]) / (LNG_RANGE[1] - LNG_RANGE[0])) * 74 + 13
  const yPercent = (1 - (lat - LAT_RANGE[0]) / (LAT_RANGE[1] - LAT_RANGE[0])) * 74 + 12
  return { xPercent, yPercent }
}
