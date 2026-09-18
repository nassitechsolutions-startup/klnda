import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'

// spec §7.4: the reason is mandatory and gets sent to the client — never a silent decline.
export function DeclineModal({
  open,
  submitting,
  onOpenChange,
  onSubmit,
}: {
  open: boolean
  submitting: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (reason: string) => void
}) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)

  const presets = t('pro.decline.presets', { returnObjects: true }) as string[]
  const error = touched && !reason.trim() ? t('pro.decline.reasonRequired') : undefined

  function handleOpenChange(next: boolean) {
    if (!next) {
      setReason('')
      setTouched(false)
    }
    onOpenChange(next)
  }

  function handleSubmit() {
    if (!reason.trim()) {
      setTouched(true)
      return
    }
    onSubmit(reason.trim())
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('pro.decline.title')}</DialogTitle>
          <DialogDescription>{t('pro.decline.reasonHint')}</DialogDescription>
        </DialogHeader>

        <Field label={t('pro.decline.reasonLabel')} htmlFor="decline-reason" error={error}>
          <Textarea
            id="decline-reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onBlur={() => setTouched(true)}
            placeholder={t('pro.decline.reasonPlaceholder')}
          />
        </Field>

        <div className="flex flex-wrap gap-2">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setReason(preset)
                setTouched(false)
              }}
              className="rounded-pill border border-border-subtle px-3 py-1.5 text-caption font-medium text-ink-muted transition-colors hover:border-rose-500 hover:text-rose-500"
            >
              {preset}
            </button>
          ))}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)}>
            {t('pro.decline.cancel')}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? <Icon name="rotate-cw" size={16} className="animate-spin-slow" /> : t('pro.decline.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
