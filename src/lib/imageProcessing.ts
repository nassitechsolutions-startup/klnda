// Image work done in the browser before anything is sent: cropping a logo or a banner to the
// shape the page shows, and shrinking phone photos of documents.
//
// Why here and not on the server: a phone photo weighs 3 to 8 MB, over the limits (2 MB logo,
// 4 MB banner, 5 MB document), and on a mobile connection in Cameroon sending 8 MB to be told
// "too large" is the failure the business owner was hitting. Shrunk here, a document photo is
// well under 1 MB and still readable. The server still checks every file it receives (type read
// from the bytes, size, dimensions): nothing here is a security control (ASVS V1/V2).
//
// The geometry is pure (below) and unit-tested; the canvas work at the bottom is thin glue.

export interface Size {
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

export interface Rect extends Size, Point {}

/**
 * The scale at which the image exactly covers the frame (no empty band on either axis). Zoom 1 in
 * the crop dialog means this scale; zooming in multiplies it.
 */
export function coverScale(image: Size, frame: Size): number {
  return Math.max(frame.width / image.width, frame.height / image.height)
}

/**
 * Keeps the image covering the frame: the offset (the image centre relative to the frame centre,
 * in frame pixels) can move it only as far as its edges stay outside the frame.
 */
export function clampOffset(offset: Point, image: Size, frame: Size, zoom: number): Point {
  const scale = coverScale(image, frame) * zoom
  const maxX = Math.max(0, (image.width * scale - frame.width) / 2)
  const maxY = Math.max(0, (image.height * scale - frame.height) / 2)
  return { x: Math.min(maxX, Math.max(-maxX, offset.x)), y: Math.min(maxY, Math.max(-maxY, offset.y)) }
}

/** The part of the original image, in its own pixels, that the frame shows. */
export function cropSourceRect(image: Size, frame: Size, zoom: number, offset: Point): Rect {
  const scale = coverScale(image, frame) * zoom
  const { x, y } = clampOffset(offset, image, frame, zoom)
  const width = frame.width / scale
  const height = frame.height / scale
  const centreX = image.width / 2 - x / scale
  const centreY = image.height / 2 - y / scale
  return {
    x: Math.max(0, Math.min(image.width - width, centreX - width / 2)),
    y: Math.max(0, Math.min(image.height - height, centreY - height / 2)),
    width,
    height,
  }
}

/** The size that fits inside a square of `maxEdge`, keeping the proportions; never enlarged. */
export function fitWithin(size: Size, maxEdge: number): Size {
  const ratio = Math.min(1, maxEdge / Math.max(size.width, size.height))
  return { width: Math.round(size.width * ratio), height: Math.round(size.height * ratio) }
}

/** The JPEG qualities tried in turn until the file is under its limit, best first. */
export const JPEG_QUALITIES = [0.85, 0.75, 0.65, 0.55] as const

// --- Browser glue --------------------------------------------------------------------------------

export class ImageDecodeError extends Error {}

/** Decodes a picked file. Rejects with ImageDecodeError for anything the browser cannot read. */
export function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    let url: string
    try {
      url = URL.createObjectURL(file)
    } catch {
      reject(new ImageDecodeError('object URLs unavailable'))
      return
    }
    const image = new Image()
    const timer = window.setTimeout(() => {
      URL.revokeObjectURL(url)
      reject(new ImageDecodeError('decode timed out'))
    }, 15_000)
    image.onload = () => {
      window.clearTimeout(timer)
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      window.clearTimeout(timer)
      URL.revokeObjectURL(url)
      reject(new ImageDecodeError('not a readable image'))
    }
    image.src = url
  })
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new ImageDecodeError('could not encode'))), type, quality)
  })
}

/**
 * Draws `source` (a part of the image) into a canvas of `output` size and encodes it. JPEG is
 * retried at lower qualities until it is under `maxBytes`; PNG (kept for a logo with transparency)
 * falls back to JPEG on a white background when too heavy.
 */
export async function renderImage(
  image: CanvasImageSource,
  source: Rect,
  output: Size,
  options: { type: 'image/jpeg' | 'image/png'; maxBytes: number },
): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = output.width
  canvas.height = output.height
  const context = canvas.getContext('2d')
  if (!context) throw new ImageDecodeError('no 2d context')
  context.imageSmoothingQuality = 'high'

  if (options.type === 'image/png') {
    context.drawImage(image, source.x, source.y, source.width, source.height, 0, 0, output.width, output.height)
    const png = await canvasToBlob(canvas, 'image/png')
    if (png.size <= options.maxBytes) return png
  }
  // JPEG has no transparency: paint white first so a transparent logo does not turn black.
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, output.width, output.height)
  context.drawImage(image, source.x, source.y, source.width, source.height, 0, 0, output.width, output.height)
  let last: Blob | null = null
  for (const quality of JPEG_QUALITIES) {
    last = await canvasToBlob(canvas, 'image/jpeg', quality)
    if (last.size <= options.maxBytes) return last
  }
  if (!last) throw new ImageDecodeError('could not encode')
  return last
}

/**
 * A phone photo of a document, made light enough to send: at most `maxEdge` pixels on its longest
 * side, JPEG, under `maxBytes` when the content allows it. Text stays readable at 2200 px.
 */
export async function shrinkPhoto(file: File, options: { maxEdge: number; maxBytes: number }): Promise<File> {
  const image = await loadImage(file)
  const natural = { width: image.naturalWidth, height: image.naturalHeight }
  const output = fitWithin(natural, options.maxEdge)
  const blob = await renderImage(image, { x: 0, y: 0, ...natural }, output, { type: 'image/jpeg', maxBytes: options.maxBytes })
  return new File([blob], renameAsJpeg(file.name), { type: 'image/jpeg' })
}

/** `IMG_2041.HEIC` → `IMG_2041.jpg`: the name the server and the recap show. */
export function renameAsJpeg(name: string): string {
  const base = name.replace(/\.[^./\\]+$/, '') || 'photo'
  return `${base}.jpg`
}
