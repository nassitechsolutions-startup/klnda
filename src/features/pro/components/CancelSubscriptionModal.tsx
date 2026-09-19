import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { cn } from '@/lib/utils'

// spec §10.6: two steps — consequences, then a typed "RESILIER"/"CANCEL" confirmation. The typed
// word is a client-side speed bump against misclicks, not a security control: the actual
// authorization is the session + business-ownership check the server applies on submit.
export function CancelSubscriptionModal({
  open,
  accessEndsAtLabel,
  submitting,
  onOpenChange,
  onConfirm,
}: {
  open: boolean
  accessEndsAtLabel: string
  submitting: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  const [step, setStep] = useState<1 | 2>(1)
  const [word, setWord] = useState('')
  const [wordError, setWordError] = useState(false)

  function handleOpenChange(next: boolean) {
    if (!next) {
      setStep(1)
      setWord('')
      setWordError(false)
    }
    onOpenChange(next)
  }

  function handleNext() {
    if (step === 1) {
      setStep(2)
      return
    }
    const expected = t('pro.subscription.cancelModal.confirmationWord')
    if (word.trim().toUpperCase() !== expected) {
      setWordError(true)
      return
    }
    onConfirm()
  }

  const consequences: { icon: IconName; tone: string; text: string }[] = [
    { icon: 'calendar-check', tone: 'text-status-success-fg', text: t('pro.subscription.cancelModal.consequence1', { date: accessEndsAtLabel }) },
    { icon: 'eye-off', tone: 'text-status-danger-fg', text: t('pro.subscription.cancelModal.consequence2') },
    { icon: 'database', tone: 'text-ink-muted', text: t('pro.subscription.cancelModal.consequence3') },
  ]

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <div className="flex items-start gap-3.5">
          <span className="grid size-10.5 shrink-0 place-items-center rounded-xl bg-status-danger-bg text-status-danger-fg">
            <Icon name="alert-triangle" size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle>{step === 1 ? t('pro.subscription.cancelModal.step1Title') : t('pro.subscription.cancelModal.step2Title')}</DialogTitle>
            <DialogDescription>{step === 1 ? t('pro.subscription.cancelModal.step1Sub') : t('pro.subscription.cancelModal.step2Sub')}</DialogDescription>
          </div>
        </div>

        {step === 1 ? (
          <div className="mt-2 flex flex-col gap-2.5">
            {consequences.map((c) => (
              <div key={c.text} className="flex items-start gap-2.5 rounded-md border border-border-subtle bg-surface-sunken px-3.5 py-3">
                <Icon name={c.icon} size={16} className={cn('mt-0.5 shrink-0', c.tone)} />
                <span className="text-body-sm text-ink-strong">{c.text}</span>
              </div>
            ))}
          </div>
        ) : (
          <Field
            label={t('pro.subscription.cancelModal.confirmationLabel')}
            htmlFor="cancel-word"
            error={wordError ? t('pro.subscription.cancelModal.confirmationError') : undefined}
          >
            <div className="rounded-md border border-border bg-surface-card px-3.5">
              <input
                id="cancel-word"
                value={word}
                onChange={(e) => {
                  setWord(e.target.value)
                  setWordError(false)
                }}
                placeholder={t('pro.subscription.cancelModal.confirmationWord')}
                className="h-11 w-full border-0 bg-transparent font-mono text-body font-semibold tracking-wider text-ink-strong uppercase outline-none placeholder:font-normal placeholder:text-ink-subtle placeholder:normal-case"
              />
            </div>
          </Field>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)}>
            {t('pro.subscription.cancelModal.keep')}
          </Button>
          <Button onClick={handleNext} disabled={submitting} className={cn(step === 2 && 'bg-status-danger-fg shadow-none hover:shadow-none')}>
            {submitting ? (
              <Icon name="rotate-cw" size={16} className="animate-spin-slow" />
            ) : step === 1 ? (
              t('pro.subscription.cancelModal.next')
            ) : (
              t('pro.subscription.cancelModal.confirm')
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
