import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from '../../../components/Icon'
import type { Step } from '../data'

export function HowItWorks({ steps }: { steps: Step[] }) {
  const { t } = useTranslation()

  return (
    <section id="how-it-works" className="bg-surface-sunken py-24">
      <div className="mx-auto max-w-[var(--container-max)] px-6">
        <h2 className="max-w-[20ch] text-h1 font-display font-semibold text-ink-strong">{t('landing.how.title')}</h2>

        <ol className="mt-10 grid gap-6 md:grid-cols-3">
          {steps.map((step) => (
            <li
              key={step.n}
              className="relative flex flex-col gap-4 rounded-2xl border border-border-subtle bg-surface-card p-8 shadow-sm"
            >
              <span className="font-mono text-body-sm text-ink-subtle">{step.n}</span>
              <span className="grid size-12 place-items-center rounded-pill bg-gradient-brand text-ink-on-brand shadow-brand-sm">
                <Icon name={step.icon as IconName} size={20} />
              </span>
              <h3 className="text-h3 font-display font-semibold text-ink-strong">{step.title}</h3>
              <p className="text-body text-ink">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
