import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { useReveal } from '@/hooks/useReveal'
import { type Argument } from '../data'

function ArgumentCard({ argument }: { argument: Argument }) {
  const reveal = useReveal<HTMLDivElement>()
  return (
    <div
      ref={reveal.ref}
      className={`${reveal.className} relative overflow-hidden rounded-2xl border border-border-subtle bg-surface-card p-7 shadow-sm transition-all duration-300 ease-out hover:-translate-y-1 hover:border-rose-300 hover:shadow-[0_28px_56px_-16px_rgba(255,61,119,0.4)]`}
    >
      <div className="absolute -top-10 -right-10 size-38 rounded-full bg-rose-500/10 blur-2xl" />
      <div className="relative">
        <div className="animate-gradient grid size-10.5 place-items-center rounded-md bg-gradient-brand text-ink-on-brand">
          <Icon name={argument.icon} size={20} />
        </div>
        <h3 className="mt-5 font-display text-h3 font-semibold tracking-tight text-ink-strong">{argument.title}</h3>
        <p className="mt-2 text-body text-ink-muted">{argument.body}</p>
        <div className="mt-4.5 flex flex-col gap-2.5">
          {argument.points.map((point) => (
            <div key={point} className="flex items-center gap-2.5 text-body-sm text-ink-strong">
              <span className="grid shrink-0 place-items-center text-rose-500">
                <Icon name="check" size={16} />
              </span>
              {point}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function Arguments({ args }: { args: Argument[] }) {
  const { t } = useTranslation()
  return (
    <section className="mx-auto max-w-(--container-max) px-6 py-14 sm:py-20">
      <p className="font-mono text-overline font-medium text-rose-500 uppercase">{t('businesses.argOverline')}</p>
      <h2 className="mt-3 max-w-[20ch] font-display text-h1 font-semibold tracking-tight text-ink-strong">
        {t('businesses.argTitle')}
      </h2>
      <div className="mt-8.5 grid gap-5 md:grid-cols-3">
        {args.map((argument) => (
          <ArgumentCard key={argument.title} argument={argument} />
        ))}
      </div>
    </section>
  )
}
