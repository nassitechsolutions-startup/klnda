import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { categoryIcon, categoryLabel, getCategories, type BusinessCategory } from '@/lib/categoriesApi'
import { cn } from '@/lib/utils'
import { ActiveFilters, type ActiveChip } from './components/ActiveFilters'
import { EmptyState } from './components/EmptyState'
import { FilterBar } from './components/FilterBar'
import { ResultCard } from './components/ResultCard'
import { ResultsSkeleton } from './components/ResultsSkeleton'
import { SearchHeader } from './components/SearchHeader'
import { SearchMap } from './components/SearchMap'
import { type CategoryOption, type SearchBusiness } from './data'
import { type AvailabilityFilter, type SortKey } from './lib/filters'
import { fetchSearch } from './lib/searchApi'
import { formatNextSlot, formatNextSlotShort } from './lib/slots'

/** Typing in the search box should not fire a request per keystroke. */
const QUERY_DEBOUNCE_MS = 400

export function SearchPage() {
  const { t, i18n } = useTranslation()
  const locale = i18n.language === 'en' ? 'en' : 'fr'
  const today = useMemo(() => new Date(), [])
  const [searchParams] = useSearchParams()
  const categoryParam = searchParams.get('categorie')
  const businessParam = searchParams.get('entreprise')
  // "q"/"city" match the GET /api/search query params from klnda-spec.md §11.2 — what the
  // landing page's own hero search bar sends (Categories.tsx/PopularBusinesses.tsx send
  // "categorie"/"entreprise" instead, kept separate since they carry different semantics).
  const qParam = searchParams.get('q')
  const cityParam = searchParams.get('city')

  const [categories, setCategories] = useState<BusinessCategory[]>([])
  const [query, setQuery] = useState(() => qParam ?? businessParam ?? '')
  // The whole of Cameroon unless the visitor names a city (decision of 2026-12-08): klnda is not a
  // Douala service, and a visitor in Yaoundé or Bafoussam must not land on an empty Douala list.
  const [city, setCity] = useState(() => cityParam ?? '')
  const [widened, setWidened] = useState(false)
  const wholeCountry = widened || city.trim() === ''
  const [category, setCategory] = useState('all')
  const [availability, setAvailability] = useState<AvailabilityFilter>('any')
  const [sort, setSort] = useState<SortKey>('prox')
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [zoomLevel, setZoomLevel] = useState(0)
  const [mobileTab, setMobileTab] = useState<'list' | 'map'>('list')

  const [results, setResults] = useState<SearchBusiness[]>([])
  const [total, setTotal] = useState(0)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [searching, setSearching] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [failed, setFailed] = useState(false)

  // The category filter offers exactly the catalog the server will accept (§11.1). A link to a
  // category that is not in it — the landing page has editorial tiles that do not all map to a
  // row — falls back to a free-text query rather than silently matching nothing.
  const categoryOptions: CategoryOption[] = useMemo(
    () => [
      { key: 'all', label: t('search.categoryAll'), icon: 'layout-grid' },
      ...categories.map((c) => ({ key: c.slug, label: categoryLabel(c, locale), icon: categoryIcon(c) })),
    ],
    [categories, locale, t],
  )

  useEffect(() => {
    let active = true
    getCategories()
      .then((result) => {
        if (active) setCategories(result.categories)
      })
      // A failed catalog read leaves the category chips at "Tout" alone. The results themselves
      // come from a different call and are still perfectly usable without the filter.
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  // Resolved once the catalog is known, because matching a URL parameter against a category
  // requires the list of categories.
  const resolvedParamRef = useRef(false)
  useEffect(() => {
    if (resolvedParamRef.current || categories.length === 0 || !categoryParam) return
    resolvedParamRef.current = true
    const match = categories.find((c) => c.slug === categoryParam || c.nameFr === categoryParam || c.nameEn === categoryParam)
    if (match) setCategory(match.slug)
    else setQuery((current) => current || categoryParam)
  }, [categories, categoryParam])

  const runSearch = useCallback(
    async (opts: { cursor?: string } = {}) => {
      const loadingMoreNow = opts.cursor !== undefined
      if (loadingMoreNow) setLoadingMore(true)
      else setSearching(true)
      try {
        const page = await fetchSearch(
          {
            q: query,
            // No city, or "Élargir à tout le Cameroun" (§11.1): no city filter at all, rather than a
            // country name the server would look for in businesses.city.
            city: wholeCountry ? undefined : city.trim(),
            category,
            availability,
            sort,
            cursor: opts.cursor,
          },
          locale,
        )
        setTotal(page.total)
        setNextCursor(page.nextCursor)
        setResults((current) => (loadingMoreNow ? [...current, ...page.businesses] : page.businesses))
        setFailed(false)
      } catch {
        // An empty list with no explanation reads as "nothing matches", which is a different
        // thing from "we could not ask". The banner below says which.
        setFailed(true)
        if (!loadingMoreNow) {
          setResults([])
          setTotal(0)
          setNextCursor(null)
        }
      } finally {
        setSearching(false)
        setLoadingMore(false)
      }
    },
    [query, city, wholeCountry, category, availability, sort, locale],
  )

  // Debounced on the whole filter set, not just the text: changing a chip is one request too, and
  // a visitor flipping two chips quickly should not queue two searches whose answers race.
  useEffect(() => {
    const timeout = setTimeout(() => {
      void runSearch()
    }, QUERY_DEBOUNCE_MS)
    return () => clearTimeout(timeout)
  }, [runSearch])

  const isEmpty = !searching && !failed && results.length === 0
  const isResults = !searching && results.length > 0

  function handleClearFilters() {
    setCategory('all')
    setAvailability('any')
    setQuery('')
  }

  function handleWiden() {
    setCategory('all')
    setAvailability('any')
    setQuery('')
    setWidened(true)
  }

  function handleCityChange(value: string) {
    setCity(value)
    setWidened(false)
  }

  const displayCity = wholeCountry ? t('search.wholeCameroon') : city.trim()

  const activeChips: ActiveChip[] = []
  if (category !== 'all') {
    const option = categoryOptions.find((c) => c.key === category)
    activeChips.push({ key: 'category', label: option?.label ?? category, onRemove: () => setCategory('all') })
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

  // Counted over the results actually on screen. The server paginates, so this is "areas among
  // what you can see", which is what the caption claims.
  const areaCount = new Set(results.map((b) => b.area)).size
  const mapCaption = wholeCountry
    ? t('search.map.captionWide', { city: displayCity, count: total })
    : t('search.map.captionArea', { city: displayCity, count: areaCount })

  const slotLabels = { today: t('search.today'), tomorrow: t('search.tomorrow'), none: t('search.noSlot') }
  const shortSlotLabels = { tomorrow: t('search.tomorrow'), none: t('search.noSlotShort') }

  return (
    <div className="flex min-h-screen flex-col bg-surface-page">
      <SearchHeader
        query={query}
        city={widened ? '' : city}
        loading={searching}
        onQueryChange={setQuery}
        onCityChange={handleCityChange}
        onSubmit={() => void runSearch()}
      />

      <div className="mx-auto w-full max-w-(--container-max) px-6 pt-3 pb-3.5">
        <FilterBar
          categoryOptions={categoryOptions}
          category={category}
          availability={availability}
          sort={sort}
          onCategoryChange={setCategory}
          onAvailabilityChange={setAvailability}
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
              <div key={total} className="rise-in font-display text-h4 font-semibold text-ink-strong">
                {/* The server's own total, not the number of rows fetched so far. */}
                {t('search.results.count', { count: total })}
              </div>
              <div className="text-body-sm text-ink-muted">
                {t('search.near')} {displayCity}
              </div>
            </div>
          )}

          {failed && !searching && (
            <div role="alert" className="rounded-md border border-rose-300 bg-surface-brand-soft px-4 py-3 text-body-sm text-rose-600">
              {t('search.failed')}
            </div>
          )}

          {searching && <ResultsSkeleton />}
          {isEmpty && <EmptyState onClearFilters={handleClearFilters} onWiden={wholeCountry ? undefined : handleWiden} />}
          {isResults && (
            <>
              {results.map((business, index) => (
                // The results rise one after another as they arrive (styles/animations.css, off with
                // reduced motion). On a wrapper, so the animation does not override the card's own hover
                // lift; the delay stops growing after a few cards, so a page of results never waits.
                <div key={business.id} className="rise-in" style={{ '--rise-delay': `${Math.min(index, 6) * 60}ms` } as CSSProperties}>
                  <ResultCard
                    business={business}
                    nextSlotLabel={formatNextSlot(business.nextSlot, today, locale, slotLabels)}
                    hovered={hoveredId === business.id}
                    onHoverStart={() => setHoveredId(business.id)}
                    onHoverEnd={() => setHoveredId(null)}
                  />
                </div>
              ))}
              <div className="flex items-center justify-center gap-3.5 py-2">
                {/* The cursor is the server's answer about whether more exist — never a count
                    compared against a locally held length, which pagination makes wrong. */}
                {nextCursor !== null && (
                  <button
                    type="button"
                    onClick={() => void runSearch({ cursor: nextCursor })}
                    disabled={loadingMore}
                    className="flex h-12 items-center gap-2.5 rounded-md border border-border-subtle bg-surface-card px-6 text-body font-semibold text-ink-strong hover:border-rose-500"
                  >
                    {loadingMore && (
                      <span className="animate-spin-slow size-3.75 rounded-full border-2 border-border-subtle border-t-rose-500" />
                    )}
                    {t('search.results.loadMore')}
                  </button>
                )}
                {nextCursor === null && results.length > 0 && (
                  <span className="font-mono text-overline text-ink-muted uppercase">{t('search.results.endOfList')}</span>
                )}
              </div>
            </>
          )}
        </div>

        <SearchMap
          className={cn('h-130 w-full shrink-0 lg:sticky lg:top-52 lg:h-165 lg:w-140', mobileTab === 'map' ? 'block' : 'hidden', 'lg:block')}
          businesses={isResults ? results : []}
          formatSlotShort={(business) => formatNextSlotShort(business.nextSlot, today, locale, shortSlotLabels)}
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
