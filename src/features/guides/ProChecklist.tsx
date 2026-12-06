import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import * as proApi from '@/features/pro/lib/proApi'
import { cn } from '@/lib/utils'
import { checklistSteps, type ChecklistInput, type ChecklistStep } from './lib/checklist'
import type { GuideKey, GuideStatus, GuideStatuses } from './lib/guidesApi'

interface ProChecklistProps {
  guides: GuideStatuses | null
  mark: (key: GuideKey, status: GuideStatus) => void
  /** Called once the account has been read, or could not be: the tour waits for it to point here. */
  onSettled?: () => void
}

type AccountState = Omit<ChecklistInput, 'guides'>

/**
 * "Bien démarrer": the steps that make a business space ready for its first bookings, with how far
 * along the owner is. It disappears once every step is done, or when the owner hides it.
 *
 * It reads the account through the same endpoints as the rest of the space. If any of them fails,
 * the card simply does not show: a missing checklist must never block the overview it sits on.
 */
export function ProChecklist({ guides, mark, onSettled }: ProChecklistProps) {
  const { t } = useTranslation()
  const [account, setAccount] = useState<AccountState | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([proApi.getVerification(), proApi.getProfile(), proApi.getServices(), proApi.getSubscription()])
      .then(([verification, profile, services, subscription]) => {
        if (!cancelled) setAccount({ verification, profile, services: services.services, subscription })
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) onSettled?.()
      })
    return () => {
      cancelled = true
    }
    // Read once: the account is re-read the next time the overview is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!account || !guides || guides['pro-checklist'] === 'dismissed') return null

  const steps = checklistSteps({ ...account, guides })
  const doneCount = steps.filter((s) => s.done).length
  if (doneCount === steps.length) return null

  const percent = Math.round((doneCount / steps.length) * 100)

  return (
    <section data-tour="pro-checklist" aria-labelledby="pro-checklist-title" className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="pro-checklist-title" className="font-display text-h3 font-semibold tracking-[-.02em] text-ink-strong">
            {t('guides.checklist.title')}
          </h2>
          <p className="mt-1 text-body-sm text-ink-muted">{t('guides.checklist.progress', { count: doneCount, total: steps.length })}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => mark('pro-checklist', 'dismissed')}>
          {t('guides.checklist.hide')}
        </Button>
      </div>

      <div
        className="mt-3.5 h-2 overflow-hidden rounded-pill bg-surface-sunken"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={t('guides.checklist.progressLabel')}
      >
        <div className="h-full rounded-pill bg-gradient-brand" style={{ width: `${percent}%` }} />
      </div>

      <ol className="mt-4 flex flex-col gap-2">
        {steps.map((step) => (
          <ChecklistRow key={step.id} step={step} onHoursOk={() => mark('pro-hours-reviewed', 'done')} />
        ))}
      </ol>
    </section>
  )
}

function ChecklistRow({ step, onHoursOk }: { step: ChecklistStep; onHoursOk: () => void }) {
  const { t } = useTranslation()
  return (
    <li className={cn('flex flex-wrap items-center gap-3 rounded-xl border px-3.5 py-3', step.done ? 'border-transparent bg-surface-sunken' : 'border-border-subtle')}>
      <span
        className={cn(
          'grid size-7 shrink-0 place-items-center rounded-pill',
          step.done ? 'bg-gradient-brand text-white' : 'border border-border-subtle text-ink-subtle',
        )}
        aria-hidden="true"
      >
        {step.done && <Icon name="check" size={14} />}
      </span>
      {/* On a phone the text keeps the whole row and the buttons go underneath; beside it they
          squeezed it to one word per line. */}
      <span className="min-w-0 flex-1 basis-[calc(100%-2.5rem)] sm:basis-0">
        <span className={cn('block text-body-sm font-semibold', step.done ? 'text-ink-muted line-through' : 'text-ink-strong')}>
          {t(`guides.checklist.steps.${step.id}.title`)}
          <span className="sr-only">, {step.done ? t('guides.checklist.done') : t('guides.checklist.todo')}</span>
        </span>
        {!step.done && <span className="mt-0.5 block text-caption text-ink-muted">{t(`guides.checklist.steps.${step.id}.body`)}</span>}
      </span>
      {!step.done && (
        <span className="ml-10 flex flex-wrap gap-2 sm:ml-0">
          {step.id === 'hours' && (
            <Button variant="outline" size="sm" onClick={onHoursOk}>
              {t('guides.checklist.hoursOk')}
            </Button>
          )}
          <Button asChild size="sm">
            <Link to={step.to}>{t(`guides.checklist.steps.${step.id}.action`)}</Link>
          </Button>
        </span>
      )}
    </li>
  )
}
