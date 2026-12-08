// Client-side checks for the business logo and banner, with the limits the mockup states to the
// user (`Pro - Tech.dc.html`: logoHint, bannerHint).
//
// These exist so a 6 MB photo is refused instantly with a reason, instead of after an upload
// that was always going to fail. They are **not** a security control: the server has to repeat
// every one of them, and read the real image header rather than trusting a declared MIME type
// or a file extension. ASVS L3 V1/V2 — never trust a client-side check.

export interface ImageRules {
  maxBytes: number
  minWidth: number
  minHeight: number
  aspectRatio: number
  /** Fraction of the target ratio accepted either side of it. */
  aspectTolerance: number
}

export const LOGO_RULES: ImageRules = {
  maxBytes: 2 * 1024 * 1024,
  minWidth: 500,
  minHeight: 500,
  aspectRatio: 1,
  // Tight, but enough that a 500 × 502 phone export is not rejected on a rounding artefact.
  aspectTolerance: 0.02,
}

export const BANNER_RULES: ImageRules = {
  maxBytes: 4 * 1024 * 1024,
  minWidth: 1600,
  minHeight: 500,
  aspectRatio: 16 / 5,
  // Wider than the logo's: an exact 16:5 crop is hard to produce by hand, and the server crops
  // to 1600 × 500 anyway.
  aspectTolerance: 0.08,
}

export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png'] as const

/**
 * What a picked photo is framed to before upload (components/ImageCropDialog.tsx): exactly the
 * proportions and at least the size the rules above ask for, under their weight with a margin.
 */
export const LOGO_CROP = { aspect: 1, output: { width: 600, height: 600 }, maxBytes: 1_800_000, keepPng: true }
export const BANNER_CROP = { aspect: 16 / 5, output: { width: 1600, height: 500 }, maxBytes: 3_500_000 }

export type ImageProblem = 'type' | 'size' | 'dimensions' | 'ratio' | 'unreadable'

export interface ImageDimensions {
  width: number
  height: number
}

/**
 * The cheap half of the rules: format and weight, from metadata alone. Checked **before** the
 * image is decoded, so a 6 MB file is refused on weight rather than after a pointless decode,
 * and so a wrong format is never reported as a measurement failure.
 */
export function validateImageMeta(file: { type: string; size: number }, rules: ImageRules): Extract<ImageProblem, 'type' | 'size'> | null {
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) return 'type'
  if (file.size > rules.maxBytes) return 'size'
  return null
}

/** The half that needs the decoded image: minimum size and proportions. */
export function validateImageDimensions(
  dimensions: ImageDimensions | null,
  rules: ImageRules,
): Extract<ImageProblem, 'dimensions' | 'ratio' | 'unreadable'> | null {
  if (!dimensions) return 'unreadable'
  if (dimensions.width < rules.minWidth || dimensions.height < rules.minHeight) return 'dimensions'
  if (dimensions.height === 0) return 'dimensions'
  if (Math.abs(dimensions.width / dimensions.height - rules.aspectRatio) > rules.aspectRatio * rules.aspectTolerance) return 'ratio'
  return null
}

function validateAgainst(
  file: { type: string; size: number },
  dimensions: ImageDimensions | null,
  rules: ImageRules,
): ImageProblem | null {
  return validateImageMeta(file, rules) ?? validateImageDimensions(dimensions, rules)
}

export function validateLogo(file: { type: string; size: number }, dimensions: ImageDimensions | null): ImageProblem | null {
  return validateAgainst(file, dimensions, LOGO_RULES)
}

export function validateBanner(file: { type: string; size: number }, dimensions: ImageDimensions | null): ImageProblem | null {
  return validateAgainst(file, dimensions, BANNER_RULES)
}

/**
 * How long to wait for the browser to decode a picked image before giving up.
 *
 * A decode that settles neither way is a real possibility, not a theoretical one: a corrupt file
 * can leave both handlers unfired, and jsdom never loads images at all. Without this the field
 * would sit on "Envoi…" forever with no way back.
 */
export const DIMENSION_READ_TIMEOUT_MS = 3000

/**
 * Measures a picked file by decoding it in an object URL. Resolves to null when the browser
 * cannot decode it, which is itself a signal: a file that claims to be a PNG and does not decode
 * is not one.
 */
export function readImageDimensions(file: Blob, timeoutMs = DIMENSION_READ_TIMEOUT_MS): Promise<ImageDimensions | null> {
  const url = createObjectUrl(file)
  if (!url) return Promise.resolve(null)

  return new Promise((resolve) => {
    let settled = false
    const finish = (value: ImageDimensions | null) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      revokeObjectUrl(url)
      resolve(value)
    }

    const timer = window.setTimeout(() => finish(null), timeoutMs)
    const image = new Image()
    image.onload = () => finish({ width: image.naturalWidth, height: image.naturalHeight })
    image.onerror = () => finish(null)
    image.src = url
  })
}

/**
 * `URL.createObjectURL` is missing in jsdom and can be unavailable or blocked in a hardened
 * browser. Returning null instead of throwing keeps a picked file on the validation path.
 */
export function createObjectUrl(file: Blob): string | null {
  try {
    return URL.createObjectURL(file)
  } catch {
    return null
  }
}

export function revokeObjectUrl(url: string): void {
  try {
    URL.revokeObjectURL(url)
  } catch {
    // Nothing to release, or the API is unavailable — same situation as createObjectUrl above.
  }
}

/** A category card's photo on the landing page (224 × 288 shown, 7:9), set by an admin. */
export const CATEGORY_RULES: ImageRules = {
  maxBytes: 4 * 1024 * 1024,
  minWidth: 700,
  minHeight: 900,
  aspectRatio: 7 / 9,
  aspectTolerance: 0.05,
}
export const CATEGORY_CROP = { aspect: 7 / 9, output: { width: 700, height: 900 }, maxBytes: 1_500_000 }
