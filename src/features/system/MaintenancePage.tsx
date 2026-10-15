import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { SystemMessageLayout } from './SystemMessageLayout'

interface MaintenancePageProps {
  /** Admin-authored copy from `platform_settings.maintenance_message` (§13.3). */
  message?: string | null
  /** Free text such as "aujourd'hui 22:00" (§5.7). Hidden when the admin left it empty. */
  eta?: string | null
  contactEmail?: string | null
}

/**
 * Full-page maintenance notice (klnda-spec.md §13.4). Deliberately blocking: no navigation, no
 * form, no call to action. The only affordance is the contact address, because the one thing a
 * visitor can usefully do during maintenance is write in.
 *
 * `/admin` must never render this, or an admin could not turn maintenance back off — that
 * exemption lives in MaintenanceGate, not here.
 */
export function MaintenancePage({ message, eta, contactEmail }: MaintenancePageProps) {
  const { t } = useTranslation()

  return (
    <SystemMessageLayout
      badge={t('system.maintenance.badge')}
      title={t('system.maintenance.title')}
      body={message?.trim() ? message : t('system.maintenance.defaultMessage')}
      icon="wrench"
      meta={
        (eta ?? contactEmail) ? (
          <div className="mt-8.5 flex flex-wrap items-center justify-center gap-3.5 rounded-xl border border-border bg-surface-card px-5 py-3.5 font-mono text-caption font-medium text-ink-muted shadow-xs">
            {eta && (
              <span className="flex items-center gap-2">
                <Icon name="clock" size={14} aria-hidden="true" />
                {t('system.maintenance.etaLabel')} {eta}
              </span>
            )}
            {eta && contactEmail && <span className="h-3.5 w-px bg-border" aria-hidden="true" />}
            {contactEmail && <span>{contactEmail}</span>}
          </div>
        ) : null
      }
    />
  )
}
