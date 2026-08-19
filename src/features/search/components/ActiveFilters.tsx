import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'

export interface ActiveChip {
  key: string
  label: string
  onRemove: () => void
}

export function ActiveFilters({ chips, onClearAll }: { chips: ActiveChip[]; onClearAll: () => void }) {
  const { t } = useTranslation()
  if (chips.length === 0) return null

  return (
    <div className="flex flex-wrap items-center gap-2 pt-3">
      <span className="font-mono text-overline text-ink-muted uppercase">{t('search.activeFilters')}</span>
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          onClick={chip.onRemove}
          aria-label={t('search.removeFilter', { label: chip.label })}
          className="flex items-center gap-1.5 rounded-pill border border-rose-500 bg-surface-brand-soft py-1.5 pr-2.5 pl-3 text-body-sm font-semibold text-rose-500"
        >
          {chip.label}
          <Icon name="x" size={14} className="opacity-80" />
        </button>
      ))}
      <button type="button" onClick={onClearAll} className="text-body-sm font-semibold text-ink-muted underline">
        {t('search.clearAll')}
      </button>
    </div>
  )
}
