import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { cn } from '@/lib/utils'
import { formatFileSize } from '../lib/validation'

// One KYC document slot (RCCM or NIU) — spec §9.0 step 2: PDF/JPG, 5 MB max, replace or remove.
// The icon always reflects attached/empty state, not a per-document choice.
export function DocumentUploadCard({
  label,
  description,
  file,
  error,
  onPick,
  onRemove,
  processing,
}: {
  label: string
  description: string
  file: File | null
  error?: string
  onPick: (file: File) => void
  onRemove: () => void
  /** A picked photo is being made lighter before it is attached. */
  processing?: boolean
}) {
  const { t, i18n } = useTranslation()
  const inputRef = useRef<HTMLInputElement>(null)
  const attached = file !== null

  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-lg border p-4.5',
        attached ? 'border-status-success-fg/30 bg-surface-card' : 'border-dashed border-border bg-surface-page',
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            'grid size-10 shrink-0 place-items-center rounded-md',
            attached ? 'bg-status-success-bg text-status-success-fg' : 'bg-surface-sunken text-ink-muted',
          )}
        >
          <Icon name={attached ? 'file-check-2' : 'file-plus-2'} size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-body">{label}</div>
          <div className="text-body-sm text-ink-muted">{description}</div>
        </div>
      </div>

      {file && (
        <div className="flex items-center gap-2.5 rounded-md border border-border-subtle bg-surface-card px-3 py-2.5">
          <span className="grid size-6.5 shrink-0 place-items-center rounded-sm bg-surface-sunken text-ink-muted">
            <Icon name="file-text" size={14} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-mono text-body-sm">{file.name}</span>
            <span className="block text-caption text-ink-muted">{formatFileSize(file.size, i18n.language)}</span>
          </span>
          <button
            type="button"
            onClick={onRemove}
            aria-label={t('onboarding.documents.remove')}
            className="grid size-8 shrink-0 place-items-center rounded-md border border-border-subtle text-ink-muted hover:border-status-danger-fg hover:text-status-danger-fg"
          >
            <Icon name="trash-2" size={15} />
          </button>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        // Any photo the phone takes or holds: it is turned into a light JPEG before it is attached.
        accept="application/pdf,image/*"
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files?.[0]
          if (picked) onPick(picked)
          e.target.value = ''
        }}
      />
      <button
        type="button"
        disabled={processing}
        onClick={() => inputRef.current?.click()}
        className={cn(
          'flex min-h-11 items-center justify-center gap-2 rounded-md border text-body-sm font-semibold',
          attached ? 'border-border text-ink-strong hover:border-rose-500' : 'border-rose-500 text-rose-500 hover:bg-surface-brand-soft',
        )}
      >
        <Icon name={processing ? 'rotate-cw' : attached ? 'rotate-ccw' : 'upload'} size={15} className={processing ? 'animate-spin-slow' : undefined} />
        {processing ? t('onboarding.documents.processing') : attached ? t('onboarding.documents.replace') : t('onboarding.documents.pick')}
      </button>

      {error && (
        <span role="alert" className="flex items-start gap-1.5 text-body-sm text-status-danger-fg">
          <Icon name="alert-circle" size={13} />
          {error}
        </span>
      )}
    </div>
  )
}
