import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'

/** `onWiden` absent: the search already covers the whole country, so there is nothing to widen. */
export function EmptyState({ onClearFilters, onWiden }: { onClearFilters: () => void; onWiden?: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-center gap-3.5 rounded-2xl border border-dashed border-border bg-surface-card px-7 py-12 text-center">
      <span className="grid size-14 place-items-center rounded-full bg-surface-brand-soft text-rose-500">
        <Icon name="search-x" size={24} />
      </span>
      <h2 className="font-display text-h3 text-ink-strong">{t('search.empty.title')}</h2>
      <p className="max-w-100 text-body-sm text-ink-muted">{t('search.empty.body')}</p>
      <div className="mt-1 flex flex-wrap justify-center gap-2.5">
        <Button variant="outline" onClick={onClearFilters}>
          {t('search.empty.clearFilters')}
        </Button>
        {onWiden && <Button onClick={onWiden}>{t('search.empty.widen')}</Button>}
      </div>
    </div>
  )
}
