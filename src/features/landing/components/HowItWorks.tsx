import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from '../../../components/Icon'
import type { Step } from '../data'

const stepAccent = ['#FF3D77', '#EA1358', '#F2536B']

function StepCard({ step, index }: { step: Step; index: number }) {
  return (
    <li className="flex flex-col gap-5 rounded-xl border-2 border-border bg-surface-card p-8 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-rose-300 hover:shadow-[0_20px_45px_-12px_rgba(255,61,119,0.4)]">
      <div className="flex items-center justify-between">
        <div
          className="grid size-12 place-items-center rounded-md text-white"
          style={{ background: stepAccent[index] }}
        >
          <Icon name={step.icon as IconName} size={22} />
        </div>
        <span className="font-mono text-body-sm text-ink-muted">{step.n}</span>
      </div>
      <h3 className="text-h3 font-display font-semibold tracking-[-.02em] text-ink-strong">{step.title}</h3>
      <p className="max-w-[32ch] text-body text-ink-muted">{step.body}</p>
    </li>
  )
}

export function HowItWorks({ steps }: { steps: Step[] }) {
  const { t } = useTranslation()

  return (
    <section id="comment" className="mx-auto max-w-(--container-max) scroll-mt-22 px-6 py-14 sm:py-22">
      <h2 className="max-w-[20ch] text-h1 font-display font-semibold tracking-[-.03em] text-ink-strong">
        {t('landing.how.title')}
      </h2>

      <ol className="mt-10 grid gap-5 md:grid-cols-3">
        {steps.map((step, i) => (
          <StepCard key={step.n} step={step} index={i} />
        ))}
      </ol>
    </section>
  )
}
