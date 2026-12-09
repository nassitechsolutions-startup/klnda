import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { CountUp } from '../../../components/CountUp'
import { Icon } from '../../../components/Icon'
import { Marquee } from '../../../components/Marquee'
import { categoryIcon, categoryLabel, type BusinessCategory } from '@/lib/categoriesApi'
import { useImmersiveMotion, useScrollProgress } from '@/hooks/useScrollProgress'
import { categoryFallbackImage } from '../data'
import { ScrollHint } from '@/components/ScrollHint'

function CategoryCard({ category, locale, parallax = 0 }: { category: BusinessCategory; locale: 'fr' | 'en'; parallax?: number }) {
  const { t } = useTranslation()
  const label = categoryLabel(category, locale)
  // The photo an admin set, else the page's own photo for that kind of category, else the icon.
  const image = category.imageUrl ?? categoryFallbackImage(category.icon)
  const count = category.businessCount ?? 0

  return (
    <a
      href={`/recherche?categorie=${encodeURIComponent(category.slug)}`}
      className="group relative block h-72 w-56 shrink-0 overflow-hidden rounded-xl border-2 border-rose-200 shadow-sm transition-all duration-300 hover:-translate-y-1.5 hover:border-rose-500 hover:shadow-[0_24px_48px_-12px_rgba(255,61,119,0.45)]"
    >
      {image ? (
        <div
          className="absolute -inset-x-8 inset-y-0 bg-cover bg-center transition-transform duration-500 ease-out group-hover:scale-110"
          // The photo slides a little against the card: depth while the row travels (PinnedRow).
          style={{ backgroundImage: `url(${JSON.stringify(image)})`, translate: `${parallax * 32}px 0` }}
        />
      ) : (
        <div className="absolute inset-0 grid place-items-center bg-gradient-brand text-white/70">
          <Icon name={categoryIcon(category)} size={72} />
        </div>
      )}
      <div className="absolute inset-0 bg-linear-to-t from-black/80 via-black/20 to-black/10" />

      <span className="absolute right-4 top-4 grid size-11 place-items-center rounded-lg bg-white/90 text-rose-500 shadow-sm backdrop-blur-sm">
        <Icon name={categoryIcon(category)} size={22} />
      </span>

      <span className="absolute inset-x-0 bottom-0 flex flex-col gap-0.5 p-5">
        <span className="block text-h4 font-semibold text-white">{label}</span>
        {/* The real number a visitor would find. "0" reads as "nothing here", so it is left out. */}
        {count > 0 && (
          <span className="block font-mono text-body-sm text-white/80">
            <CountUp target={count} /> {t('landing.categories.businesses', { count })}
          </span>
        )}
      </span>
    </a>
  )
}

const DESKTOP = '(min-width: 1024px) and (pointer: fine)'

function useIsDesktop(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia?.(DESKTOP)
      query?.addEventListener('change', onChange)
      return () => query?.removeEventListener('change', onChange)
    },
    () => window.matchMedia?.(DESKTOP).matches ?? false,
    () => false,
  )
}

function Heading() {
  const { t } = useTranslation()
  return (
    <div className="mx-auto w-full max-w-(--container-max) px-6">
      <p className="font-mono text-overline font-medium uppercase tracking-[.12em] text-rose-500">{t('landing.categories.overline')}</p>
      <h2 className="mt-3 text-h1 font-display font-semibold tracking-[-.03em] text-ink-strong">{t('landing.categories.title')}</h2>
    </div>
  )
}

/**
 * On a computer: the section stays in place while the page scrolls down, and the row of cards
 * travels sideways the length of the scroll, each photo sliding a little against its card for
 * depth. The section is exactly as tall as the sideways travel needs.
 */
function PinnedRow({ categories, locale }: { categories: BusinessCategory[]; locale: 'fr' | 'en' }) {
  const track = useRef<HTMLDivElement>(null)
  const [travel, setTravel] = useState(0)
  const { ref, progress } = useScrollProgress<HTMLElement>({ pinned: true })

  useEffect(() => {
    const el = track.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => setTravel(Math.max(0, el.scrollWidth - (el.parentElement?.clientWidth ?? 0)))
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
    return () => observer.disconnect()
  }, [categories.length])

  return (
    <section ref={ref} className="relative" style={{ height: `calc(100svh + ${travel}px)` }}>
      <div className="sticky top-0 flex h-dvh flex-col justify-center overflow-hidden">
        <Heading />
        <div className="mx-auto mt-8 w-full max-w-(--container-max) px-6">
          <div ref={track} className="flex w-max gap-5 will-change-transform" style={{ transform: `translate3d(${-progress * travel}px, 0, 0)` }}>
            {categories.map((category, i) => (
              <CategoryCard key={category.id} category={category} locale={locale} parallax={(progress - i / Math.max(1, categories.length - 1)) * -1} />
            ))}
          </div>
          <div className="mt-6 flex items-center gap-4">
            <div className="h-1 w-48 overflow-hidden rounded-full bg-border-subtle" aria-hidden="true">
              <div className="h-full rounded-full bg-gradient-brand" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            <ScrollHint visible={progress < 0.05} tone="dark" />
          </div>
        </div>
      </div>
    </section>
  )
}

export function Categories({ categories }: { categories: BusinessCategory[] }) {
  const { i18n } = useTranslation()
  const locale = i18n.language === 'en' ? 'en' : 'fr'
  const immersive = useImmersiveMotion()
  const desktop = useIsDesktop()

  // Nothing yet (loading, or the API unreachable): no heading over an empty strip.
  if (categories.length === 0) return null

  // Phones keep the strip they swipe by hand (asked for on 2026-12-08); computers get the pinned row.
  if (immersive && desktop) return <PinnedRow categories={categories} locale={locale} />

  return (
    <section className="py-14 sm:py-22">
      <Heading />

      <div className="mx-auto mt-8 max-w-(--container-max) px-6">
        <Marquee durationSeconds={32}>
          {categories.map((category) => (
            <CategoryCard key={category.id} category={category} locale={locale} />
          ))}
        </Marquee>
      </div>
    </section>
  )
}
