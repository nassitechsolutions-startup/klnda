import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import type { AccountType } from '../lib/adminAccountsApi'

// spec §9.6: irreversible — confirmation by typing BANNIR/BAN. Same philosophy as the pro side's
// RESILIER confirmation (see CancelSubscriptionModal): the typed word is a client-side speed
// bump, not a security control — the actual authorization is the admin session on the endpoint
// this calls, which is why nothing here is re-validated server-side.
export function BanConfirmModal({
  open,
  accountType,
  submitting,
  onOpenChange,
  onConfirm,
}: {
  open: boolean
  accountType: AccountType
  submitting: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  const [word, setWord] = useState('')
  const [wordError, setWordError] = useState(false)

  useEffect(() => {
    if (open) {
      setWord('')
      setWordError(false)
    }
  }, [open])

  const effects = t(`admin.moderation.banModal.${accountType === 'business' ? 'effectsBusiness' : 'effectsClient'}`, {
    returnObjects: true,
  }) as string[]
  const expectedWord = t('admin.moderation.banModal.word')

  function handleConfirm() {
    if (word.trim().toUpperCase() !== expectedWord) {
      setWordError(true)
      return
    }
    onConfirm()
  }

  const consequenceIcons: IconName[] = accountType === 'business' ? ['calendar-x', 'search-x', 'credit-card'] : ['calendar-x', 'trash-2']

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <div className="flex items-start gap-3.5">
          <span className="grid size-10.5 shrink-0 place-items-center rounded-xl bg-status-danger-bg text-status-danger-fg">
            <Icon name="ban" size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle>{t('admin.moderation.banModal.title')}</DialogTitle>
            <DialogDescription>{t('admin.moderation.banModal.warn')}</DialogDescription>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          {effects.map((effect, i) => (
            <div key={effect} className="flex items-start gap-2.5 rounded-md border border-border-subtle bg-surface-sunken px-3.5 py-3">
              <Icon name={consequenceIcons[i] ?? 'alert-triangle'} size={16} className="mt-0.5 shrink-0 text-status-danger-fg" />
              <span className="text-body-sm text-ink-strong">{effect}</span>
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="ban-word" className="text-body-sm font-semibold text-ink-strong">
            {t('admin.moderation.banModal.typeLabel')}
          </label>
          <div className={wordError ? 'rounded-md border border-status-danger-fg bg-surface-card px-3.5' : 'rounded-md border border-border bg-surface-card px-3.5'}>
            <input
              id="ban-word"
              value={word}
              onChange={(e) => {
                setWord(e.target.value)
                setWordError(false)
              }}
              placeholder={expectedWord}
              className="h-11 w-full border-0 bg-transparent font-mono text-body font-semibold tracking-wider text-ink-strong uppercase outline-none placeholder:font-normal placeholder:text-ink-subtle placeholder:normal-case"
            />
          </div>
          {wordError && <span className="text-caption text-status-danger-fg">{t('admin.moderation.banModal.wordError')}</span>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('admin.moderation.banModal.cancel')}
          </Button>
          <Button onClick={handleConfirm} disabled={submitting} className="bg-status-danger-fg shadow-none hover:shadow-none">
            {submitting ? <Icon name="rotate-cw" size={16} className="animate-spin-slow" /> : t('admin.moderation.banModal.cta')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
