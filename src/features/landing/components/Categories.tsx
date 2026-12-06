import { useTranslation } from 'react-i18next'
import { CountUp } from '../../../components/CountUp'
import { Icon, type IconName } from '../../../components/Icon'
import { Marquee } from '../../../components/Marquee'
import type { Category } from '../data'

function CategoryCard({ category }: { category: Category }) {
  return (
    <a
      href={`/recherche?categorie=${encodeURIComponent(category.label)}`}
      className="group relative block h-72 w-56 shrink-0 overflow-hidden rounded-xl border-2 border-rose-200 shadow-sm transition-all duration-300 hover:-translate-y-1.5 hover:border-rose-500 hover:shadow-[0_24px_48px_-12px_rgba(255,61,119,0.45)]"
    >
      <div
        className="absolute inset-0 bg-cover bg-center transition-transform duration-500 ease-out group-hover:scale-110"
        style={{ backgroundImage: `url(${category.image})` }}
      />
      <div className="absolute inset-0 bg-linear-to-t from-black/80 via-black/20 to-black/10" />

      <span className="absolute right-4 top-4 grid size-11 place-items-center rounded-lg bg-white/90 text-rose-500 shadow-sm backdrop-blur-sm">
        <Icon name={category.icon as IconName} size={22} />
      </span>

      <span className="absolute inset-x-0 bottom-0 flex flex-col gap-0.5 p-5">
        <span className="block text-h4 font-semibold text-white">{category.label}</span>
        {/* "0 lieux" reads as "nothing here": a category nobody offers yet just shows its name. */}
        {category.countValue > 0 && (
          <span className="block font-mono text-body-sm text-white/80">
            <CountUp target={category.countValue} /> {category.countUnit}
          </span>
        )}
      </span>
    </a>
  )
}

export function Categories({ categories }: { categories: Category[] }) {
  const { t } = useTranslation()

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
            <CategoryCard key={category.label} category={category} />
          ))}
        </Marquee>
      </div>
    </section>
  )
}
