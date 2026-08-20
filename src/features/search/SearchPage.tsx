import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { cn } from '@/lib/utils'
import { ActiveFilters, type ActiveChip } from './components/ActiveFilters'
import { EmptyState } from './components/EmptyState'
import { FilterBar } from './components/FilterBar'
import { ResultCard } from './components/ResultCard'
import { ResultsSkeleton } from './components/ResultsSkeleton'
import { SearchHeader } from './components/SearchHeader'
import { SearchMap } from './components/SearchMap'
import { CATEGORY_OPTIONS, getSearchBusinesses, type CategoryOption } from './data'
import { filterBusinesses, sortBusinesses, type AvailabilityFilter, type SortKey } from './lib/filters'
import { formatNextSlot, formatNextSlotShort } from './lib/slots'

const INITIAL_SHOWN = 5
const LOAD_MORE_BATCH = 3
const SEARCH_DELAY_MS = 600
const LOAD_MORE_DELAY_MS = 500

// The landing page's category cards only cover 4 of its 9 categories in the search filter set
// (Coiffure/Beauté/Ongles/Barbier, per the Search mockup) — a category link outside that set
// (e.g. "Tresses") falls back to a free-text query instead of silently matching nothing.
function resolveCategoryFromParam(param: string | null): CategoryOption['key'] {
  if (!param) return 'all'
  const match = CATEGORY_OPTIONS.find((c) => c.labelFr === param || c.labelEn === param || c.key === param)
  return match?.key ?? 'all'
}

export function SearchPage() {
  const { t, i18n } = useTranslation()
  const locale = i18n.language === 'en' ? 'en' : 'fr'
  const today = useMemo(() => new Date(), [])
  const allBusinesses = useMemo(() => getSearchBusinesses(today), [today])
  const [searchParams] = useSearchParams()
  const categoryParam = searchParams.get('categorie')
  const businessParam = searchParams.get('entreprise')
  // "q"/"city" match the GET /api/search query params from klnda-spec.md §11.2 — what the
  // landing page's own hero search bar sends (Categories.tsx/PopularBusinesses.tsx send
  // "categorie"/"entreprise" instead, kept separate since they carry different semantics).
  const qParam = searchParams.get('q')
  const cityParam = searchParams.get('city')
  const initialCategory = useMemo(() => resolveCategoryFromParam(categoryParam), [categoryParam])

  const [query, setQuery] = useState(
    () => qParam ?? businessParam ?? (initialCategory === 'all' ? (categoryParam ?? '') : ''),
  )
  const [city, setCity] = useState(() => cityParam ?? 'Douala')
  const [widened, setWidened] = useState(false)
  const [category, setCategory] = useState<CategoryOption['key']>(initialCategory)
  const [availability, setAvailability] = useState<AvailabilityFilter>('any')
  const [sort, setSort] = useState<SortKey>('prox')
  const [searching, setSearching] = useState(false)
  const [shown, setShown] = useState(INITIAL_SHOWN)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [zoomLevel, setZoomLevel] = useState(0)
  const [mobileTab, setMobileTab] = useState<'list' | 'map'>('list')

  const searchTimeout = useRef<ReturnType<typeof setTimeout>>(undefined)
  const loadMoreTimeout = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(
    () => () => {
      clearTimeout(searchTimeout.current)
      clearTimeout(loadMoreTimeout.current)
    },
    [],
  )

  const filtered = useMemo(
    () => sortBusinesses(filterBusinesses(allBusinesses, { query, category, availability }, today), sort),
    [allBusinesses, query, category, availability, sort, today],
  )
  const visible = filtered.slice(0, shown)
  const isEmpty = !searching && filtered.length === 0
  const isResults = !searching && filtered.length > 0
  const areaCount = new Set(allBusinesses.map((b) => b.area)).size

  function runSearch() {
    setSearching(true)
    setShown(INITIAL_SHOWN)
    clearTimeout(searchTimeout.current)
    searchTimeout.current = setTimeout(() => setSearching(false), SEARCH_DELAY_MS)
  }

  function handleClearFilters() {
    setCategory('all')
    setAvailability('any')
    setQuery('')
    setShown(INITIAL_SHOWN)
  }

  function handleWiden() {
    setCategory('all')
    setAvailability('any')
    setQuery('')
    setWidened(true)
    setShown(INITIAL_SHOWN)
  }

  function handleCityChange(value: string) {
    setCity(value)
    setWidened(false)
  }

  const displayCity = widened ? t('search.wholeCameroon') : city

  function handleLoadMore() {
    setLoadingMore(true)
    clearTimeout(loadMoreTimeout.current)
    loadMoreTimeout.current = setTimeout(() => {
      setShown((prev) => prev + LOAD_MORE_BATCH)
      setLoadingMore(false)
    }, LOAD_MORE_DELAY_MS)
  }

  const activeChips: ActiveChip[] = []
  if (category !== 'all') {
    const option = CATEGORY_OPTIONS.find((c) => c.key === category)
    activeChips.push({
      key: 'category',
      label: option ? (locale === 'en' ? option.labelEn : option.labelFr) : category,
      onRemove: () => setCategory('all'),
    })
  }
  if (availability !== 'any') {
    activeChips.push({
      key: 'availability',
      label: t(`search.availability.${availability}`),
      onRemove: () => setAvailability('any'),
    })
  }
  if (query.trim()) {
    activeChips.push({ key: 'query', label: `« ${query.trim()} »`, onRemove: () => setQuery('') })
  }

  const mapCaption = widened
    ? t('search.map.captionWide', { city: displayCity, count: allBusinesses.length })
    : t('search.map.captionArea', { city: displayCity, count: areaCount })

  return (
    <div className="flex min-h-screen flex-col bg-surface-page">
      <SearchHeader
        query={query}
        city={displayCity}
        loading={searching}
        onQueryChange={setQuery}
        onCityChange={handleCityChange}
        onSubmit={runSearch}
      />

      <div className="mx-auto w-full max-w-(--container-max) px-6 pt-3 pb-3.5">
        <FilterBar
          category={category}
          availability={availability}
          sort={sort}
          onCategoryChange={(key) => {
            setCategory(key)
            setShown(INITIAL_SHOWN)
          }}
          onAvailabilityChange={(key) => {
            setAvailability(key)
            setShown(INITIAL_SHOWN)
          }}
          onSortChange={setSort}
        />
        <ActiveFilters chips={activeChips} onClearAll={handleClearFilters} />

        <div className="mt-3.5 flex gap-2 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileTab('list')}
            className={cn(
              'flex flex-1 items-center justify-center gap-2 rounded-md border py-2.5 text-body-sm font-semibold',
              mobileTab === 'list' ? 'border-rose-500 bg-surface-brand-soft text-rose-500' : 'border-border-subtle text-ink-strong',
            )}
          >
            <Icon name="list" size={16} />
            {t('search.listTab')}
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('map')}
            className={cn(
              'flex flex-1 items-center justify-center gap-2 rounded-md border py-2.5 text-body-sm font-semibold',
              mobileTab === 'map' ? 'border-rose-500 bg-surface-brand-soft text-rose-500' : 'border-border-subtle text-ink-strong',
            )}
          >
            <Icon name="map" size={16} />
            {t('search.mapTab')}
          </button>
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-(--container-max) flex-1 items-start gap-6 px-6 pb-10">
        <div className={cn('min-w-0 flex-1 flex-col gap-3.5', mobileTab === 'list' ? 'flex' : 'hidden', 'lg:flex')}>
          {isResults && (
            <div className="flex items-baseline justify-between">
              <div className="font-display text-h4 font-semibold text-ink-strong">
                {t('search.results.count', { count: filtered.length })}
              </div>
              <div className="text-body-sm text-ink-muted">
                {t('search.near')} {displayCity}
              </div>
            </div>
          )}

          {searching && <ResultsSkeleton />}
          {isEmpty && <EmptyState onClearFilters={handleClearFilters} onWiden={handleWiden} />}
          {isResults && (
            <>
              {visible.map((business) => (
                <ResultCard
                  key={business.id}
                  business={business}
                  nextSlotLabel={formatNextSlot(business.nextSlot, today, locale, {
                    today: t('search.today'),
                    tomorrow: t('search.tomorrow'),
                  })}
                  hovered={hoveredId === business.id}
                  onHoverStart={() => setHoveredId(business.id)}
                  onHoverEnd={() => setHoveredId(null)}
                />
              ))}
              <div className="flex items-center justify-center gap-3.5 py-2">
                {shown < filtered.length && (
                  <button
                    type="button"
                    onClick={handleLoadMore}
                    className="flex h-12 items-center gap-2.5 rounded-md border border-border-subtle bg-surface-card px-6 text-body font-semibold text-ink-strong hover:border-rose-500"
                  >
                    {loadingMore && (
                      <span className="animate-spin-slow size-3.75 rounded-full border-2 border-border-subtle border-t-rose-500" />
                    )}
                    {t('search.results.loadMore')}
                  </button>
                )}
                {shown >= filtered.length && filtered.length > 0 && (
                  <span className="font-mono text-overline text-ink-muted uppercase">{t('search.results.endOfList')}</span>
                )}
              </div>
            </>
          )}
        </div>

        <SearchMap
          className={cn('h-130 w-full shrink-0 lg:sticky lg:top-52 lg:h-165 lg:w-140', mobileTab === 'map' ? 'block' : 'hidden', 'lg:block')}
          businesses={isResults ? filtered : []}
          formatSlotShort={(business) => formatNextSlotShort(business.nextSlot, today, locale, t('search.tomorrow'))}
          hoveredId={hoveredId}
          onHoverStart={setHoveredId}
          onHoverEnd={() => setHoveredId(null)}
          loading={searching}
          zoomLevel={zoomLevel}
          onZoomIn={() => setZoomLevel((z) => Math.min(2, z + 1))}
          onZoomOut={() => setZoomLevel((z) => Math.max(0, z - 1))}
          caption={mapCaption}
        />
      </div>
    </div>
  )
}
