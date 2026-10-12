import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { SystemMessageLayout } from './SystemMessageLayout'

/**
 * Generic 404 (klnda-spec.md §13.4). Distinct from the "business not found" state of the public
 * booking page, which keeps its own softer copy because the visitor followed a real booking link
 * that has since gone away.
 */
export function NotFoundPage() {
  const { t } = useTranslation()
  const { pathname } = useLocation()

  return (
    <SystemMessageLayout
      badge={t('system.notFound.badge')}
      title={t('system.notFound.title')}
      body={t('system.notFound.body')}
      display={
        <span className="mt-5 bg-gradient-brand bg-clip-text font-display text-[96px] leading-none tracking-[-.05em] text-transparent sm:text-[132px]">
          404
        </span>
      }
      // The path is echoed back so a mistyped or truncated link can be spotted, and so a support
      // message can quote something specific. It is rendered as text, never as a link.
      reference={t('system.notFound.reference', { path: pathname })}
      actions={
        <>
          <Link
            to="/"
            className="inline-flex items-center gap-2.5 rounded-lg bg-gradient-brand px-6.5 py-3.5 text-body font-semibold text-ink-on-brand shadow-brand transition-transform hover:scale-[1.02] active:scale-[.98]"
          >
            <Icon name="home" size={18} aria-hidden="true" />
            {t('system.home')}
          </Link>
          <Link
            to="/aide-entreprises"
            className="inline-flex items-center gap-2.5 rounded-lg border border-border bg-surface-card px-6 py-3.5 text-body font-semibold text-ink-strong transition-colors hover:border-border-brand"
          >
            <Icon name="life-buoy" size={18} aria-hidden="true" />
            {t('system.help')}
          </Link>
        </>
      }
    />
  )
}
