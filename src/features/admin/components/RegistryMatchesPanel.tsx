import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { cn } from '@/lib/utils'
import type { AdminRegistryMatch } from '../lib/adminBusinessesApi'

/**
 * The other businesses that declared the same RCCM or NIU (spec §9.4, §9.6).
 *
 * Red when one of them is banned or suspended: the case of a business coming back under a new
 * account. Neutral otherwise, since a second outlet of the same company legitimately shares its
 * numbers (§2). The admin decides; nothing here blocks a validation.
 */
export function RegistryMatchesPanel({ matches }: { matches: AdminRegistryMatch[] }) {
  const { t } = useTranslation()
  if (matches.length === 0) return null
  const alert = matches.some((m) => m.alert)

  return (
    <div
      role={alert ? 'alert' : 'status'}
      className={cn(
        'mt-4 rounded-xl border p-3.5 text-body-sm',
        alert ? 'border-status-danger-fg bg-status-danger-bg' : 'border-border-subtle bg-surface-sunken',
      )}
    >
      <div className="flex items-start gap-2.5">
        <Icon name={alert ? 'shield-alert' : 'info'} size={16} className={cn('mt-0.5 shrink-0', alert ? 'text-status-danger-fg' : 'text-ink-muted')} />
        <div className="min-w-0">
          <b className="text-ink-strong">{t(alert ? 'admin.businesses.registry.alertTitle' : 'admin.businesses.registry.infoTitle')}</b>
          <p className="mt-0.5 text-ink-muted">{t(alert ? 'admin.businesses.registry.alertBody' : 'admin.businesses.registry.infoBody')}</p>
          <ul className="mt-2.5 flex flex-col gap-1.5">
            {matches.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Link to={`/admin/entreprises/${m.id}`} className="font-semibold text-rose-500 hover:underline">
                  {m.legalName}
                </Link>
                <span className="font-mono text-caption text-ink-muted">{m.publicRef}</span>
                <span className={cn('rounded-pill px-2 py-0.5 text-caption font-semibold', m.alert ? 'bg-status-danger-fg text-white' : 'bg-surface-card text-ink-muted')}>
                  {t(`admin.businesses.statusLabels.${m.kycStatus}`)}
                </span>
                <span className="text-caption text-ink-muted">{t('admin.businesses.registry.shared', { numbers: m.shared.join(' + ') })}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
