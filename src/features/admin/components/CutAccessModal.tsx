import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'

// spec §10.5: "Couper l'accès → COUPE." Unlike reject/suspend (MotifModal), the reason here is
// optional — the moderation_log doc only lists reject/suspend/ban as reason-required actions.
export function CutAccessModal({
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

  useEffect(() => {
    if (open) setReason('')
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <div className="flex items-start gap-3.5">
          <span className="grid size-10.5 shrink-0 place-items-center rounded-xl bg-status-danger-bg text-status-danger-fg">
            <Icon name="credit-card" size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <DialogTitle>{t('admin.subscriptions.cutModal.title')}</DialogTitle>
            <DialogDescription>{t('admin.subscriptions.cutModal.sub')}</DialogDescription>
          </div>
        </div>

        <Field label={t('admin.subscriptions.cutModal.reasonLabel')} htmlFor="cut-reason">
          <Textarea id="cut-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('admin.subscriptions.cutModal.cancel')}
          </Button>
          <Button onClick={() => onSubmit(reason.trim())} disabled={submitting} className="bg-status-danger-fg shadow-none hover:shadow-none">
            {submitting ? <Icon name="rotate-cw" size={16} className="animate-spin-slow" /> : t('admin.subscriptions.cutModal.cta')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
