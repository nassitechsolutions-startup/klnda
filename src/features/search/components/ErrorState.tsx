import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'

export function ErrorState({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-center gap-3.5 rounded-2xl border border-status-danger-fg/40 bg-status-danger-bg px-7 py-10 text-center">
      <span className="grid size-13 place-items-center rounded-full bg-surface-card text-status-danger-fg">
        <Icon name="wifi-off" size={22} />
      </span>
      <h2 className="font-display text-h3 text-ink-strong">{t('search.error.title')}</h2>
      <p className="max-w-95 text-body-sm text-ink-muted">{t('search.error.body')}</p>
      <Button onClick={onRetry}>
        <Icon name="rotate-cw" size={16} />
        {t('search.error.retry')}
      </Button>
    </div>
  )
}
