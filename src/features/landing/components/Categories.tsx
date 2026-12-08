import { useTranslation } from 'react-i18next'
import { CountUp } from '../../../components/CountUp'
import { Icon } from '../../../components/Icon'
import { Marquee } from '../../../components/Marquee'
import { categoryIcon, categoryLabel, type BusinessCategory } from '@/lib/categoriesApi'
import { categoryFallbackImage } from '../data'

function CategoryCard({ category, locale }: { category: BusinessCategory; locale: 'fr' | 'en' }) {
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
          className="absolute inset-0 bg-cover bg-center transition-transform duration-500 ease-out group-hover:scale-110"
          style={{ backgroundImage: `url(${JSON.stringify(image)})` }}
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

export function Categories({ categories }: { categories: BusinessCategory[] }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language === 'en' ? 'en' : 'fr'

  // Nothing yet (loading, or the API unreachable): no heading over an empty strip.
  if (categories.length === 0) return null

  return (
    <section className="py-14 sm:py-22">
      <div className="mx-auto max-w-(--container-max) px-6">
        <p className="font-mono text-overline font-medium uppercase tracking-[.12em] text-rose-500">
          {t('landing.categories.overline')}
        </p>
        <h2 className="mt-3 text-h1 font-display font-semibold tracking-[-.03em] text-ink-strong">
          {t('landing.categories.title')}
        </h2>
      </div>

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
