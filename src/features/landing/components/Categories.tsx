import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from '../../../components/Icon'
import { useReveal } from '../../../hooks/useReveal'
import { useTheme } from '../../../hooks/useTheme'
import { categoryColors } from '../colors'
import type { Category } from '../data'

function CategoryCard({ category, dark }: { category: Category; dark: boolean }) {
  const reveal = useReveal<HTMLAnchorElement>()
  const colors = categoryColors(category.hue, dark)

  return (
    <a
      ref={reveal.ref}
      href={`/recherche?categorie=${encodeURIComponent(category.label)}`}
      className={`${reveal.className} group relative flex flex-col gap-3.5 overflow-hidden rounded-md border border-border-subtle bg-surface-card p-5 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-(--accent) hover:shadow-(--glow)`}
      style={{ '--accent': colors.accent, '--glow': colors.glow } as React.CSSProperties}
    >
      <span className="pointer-events-none absolute inset-0" style={{ background: colors.wash }} />
      <span
        className="relative grid size-9.5 place-items-center rounded-sm"
        style={{ background: colors.tile, color: colors.accent }}
      >
        <Icon name={category.icon as IconName} />
      </span>
      <span className="relative">
        <span className="block text-body font-semibold text-ink-strong">{category.label}</span>
        <span className="mt-0.5 block font-mono text-caption text-ink-muted">{category.count}</span>
      </span>
    </a>
  )
}

export function Categories({ categories }: { categories: Category[] }) {
  const { t } = useTranslation()
  const { theme } = useTheme()
  const dark = theme === 'dark'

  return (
    <section className="mx-auto max-w-(--container-max) px-6 py-22">
      <p className="font-mono text-overline font-medium uppercase tracking-[.12em] text-rose-500">
        {t('landing.categories.overline')}
      </p>
      <h2 className="mt-3 text-h1 font-display font-semibold tracking-[-.03em] text-ink-strong">
        {t('landing.categories.title')}
      </h2>

      <div className="mt-7 grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
        {categories.map((category) => (
          <CategoryCard key={category.label} category={category} dark={dark} />
        ))}
      </div>
    </section>
  )
}
