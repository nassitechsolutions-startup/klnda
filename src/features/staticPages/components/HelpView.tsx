import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { Card } from '@/components/ui/card'
import { riseDelay } from '@/lib/motion'
import { type HelpStep, type HelpTopic } from '../data'

export function HelpView({ steps, topics }: { steps: HelpStep[]; topics: HelpTopic[] }) {
  const { t } = useTranslation()

  return (
    <div className="mx-auto max-w-(--container-max) px-6 py-14 pb-22">
      <p className="rise-in font-mono text-overline font-medium text-rose-500 uppercase">{t('staticPages.forPros')}</p>
      <h1 className="rise-in mt-3 font-display text-display-lg font-semibold tracking-tight text-ink-strong" style={riseDelay(1, 80)}>
        {t('staticPages.help.title')}
      </h1>
      <p className="rise-in max-w-[60ch] text-body-lg text-ink-muted" style={riseDelay(2, 80)}>{t('staticPages.help.sub')}</p>

      <div className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((step, i) => (
          <Card key={step.n} className="rise-in relative overflow-hidden p-6" style={riseDelay(i + 3)}>
            <span className="absolute -top-10 -right-10 size-35 rounded-full bg-rose-500/10 blur-2xl" />
            <div className="relative flex items-center justify-between">
              <span className="animate-gradient grid size-10 place-items-center rounded-md bg-gradient-brand text-ink-on-brand">
                <Icon name={step.icon} size={19} />
              </span>
              <span className="font-mono text-caption text-ink-muted">{step.n}</span>
            </div>
            <h3 className="relative mt-4.5 font-display text-h4 font-semibold tracking-tight text-ink-strong">{step.title}</h3>
            <p className="relative mt-1.5 text-body-sm text-ink-muted">{step.body}</p>
          </Card>
        ))}
      </div>

      <h2 className="mt-12 mb-4.5 font-display text-h2 font-semibold tracking-tight text-ink-strong">
        {t('staticPages.help.topics')}
      </h2>
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {topics.map((topic, i) => (
          // A native disclosure: keyboard and screen readers get it right without any script.
          <details
            key={topic.title}
            style={riseDelay(i + 4, 50, 10)}
            className="rise-in group rounded-2xl border border-border-subtle bg-surface-card p-4.5 shadow-sm transition-colors open:border-rose-300 hover:border-rose-300"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3.5 [&::-webkit-details-marker]:hidden">
              <span>
                <span className="block font-semibold text-ink-strong">{topic.title}</span>
                <span className="block text-caption text-ink-muted">{topic.area}</span>
              </span>
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-surface-brand-soft text-rose-500 transition-transform group-open:rotate-90">
                <Icon name="chevron-right" size={16} />
              </span>
            </summary>
            {/* Slides in each time the topic opens (details-answer, styles/animations.css). */}
            <p className="details-answer mt-3 text-body-sm text-ink-muted">{topic.answer}</p>
          </details>
        ))}
      </div>

      <div className="mt-9 flex flex-col items-center gap-4 rounded-2xl border border-border-subtle bg-surface-sunken p-6 sm:flex-row">
        <span className="grid size-10.5 shrink-0 place-items-center rounded-md bg-surface-brand-soft text-rose-500">
          <Icon name="life-buoy" size={20} />
        </span>
        <div className="flex-1 text-center sm:text-left">
          <div className="font-semibold text-ink-strong">{t('staticPages.help.ctaTitle')}</div>
          <div className="text-body-sm text-ink-muted">{t('staticPages.help.ctaBody')}</div>
        </div>
        <Link
          to="/contact"
          className="shrink-0 rounded-md border border-border-subtle bg-surface-card px-5 py-2.5 text-body-sm font-semibold text-ink-strong hover:border-rose-500"
        >
          {t('staticPages.contactUs')}
        </Link>
      </div>
    </div>
  )
}
