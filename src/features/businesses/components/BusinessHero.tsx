import { useTranslation } from 'react-i18next'
import { CountUp } from '@/components/CountUp'
import { FluidHeroBackground } from '@/components/FluidHeroBackground'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { type DashboardAgendaRow, type DashboardKpi } from '@/data/dashboardDemo'
import { useReveal } from '@/hooks/useReveal'
import { type HeroStat } from '../../landing/data'
import { usePublicSettings } from '@/hooks/usePublicSettings'
import { formatTrialDuration } from '@/lib/trial'
import { AnimatedText } from '@/components/AnimatedText'

export function BusinessHero({
  heroStats,
  kpis,
  agenda,
}: {
  heroStats: HeroStat[]
  kpis: DashboardKpi[]
  agenda: DashboardAgendaRow[]
}) {
  const { t } = useTranslation()
  const { settings } = usePublicSettings()
  const textReveal = useReveal<HTMLDivElement>()
  const cardReveal = useReveal<HTMLDivElement>()

  return (
    <section className="relative overflow-hidden border-b border-border-subtle">
      <FluidHeroBackground />
      <div className="relative mx-auto grid max-w-(--container-max) items-center gap-14 px-6 py-18 sm:py-22 lg:grid-cols-[1.05fr_.95fr]">
        <div ref={textReveal.ref} className={textReveal.className}>
          {settings && (
            <div className="inline-flex items-center gap-2 rounded-pill border border-border-subtle bg-surface-card px-3.5 py-1.5 font-mono text-caption text-ink-muted">
              <span className="size-1.5 rounded-full bg-rose-500" />
              {t('businesses.trialBadge', { duration: formatTrialDuration(t, settings.trial.length, settings.trial.unit) })}
            </div>
          )}
          <h1 className="mt-5.5 max-w-[15ch] font-display text-display-lg leading-tight font-semibold tracking-tight text-ink-strong">
            {t('businesses.h1a')}{' '}
            <span className="animate-gradient bg-gradient-brand bg-clip-text text-transparent">
              {t('businesses.h1b')}
            </span>
          </h1>
          <p className="mt-5 max-w-[44ch] text-body-lg text-ink-muted">{t('businesses.sub')}</p>
          <div className="mt-7.5 flex flex-wrap gap-2.5">
            <Button asChild size="lg">
              <a href="/inscription?type=pro">{t('landing.pro.cta')}</a>
            </Button>
            <Button asChild variant="outline" size="lg">
              <a href="#tarifs">
                {t('businesses.seePrices')}
                <Icon name="arrow-right" size={16} />
              </a>
            </Button>
          </div>
          <div className="mt-9 flex flex-wrap gap-x-9 gap-y-5">
            {heroStats.map((stat) => (
              <div key={stat.label}>
                <div className="font-display text-h2 font-semibold tracking-tight text-ink-strong">
                  {stat.target !== undefined ? (
                    <CountUp target={stat.target} prefix={stat.prefix} suffix={stat.suffix} />
                  ) : (
                    <AnimatedText text={stat.value ?? ''} />
                  )}
                </div>
                <div className="mt-0.5 font-mono text-overline text-ink-muted uppercase">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>

        <div
          ref={cardReveal.ref}
          className={`${cardReveal.className} overflow-hidden rounded-xl border border-border-subtle bg-surface-card shadow-xl`}
        >
          <div className="flex items-center justify-between border-b border-border-subtle px-4.5 py-3.5">
            <span className="font-mono text-caption text-ink-muted">klnda · pro · {t('landing.demoExample')}</span>
            <span className="font-mono text-overline text-rose-500">{t('businesses.today')}</span>
          </div>
          <div className="grid grid-cols-3 gap-2.5 p-4.5">
            {kpis.map((kpi) => (
              <div key={kpi.label} className="rounded-md border border-border-subtle bg-surface-sunken p-3.5">
                <div className="font-mono text-[10px] tracking-widest text-ink-muted uppercase">{kpi.label}</div>
                <div className="mt-1.5 font-display text-h3 font-semibold tracking-tight text-ink-strong">
                  <CountUp target={kpi.target} prefix={kpi.prefix} suffix={kpi.suffix} />
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-2 px-4.5 pb-4.5">
            {agenda.map((row) => (
              <div
                key={row.time}
                className="flex items-center gap-3.5 rounded-md border border-border-subtle px-3.5 py-3 transition-colors hover:border-rose-500"
              >
                <span className="w-11 font-mono text-body-sm font-semibold text-ink-strong">{row.time}</span>
                <span className="size-1.5 rounded-full bg-rose-500" />
                <span className="flex-1 text-body-sm text-ink-strong">{row.name}</span>
                <span className="text-caption text-ink-muted">{row.service}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
