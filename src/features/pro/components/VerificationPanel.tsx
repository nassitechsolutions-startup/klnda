import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { formatDate } from '@/lib/formatting'
import { cn } from '@/lib/utils'
import type { ProVerification } from '../lib/proApi'
import { verificationStateView } from '../lib/verificationStatus'

interface VerificationPanelProps {
  verification: ProVerification
  onResubmit: () => Promise<void>
}

/**
 * Espace pro › Profil › Statut de vérification (klnda-spec.md §9.3).
 *
 * The per-state message and the set of actions both come from the table in that section, not
 * from the mockup, which draws every button on every state because it is one static screen with
 * a state switcher. See lib/verificationStatus.ts for why that difference matters.
 */
export function VerificationPanel({ verification, onResubmit }: VerificationPanelProps) {
  const { t, i18n } = useTranslation()
  const [resubmitting, setResubmitting] = useState(false)
  const [documentsOpen, setDocumentsOpen] = useState(false)

  const view = verificationStateView(verification.status)
  const statusKey = verification.status.toLowerCase()

  async function handleResubmit() {
    setResubmitting(true)
    try {
      await onResubmit()
    } finally {
      setResubmitting(false)
    }
  }

  return (
    <section className="mt-3 rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
      <h2 className="font-mono text-overline font-medium uppercase text-rose-500">{t('pro.profile.verification.title')}</h2>

      <div className="mt-4 flex flex-col gap-3.5 sm:flex-row sm:items-start">
        <span className={cn('grid size-11 shrink-0 place-items-center rounded-md', view.iconClassName)}>
          <Icon name={view.icon} size={19} aria-hidden="true" />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className={cn('rounded-pill px-2.5 py-1 text-caption font-semibold', view.badgeClassName)}>
              {t(`pro.profile.verification.states.${statusKey}.label`)}
            </span>
            {/* The API sends an ISO instant; shown as a date in the platform's time zone. */}
            {verification.statusDate && <span className="text-caption text-ink-muted">{formatDate(verification.statusDate, i18n.language)}</span>}
          </div>

          <p className="mt-2.5 max-w-[64ch] text-body-sm text-ink-muted">
            {t(`pro.profile.verification.states.${statusKey}.body`)}
          </p>

          {view.showsReason && verification.reason && (
            <div className="mt-3.5 flex items-start gap-2.5 rounded-md border border-status-danger-fg/30 bg-status-danger-bg px-3.5 py-3">
              <Icon name="alert-circle" size={15} className="mt-0.5 shrink-0 text-status-danger-fg" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-caption font-semibold text-status-danger-fg">
                  {t('pro.profile.verification.reasonLabel')}
                </span>
                <span className="mt-0.5 block text-body-sm text-ink-strong">{verification.reason}</span>
              </span>
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2.5">
            {view.canResubmit && (
              <Button onClick={handleResubmit} disabled={resubmitting}>
                <Icon name="rotate-cw" size={16} aria-hidden="true" />
                {resubmitting ? t('pro.profile.verification.resubmitting') : t('pro.profile.verification.resubmit')}
              </Button>
            )}
            {view.canViewDocuments && verification.documents.length > 0 && (
              <Button variant="outline" onClick={() => setDocumentsOpen((open) => !open)} aria-expanded={documentsOpen}>
                <Icon name="paperclip" size={16} aria-hidden="true" />
                {t('pro.profile.verification.documents')}
              </Button>
            )}
            {view.canContactSupport && (
              <Button variant="outline" asChild>
                <Link to="/contact">
                  <Icon name="life-buoy" size={16} aria-hidden="true" />
                  {t('pro.profile.verification.support')}
                </Link>
              </Button>
            )}
          </div>

          {documentsOpen && (
            <ul className="mt-3 flex flex-col gap-2">
              {verification.documents.map((document) => (
                <li key={document.kind}>
                  {/*
                    The href is a short-lived signed URL (§9.4). It opens in a new tab with
                    noreferrer so the storage URL never leaks through a Referer header.
                  */}
                  <a
                    href={document.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2.5 rounded-md border border-border-subtle px-3.5 py-2.5 text-body-sm text-ink-strong transition-colors hover:border-rose-500"
                  >
                    <Icon name="file-text" size={15} className="shrink-0 text-ink-subtle" aria-hidden="true" />
                    <span className="font-semibold">{document.kind}</span>
                    <span className="min-w-0 truncate text-ink-muted">{document.filename}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}
