import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'

// spec §8.4: startsOn is the only required field ("Indiquez au moins une date de début.");
// endsOn defaults server-side to a single day when left blank.
export function ClosureModal({
  open,
  submitting,
  onOpenChange,
  onSubmit,
}: {
  open: boolean
  submitting: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (input: { startsOn: string; endsOn?: string; reason?: string }) => void
}) {
  const { t } = useTranslation()
  const [startsOn, setStartsOn] = useState('')
  const [endsOn, setEndsOn] = useState('')
  const [reason, setReason] = useState('')
  const [startTouched, setStartTouched] = useState(false)

  const startError = startTouched && !startsOn ? t('pro.schedule.modal.startRequired') : undefined

  function handleOpenChange(next: boolean) {
    if (!next) {
      setStartsOn('')
      setEndsOn('')
      setReason('')
      setStartTouched(false)
    }
    onOpenChange(next)
  }

  function handleSubmit() {
    if (!startsOn) {
      setStartTouched(true)
      return
    }
    onSubmit({ startsOn, endsOn: endsOn || undefined, reason: reason.trim() || undefined })
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('pro.schedule.modal.title')}</DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-3">
          <Field label={t('pro.schedule.modal.from')} htmlFor="closure-from" error={startError}>
            <div className="flex items-center gap-2.5 rounded-md border border-border bg-surface-card px-3.5">
              <Icon name="calendar-days" size={16} className="shrink-0 text-ink-subtle" />
              <input
                id="closure-from"
                type="date"
                value={startsOn}
                onChange={(e) => {
                  setStartsOn(e.target.value)
                  setStartTouched(false)
                }}
                onBlur={() => setStartTouched(true)}
                className="h-11 w-full min-w-0 border-0 bg-transparent font-mono text-body-sm text-ink-strong outline-none"
              />
            </div>
          </Field>
          <Field label={t('pro.schedule.modal.to')} htmlFor="closure-to">
            <div className="flex items-center gap-2.5 rounded-md border border-border bg-surface-card px-3.5">
              <Icon name="calendar-days" size={16} className="shrink-0 text-ink-subtle" />
              <input
                id="closure-to"
                type="date"
                value={endsOn}
                min={startsOn || undefined}
                onChange={(e) => setEndsOn(e.target.value)}
                className="h-11 w-full min-w-0 border-0 bg-transparent font-mono text-body-sm text-ink-strong outline-none"
              />
            </div>
          </Field>
        </div>

        <Field label={t('pro.schedule.modal.reason')} htmlFor="closure-reason">
          <div className="flex items-center gap-2.5 rounded-md border border-border bg-surface-card px-3.5">
            <input
              id="closure-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('pro.schedule.modal.reasonPlaceholder')}
              className="h-11 w-full min-w-0 border-0 bg-transparent text-body text-ink-strong outline-none placeholder:text-ink-subtle"
            />
          </div>
        </Field>

        <div className="flex items-start gap-2.5 rounded-md border border-border-subtle bg-surface-sunken px-3.5 py-3 text-caption text-ink-muted">
          <Icon name="info" size={15} className="mt-0.5 shrink-0 text-rose-500" />
          <span>{t('pro.schedule.modal.note')}</span>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)}>
            {t('pro.schedule.modal.cancel')}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? <Icon name="rotate-cw" size={16} className="animate-spin-slow" /> : t('pro.schedule.modal.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
