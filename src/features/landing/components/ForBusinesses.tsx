import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from '../../../components/Icon'
import type { ProPoint } from '../data'

export function ForBusinesses({ points }: { points: ProPoint[] }) {
  const { t } = useTranslation()

  return (
    <section className="mx-auto max-w-[var(--container-max)] px-6 py-24">
      <div className="grid items-center gap-12 rounded-2xl bg-gradient-inverse p-10 md:grid-cols-2 md:p-16">
        <div>
          <p className="text-overline font-semibold uppercase tracking-[.14em] text-rose-300">
            {t('landing.pro.overline')}
          </p>
          <h2 className="mt-2 text-h1 font-display font-semibold text-ink-on-dark">{t('landing.pro.title')}</h2>
          <p className="mt-4 text-body-lg text-grey-300">{t('landing.pro.body')}</p>

          <a
            href="/entreprises"
            className="mt-8 inline-flex items-center gap-2 rounded-pill bg-action-primary px-6 py-3 text-body font-semibold text-ink-on-brand shadow-brand transition-colors hover:bg-action-primary-hover"
          >
            {t('landing.pro.cta')}
            <Icon name="arrow-right" size={18} />
          </a>
        </div>

        <ul className="flex flex-col gap-4">
          {points.map((point) => (
            <li
              key={point.text}
              className="flex items-center gap-4 rounded-lg border border-grey-700 bg-grey-800/60 p-4"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-brand-soft text-ink-brand">
                <Icon name={point.icon as IconName} size={18} />
              </span>
              <span className="text-body font-medium text-ink-on-dark">{point.text}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
