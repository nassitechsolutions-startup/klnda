import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { cn } from '@/lib/utils'
import { CATEGORY_OPTIONS, type CategoryOption } from '../data'
import { type AvailabilityFilter, type SortKey } from '../lib/filters'

function chipClasses(active: boolean) {
  return cn(
    'flex shrink-0 items-center gap-1.5 rounded-pill border px-3.5 py-2 text-body-sm font-semibold whitespace-nowrap transition-colors',
    active ? 'border-rose-500 bg-surface-brand-soft text-rose-500' : 'border-border-subtle bg-surface-card text-ink-strong',
  )
}

export function FilterBar({
  category,
  availability,
  sort,
  onCategoryChange,
  onAvailabilityChange,
  onSortChange,
}: {
  category: string
  availability: AvailabilityFilter
  sort: SortKey
  onCategoryChange: (key: CategoryOption['key']) => void
  onAvailabilityChange: (key: AvailabilityFilter) => void
  onSortChange: (key: SortKey) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language === 'en' ? 'en' : 'fr'
  const availabilityOptions: { key: AvailabilityFilter; label: string }[] = [
    { key: 'any', label: t('search.availability.any') },
    { key: 'today', label: t('search.availability.today') },
    { key: 'week', label: t('search.availability.week') },
  ]
  const sortOptions: { key: SortKey; label: string }[] = [
    { key: 'prox', label: t('search.sort.prox') },
    { key: 'rel', label: t('search.sort.rel') },
    { key: 'az', label: t('search.sort.az') },
  ]

  return (
    <div className="flex items-center gap-2.5 overflow-x-auto">
      {CATEGORY_OPTIONS.map((option) => (
        <button
          key={option.key}
          type="button"
          onClick={() => onCategoryChange(option.key)}
          className={chipClasses(category === option.key)}
        >
          <Icon name={option.icon} size={15} />
          {locale === 'en' ? option.labelEn : option.labelFr}
        </button>
      ))}
      <span className="h-5.5 w-px shrink-0 bg-border-subtle" />
      {availabilityOptions.map((option) => (
        <button
          key={option.key}
          type="button"
          onClick={() => onAvailabilityChange(option.key)}
          className={chipClasses(availability === option.key)}
        >
          {option.label}
        </button>
      ))}
      <span className="flex-1" />
      <span className="flex shrink-0 items-center gap-2 rounded-md border border-border-subtle bg-surface-card px-3">
        <span className="font-mono text-overline text-ink-muted uppercase">{t('search.sort.label')}</span>
        <select
          value={sort}
          onChange={(e) => onSortChange(e.target.value as SortKey)}
          className="cursor-pointer border-none bg-transparent py-2.5 text-body-sm font-semibold text-ink-strong outline-none"
        >
          {sortOptions.map((option) => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </select>
      </span>
    </div>
  )
}
