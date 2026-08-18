import { useTranslation } from 'react-i18next'
import { CountUp } from '../../../components/CountUp'
import { Icon, type IconName } from '../../../components/Icon'
import { Marquee } from '../../../components/Marquee'
import type { Category } from '../data'

function CategoryCard({ category }: { category: Category }) {
  return (
    <a
      href={`/recherche?categorie=${encodeURIComponent(category.label)}`}
      className="flex w-56 shrink-0 flex-col gap-5 rounded-xl border-2 border-rose-200 bg-surface-brand-soft p-7 shadow-sm transition-all duration-300 hover:-translate-y-1.5 hover:border-rose-500"
    >
      <span className="grid size-14 place-items-center rounded-lg bg-surface-page/70 text-rose-500">
        <Icon name={category.icon as IconName} size={26} />
      </span>
      <span>
        <span className="block text-h4 font-semibold text-ink-strong">{category.label}</span>
        <span className="mt-1 block font-mono text-body-sm text-ink-muted">
          <CountUp target={category.countValue} /> {category.countUnit}
        </span>
      </span>
    </a>
  )
}

export function Categories({ categories }: { categories: Category[] }) {
  const { t } = useTranslation()

  return (
    <section className="py-22">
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
