import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import type { AdminBusinessDocument } from '../lib/adminBusinessesApi'

const ZOOM_MIN = 0.8
const ZOOM_MAX = 1.6
const ZOOM_STEP = 0.2

// spec §9.4: "zoom 80 %→160 %" over the two real KYC files (RCCM/NIU) — the reference mockup
// fakes an official-document layout here since its demo has no real uploads, but the real app
// has a real base64 data URL (server/src/routes/proOnboarding.ts's stub storage) to render
// as-is: <img> for a JPEG, <iframe> for a PDF.
export function DocumentViewerModal({
  document,
  businessName,
  open,
  onOpenChange,
}: {
  document: AdminBusinessDocument | null
  businessName: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const [zoom, setZoom] = useState(1)

  useEffect(() => {
    if (open) setZoom(1)
  }, [open])

  if (!document) return null

  const zoomLabel = `${Math.round(zoom * 100)}%`
  const kindLabel = t(`admin.businesses.detail.${document.kind.toLowerCase()}`)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl p-0" showCloseButton={false}>
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div className="min-w-0">
            <DialogTitle className="text-body font-semibold">
              {kindLabel} — {businessName}
            </DialogTitle>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="flex items-center overflow-hidden rounded-md border border-border-subtle">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(ZOOM_MIN, +(z - ZOOM_STEP).toFixed(2)))}
                aria-label={t('admin.businesses.viewer.zoomOut')}
                className="grid size-8 place-items-center text-ink-muted hover:text-rose-500"
              >
                <Icon name="minus" size={15} />
              </button>
              <span className="w-11 text-center font-mono text-caption text-ink-muted">{zoomLabel}</span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(ZOOM_MAX, +(z + ZOOM_STEP).toFixed(2)))}
                aria-label={t('admin.businesses.viewer.zoomIn')}
                className="grid size-8 place-items-center text-ink-muted hover:text-rose-500"
              >
                <Icon name="plus" size={15} />
              </button>
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label={t('admin.businesses.viewer.close')}
              className="grid size-9 place-items-center rounded-md border border-border-subtle text-ink-muted hover:border-rose-500 hover:text-rose-500"
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        <div className="max-h-[60vh] overflow-auto bg-surface-sunken p-5">
          <div className="mx-auto origin-top transition-transform" style={{ transform: `scale(${zoom})` }}>
            {document.mimeType === 'application/pdf' ? (
              <iframe title={kindLabel} src={document.fileUrl} className="h-[70vh] w-full rounded-md border border-border-subtle bg-white" />
            ) : (
              <img src={document.fileUrl} alt={kindLabel} className="w-full rounded-md border border-border-subtle" />
            )}
          </div>
        </div>

        <div className="flex items-start gap-2.5 border-t border-border-subtle bg-surface-sunken px-5 py-3.5">
          <Icon name="alert-triangle" size={15} className="mt-0.5 shrink-0 text-amber-700" />
          <p className="text-caption text-ink-muted">{t('admin.businesses.viewer.hint')}</p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
