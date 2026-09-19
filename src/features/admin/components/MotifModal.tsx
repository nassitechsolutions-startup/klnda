import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type { SuspendDuration } from '../lib/adminBusinessesApi'

export type MotifModalKind = 'reject' | 'suspend'

// spec §9.4: shared reject/suspend action — motif obligatoire either way, duration picker only
// for suspend (7 j / 30 j / jusqu'à révision). Mirrors the reference mockup's single `modal`
// state machine (openReject/openSuspendBiz) as two purpose-built props here instead.
export function MotifModal({
  kind,
  submitting,
  onOpenChange,
  onSubmit,
}: {
  kind: MotifModalKind | null
  submitting: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (reason: string, duration: SuspendDuration) => void
}) {
  const { t } = useTranslation()
  const [motif, setMotif] = useState('')
  const [motifErr, setMotifErr] = useState(false)
  const [duration, setDuration] = useState<SuspendDuration>('30')

  useEffect(() => {
    if (kind) {
      setMotif('')
      setMotifErr(false)
      setDuration('30')
    }
  }, [kind])

  if (!kind) return null

  const presets = t(`admin.businesses.modal.${kind}.presets`, { returnObjects: true }) as string[]
  const durations: { key: SuspendDuration; label: string }[] = [
    { key: '7', label: t('admin.businesses.modal.suspend.d7') },
    { key: '30', label: t('admin.businesses.modal.suspend.d30') },
    { key: 'inf', label: t('admin.businesses.modal.suspend.dInf') },
  ]

  function handleSubmit() {
    if (!motif.trim()) {
      setMotifErr(true)
      return
    }
    onSubmit(motif.trim(), duration)
  }

  return (
    <Dialog open={Boolean(kind)} onOpenChange={onOpenChange}>
      <DialogContent>
        <div className="flex items-start gap-3.5">
          <span
            className={cn(
              'grid size-10.5 shrink-0 place-items-center rounded-xl',
              kind === 'suspend' ? 'bg-surface-brand-soft text-rose-500' : 'bg-status-danger-bg text-status-danger-fg',
            )}
          >
            <Icon name={kind === 'suspend' ? 'pause' : 'x'} size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle>{t(`admin.businesses.modal.${kind}.title`)}</DialogTitle>
            <DialogDescription>{t(`admin.businesses.modal.${kind}.sub`)}</DialogDescription>
          </div>
        </div>

        <Field
          label={t(`admin.businesses.modal.${kind}.motifLabel`)}
          htmlFor="motif"
          error={motifErr ? t('admin.businesses.modal.motifRequired') : undefined}
        >
          <Textarea
            id="motif"
            rows={3}
            value={motif}
            onChange={(e) => {
              setMotif(e.target.value)
              setMotifErr(false)
            }}
            placeholder={t('admin.businesses.modal.motifPlaceholder')}
            className={motifErr ? 'border-status-danger-fg' : undefined}
          />
        </Field>

        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                setMotif(p)
                setMotifErr(false)
              }}
              className="rounded-pill border border-border-subtle px-3 py-1.5 text-caption font-semibold text-ink-muted hover:border-rose-500 hover:text-rose-500"
            >
              {p}
            </button>
          ))}
        </div>

        {kind === 'suspend' && (
          <div className="flex flex-col gap-2">
            <span className="text-body-sm font-semibold text-ink-strong">{t('admin.businesses.modal.suspend.durationLabel')}</span>
            <div className="flex gap-2">
              {durations.map((d) => (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setDuration(d.key)}
                  className={cn(
                    'flex-1 rounded-md border px-3 py-2 text-body-sm font-semibold',
                    duration === d.key ? 'border-transparent bg-gradient-brand text-white' : 'border-border-subtle text-ink-strong',
                  )}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('admin.businesses.modal.cancel')}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting} className={cn(kind === 'reject' && 'bg-status-danger-fg shadow-none hover:shadow-none')}>
            {submitting ? <Icon name="rotate-cw" size={16} className="animate-spin-slow" /> : t(`admin.businesses.modal.${kind}.cta`)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
