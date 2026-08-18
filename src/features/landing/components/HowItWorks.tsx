import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from '../../../components/Icon'
import { useReveal } from '../../../hooks/useReveal'
import { useTheme } from '../../../hooks/useTheme'
import { stepColors } from '../colors'
import { stepHues, type Step } from '../data'

function StepCard({ step, hue, dark }: { step: Step; hue: number; dark: boolean }) {
  const reveal = useReveal<HTMLLIElement>()
  const colors = stepColors(hue, dark)

  return (
    <li
      ref={reveal.ref}
      className={`${reveal.className} group relative overflow-hidden rounded-xl border border-border-subtle bg-surface-card p-7 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:shadow-(--glow)`}
      style={{ '--glow': colors.glow } as React.CSSProperties}
    >
      <span className="absolute inset-x-0 top-0 h-[3px]" style={{ background: colors.rule }} />
      <span
        className="pointer-events-none absolute -right-10 -top-10 size-[170px] rounded-full"
        style={{ background: colors.wash }}
      />
      <div className="relative flex items-center justify-between">
        <div
          className="grid size-10.5 place-items-center rounded-md text-white shadow-(--glow)"
          style={{ background: colors.tile, '--glow': colors.glow } as React.CSSProperties}
        >
          <Icon name={step.icon as IconName} size={20} />
        </div>
        <span className="font-mono text-body-sm text-ink-muted">{step.n}</span>
      </div>
      <h3 className="relative mt-5 text-h3 font-display font-semibold tracking-[-.02em] text-ink-strong">
        {step.title}
      </h3>
      <p className="relative mt-2 max-w-[32ch] text-body text-ink-muted">{step.body}</p>
    </li>
  )
}

export function HowItWorks({ steps }: { steps: Step[] }) {
  const { t } = useTranslation()
  const { theme } = useTheme()
  const dark = theme === 'dark'

  return (
    <section id="comment" className="mx-auto max-w-(--container-max) scroll-mt-22 px-6 py-22">
      <h2 className="max-w-[20ch] text-h1 font-display font-semibold tracking-[-.03em] text-ink-strong">
        {t('landing.how.title')}
      </h2>

      <ol className="mt-9 grid gap-5 md:grid-cols-3">
        {steps.map((step, i) => (
          <StepCard key={step.n} step={step} hue={stepHues[i]} dark={dark} />
        ))}
      </ol>
    </section>
  )
}
