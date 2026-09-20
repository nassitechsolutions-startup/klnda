import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import type { SuspendDuration } from '../lib/adminAccountsApi'

// spec §9.5: motif obligatoire + durée (7 j / 30 j / jusqu'à révision) — the account-moderation
// counterpart to MotifModal's business-suspend branch, kept separate since it targets either a
// business or a client account with its own copy (admin.moderation.suspendModal).
export function ModerationSuspendModal({
  open,
  submitting,
  onOpenChange,
  onSubmit,
}: {
  open: boolean
  submitting: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (reason: string, duration: SuspendDuration) => void
}) {
  const { t } = useTranslation()
  const [motif, setMotif] = useState('')
  const [motifErr, setMotifErr] = useState(false)
  const [duration, setDuration] = useState<SuspendDuration>('30')

  useEffect(() => {
    if (open) {
      setMotif('')
      setMotifErr(false)
      setDuration('30')
    }
  }, [open])

  const durations: { key: SuspendDuration; label: string }[] = [
    { key: '7', label: t('admin.moderation.suspendModal.d7') },
    { key: '30', label: t('admin.moderation.suspendModal.d30') },
    { key: 'inf', label: t('admin.moderation.suspendModal.dInf') },
  ]

  function handleSubmit() {
    if (!motif.trim()) {
      setMotifErr(true)
      return
    }
    onSubmit(motif.trim(), duration)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <div className="flex items-start gap-3.5">
          <span className="grid size-10.5 shrink-0 place-items-center rounded-xl bg-surface-brand-soft text-rose-500">
            <Icon name="pause" size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle>{t('admin.moderation.suspendModal.title')}</DialogTitle>
            <DialogDescription>{t('admin.moderation.suspendModal.sub')}</DialogDescription>
          </div>
        </div>

        <Field
          label={t('admin.moderation.suspendModal.motifLabel')}
          htmlFor="account-motif"
          error={motifErr ? t('admin.moderation.suspendModal.motifRequired') : undefined}
        >
          <Textarea
            id="account-motif"
            rows={3}
            value={motif}
            onChange={(e) => {
              setMotif(e.target.value)
              setMotifErr(false)
            }}
            placeholder={t('admin.moderation.suspendModal.motifPlaceholder')}
            className={motifErr ? 'border-status-danger-fg' : undefined}
          />
        </Field>

        <div className="flex flex-col gap-2">
          <span className="text-body-sm font-semibold text-ink-strong">{t('admin.moderation.suspendModal.durationLabel')}</span>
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

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('admin.moderation.suspendModal.cancel')}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? <Icon name="rotate-cw" size={16} className="animate-spin-slow" /> : t('admin.moderation.suspendModal.cta')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
