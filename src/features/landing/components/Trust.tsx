import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from '../../../components/Icon'
import type { TrustPoint } from '../data'

export function Trust({ points }: { points: TrustPoint[] }) {
  const { t } = useTranslation()

  return (
    <section className="mx-auto max-w-[var(--container-max)] px-6 py-24">
      <h2 className="text-h1 font-display font-semibold text-ink-strong">{t('landing.trust.title')}</h2>

      <ul className="mt-10 grid gap-6 md:grid-cols-3">
        {points.map((point) => (
          <li key={point.title} className="flex flex-col gap-3">
            <span className="grid size-10 place-items-center rounded-pill bg-status-success-bg text-status-success-fg">
              <Icon name={point.icon as IconName} size={18} />
            </span>
            <h3 className="text-h4 font-semibold text-ink-strong">{point.title}</h3>
            <p className="text-body-sm text-ink-muted">{point.body}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}
