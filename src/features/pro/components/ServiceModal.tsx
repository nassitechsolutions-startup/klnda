import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import type { ProService } from '../lib/proApi'

// spec §8.1: name is the only field with its own error message ("Donnez un nom au service.").
// Duration/price fall back to a reasonable default rather than blocking on an empty field, since
// the inputs are numeric and a business is more likely to tab past them than clear them deliberately.
export function ServiceModal({
  open,
  service,
  submitting,
  onOpenChange,
  onSubmit,
}: {
  open: boolean
  service: ProService | null
  submitting: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (input: { name: string; durationMinutes: number; priceXaf: number }) => void
}) {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [duration, setDuration] = useState('30')
  const [price, setPrice] = useState('0')
  const [nameTouched, setNameTouched] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(service?.name ?? '')
    setDuration(String(service?.durationMinutes ?? 30))
    setPrice(String(service?.priceXaf ?? 0))
    setNameTouched(false)
  }, [open, service])

  const nameError = nameTouched && !name.trim() ? t('pro.services.modal.nameRequired') : undefined

  function handleSubmit() {
    if (!name.trim()) {
      setNameTouched(true)
      return
    }
    onSubmit({ name: name.trim(), durationMinutes: Number(duration) || 30, priceXaf: Number(price) || 0 })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{service ? t('pro.services.modal.editTitle') : t('pro.services.modal.addTitle')}</DialogTitle>
          {service && <DialogDescription>{t('pro.services.modal.editSub')}</DialogDescription>}
        </DialogHeader>

        <Field label={t('pro.services.modal.nameLabel')} htmlFor="service-name" error={nameError}>
          <div className="flex items-center gap-2.5 rounded-md border border-border bg-surface-card px-3.5">
            <Icon name="sparkles" size={16} className="shrink-0 text-ink-subtle" />
            <input
              id="service-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => setNameTouched(true)}
              placeholder={t('pro.services.modal.namePlaceholder')}
              className="h-11 w-full min-w-0 border-0 bg-transparent text-body text-ink-strong outline-none placeholder:text-ink-subtle"
            />
          </div>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label={t('pro.services.modal.durationLabel')} htmlFor="service-duration">
            <div className="flex items-center gap-2.5 rounded-md border border-border bg-surface-card px-3.5">
              <Icon name="clock" size={16} className="shrink-0 text-ink-subtle" />
              <Input
                id="service-duration"
                inputMode="numeric"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                className="h-11 border-0 bg-transparent px-0"
              />
              <span className="shrink-0 font-mono text-caption text-ink-muted">min</span>
            </div>
          </Field>
          <Field label={t('pro.services.modal.priceLabel')} htmlFor="service-price">
            <div className="flex items-center gap-2.5 rounded-md border border-border bg-surface-card px-3.5">
              <Icon name="banknote" size={16} className="shrink-0 text-ink-subtle" />
              <Input
                id="service-price"
                inputMode="numeric"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="h-11 border-0 bg-transparent px-0"
              />
              <span className="shrink-0 font-mono text-caption text-ink-muted">FCFA</span>
            </div>
          </Field>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('pro.services.modal.cancel')}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? (
              <Icon name="rotate-cw" size={16} className="animate-spin-slow" />
            ) : service ? (
              t('pro.services.modal.saveChanges')
            ) : (
              t('pro.services.modal.save')
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
