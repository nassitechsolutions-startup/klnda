import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from '@/components/Icon'
import { ImageCropDialog, type CropTarget } from '@/components/ImageCropDialog'
import {
  createObjectUrl,
  revokeObjectUrl,
  validateImageMeta,
  type ImageProblem,
  type ImageRules,
} from '../lib/imageValidation'

interface ImageUploadFieldProps {
  label: string
  hint: string
  buttonLabel: string
  icon: IconName
  /** Current image, if the business already has one. */
  currentUrl: string | null
  /** Format, weight and proportion limits this field enforces before uploading. */
  rules: ImageRules
  onPicked: (file: File) => Promise<void>
  disabled?: boolean
  /** Rendered beside the label, e.g. the banner's "1600 × 500 px · 16:5". */
  badge?: string
  /** Banner previews are wide, logo previews square. */
  shape: 'square' | 'wide'
  /** The shape and size the picked photo is framed to before it is checked and sent. */
  crop: CropTarget
  /** Title of the framing dialog. */
  cropTitle: string
}

/**
 * File picker for the business logo and banner. Any photo is accepted and framed first
 * (ImageCropDialog) to exactly the size the rules ask for; its format and weight are then checked
 * before any request, so the user gets a specific reason straight away rather than a failed upload.
 *
 * The native input stays in the DOM and is driven by a real label, rather than a button calling
 * click() on a hidden input: that keeps keyboard and screen-reader behaviour the browser already
 * gets right, and keeps the accessible name tied to the control.
 */
export function ImageUploadField({
  label,
  hint,
  buttonLabel,
  icon,
  currentUrl,
  rules,
  onPicked,
  disabled,
  badge,
  shape,
  crop,
  cropTitle,
}: ImageUploadFieldProps) {
  const { t } = useTranslation()
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<ImageProblem | null>(null)
  const [uploading, setUploading] = useState(false)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [toCrop, setToCrop] = useState<File | null>(null)

  // Any photo is accepted and framed first: before, a phone photo (4:3, several MB) was refused
  // for its proportions or its weight, with no way to fix it on the phone.
  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    // Reset immediately so picking the same file twice after a failure still fires a change.
    event.target.value = ''
    if (!file) return
    setProblem(null)
    setToCrop(file)
  }

  async function handleCropped(file: File) {
    setToCrop(null)
    setProblem(null)

    // The framed image is drawn at exactly the size the rules ask for, so its dimensions need no
    // measuring; its format and weight are still checked before anything is sent. The server
    // checks all of it again from the bytes (this is not a control).
    const metaProblem = validateImageMeta(file, rules)
    if (metaProblem) {
      setProblem(metaProblem)
      return
    }

    // Optimistic local preview: the upload may take a while on a mobile connection, and the
    // user should see the image they just chose rather than the old one. Null when object URLs
    // are unavailable, in which case the field simply keeps showing the stored image.
    const objectUrl = createObjectUrl(file)
    if (objectUrl) {
      setPreviewUrl((previous) => {
        if (previous) revokeObjectUrl(previous)
        return objectUrl
      })
    }

    setUploading(true)
    try {
      await onPicked(file)
    } catch {
      // The page owns the error toast; here we only drop the optimistic preview so the field
      // stops claiming an image that was never stored.
      setPreviewUrl(null)
      if (objectUrl) revokeObjectUrl(objectUrl)
    } finally {
      setUploading(false)
    }
  }

  const shownUrl = previewUrl ?? currentUrl

  return (
    <div className="rounded-xl border border-border-subtle bg-surface-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3.5">
          <span
            className={
              shape === 'square'
                ? 'grid size-14 shrink-0 place-items-center overflow-hidden rounded-pill border border-border-subtle bg-surface-sunken text-ink-subtle'
                : 'grid h-14 w-28 shrink-0 place-items-center overflow-hidden rounded-md border border-border-subtle bg-surface-sunken text-ink-subtle'
            }
          >
            {shownUrl ? (
              <img src={shownUrl} alt="" className="size-full object-cover" />
            ) : (
              <Icon name={icon} size={18} aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-body-sm font-semibold text-ink-strong">{label}</span>
              {badge && <span className="rounded-pill bg-surface-sunken px-2 py-0.5 font-mono text-caption text-ink-muted">{badge}</span>}
            </div>
            <p className="mt-1 max-w-[52ch] text-caption text-ink-muted">{hint}</p>
          </div>
        </div>

        <label
          htmlFor={inputId}
          aria-disabled={disabled || uploading}
          className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-md border border-border-subtle px-3.5 py-2 text-body-sm font-semibold text-ink-strong transition-colors hover:border-rose-500 hover:text-rose-500 aria-disabled:cursor-not-allowed aria-disabled:opacity-45"
        >
          <Icon name={uploading ? 'rotate-cw' : 'upload'} size={15} aria-hidden="true" />
          {uploading ? t('pro.profile.uploading') : buttonLabel}
        </label>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept="image/*"
          disabled={disabled || uploading}
          onChange={handleChange}
          className="sr-only"
        />
      </div>

      <ImageCropDialog file={toCrop} target={crop} title={cropTitle} onCancel={() => setToCrop(null)} onConfirm={(file) => void handleCropped(file)} />

      {problem && (
        <p className="mt-3 flex items-start gap-2 text-caption text-status-danger-fg" role="alert">
          <Icon name="alert-circle" size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          {t(`pro.profile.imageErrors.${problem}`)}
        </p>
      )}
    </div>
  )
}
