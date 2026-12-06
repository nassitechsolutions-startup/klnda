import { useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { SessionContext } from '@/providers/SessionContext'

/**
 * Shown while the session (or a page's first data) is on its way. On a slow mobile connection
 * that can take several seconds; a blank white page in the meantime reads as "broken", so the
 * logo and a spinner say that something is happening.
 */
//
// When the session could not be checked at all (no answer after several attempts), it says so and
// offers to try again, rather than treating the person as signed out.
export function PageLoading({ sessionAware = true }: { sessionAware?: boolean }) {
  const { t } = useTranslation()
  const session = useContext(SessionContext)
  if (sessionAware && session?.unreachable) {
    return (
      <div role="alert" className="grid min-h-screen place-items-center bg-surface-page px-6 text-center">
        <div className="flex max-w-sm flex-col items-center gap-4">
          <Logo size={34} withWordmark={false} />
          <p className="font-display text-h3 font-semibold text-ink-strong">{t('nav.unreachableTitle')}</p>
          <p className="text-body-sm text-ink-muted">{t('nav.unreachableBody')}</p>
          <Button onClick={() => void session.retry?.()}>{t('nav.retry')}</Button>
        </div>
      </div>
    )
  }
  return (
    <div role="status" aria-live="polite" className="grid min-h-screen place-items-center bg-surface-page px-6">
      <div className="flex flex-col items-center gap-4">
        <Logo size={34} withWordmark={false} />
        <span className="animate-spin-slow size-6 rounded-full border-2 border-border-subtle border-t-rose-500" aria-hidden="true" />
        <span className="text-body-sm text-ink-muted">{t('nav.loading')}</span>
      </div>
    </div>
  )
}

/** The same signal inside a page, for a section whose data is still on its way. */
export function SectionLoading({ className }: { className?: string }) {
  const { t } = useTranslation()
  return (
    <div role="status" aria-live="polite" className={cn('flex items-center justify-center gap-2.5 py-10 text-body-sm text-ink-muted', className)}>
      <span className="animate-spin-slow size-4 rounded-full border-2 border-border-subtle border-t-rose-500" aria-hidden="true" />
      {t('nav.loading')}
    </div>
  )
}

/** A section that could not load, with a way to try again rather than a dead end. */
export function SectionError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <div role="alert" className="flex flex-col items-center gap-3 py-10 text-center">
      <p className="text-body-sm text-status-danger-fg">{message}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        {t('nav.retry')}
      </Button>
    </div>
  )
}
