import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from '../../../components/Icon'
import type { Category } from '../data'

export function Categories({ categories }: { categories: Category[] }) {
  const { t } = useTranslation()

  return (
    <section id="categories" className="mx-auto max-w-[var(--container-max)] px-6 py-24">
      <p className="text-overline font-semibold uppercase tracking-[.14em] text-ink-brand">
        {t('landing.categories.overline')}
      </p>
      <h2 className="mt-2 text-h1 font-display font-semibold text-ink-strong">{t('landing.categories.title')}</h2>

      <ul className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {categories.map((category) => (
          <li key={category.label}>
            <a
              href={`/recherche?categorie=${encodeURIComponent(category.label)}`}
              className="group flex h-full flex-col gap-3 rounded-lg border border-border-subtle bg-surface-card p-5 shadow-xs transition-all hover:-translate-y-0.5 hover:border-border-brand hover:shadow-md"
            >
              <span className="grid size-10 place-items-center rounded-md bg-surface-brand-soft text-ink-brand">
                <Icon name={category.icon as IconName} />
              </span>
              <span>
                <span className="block text-body font-semibold text-ink-strong">{category.label}</span>
                <span className="block text-body-sm text-ink-muted">{category.count}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
