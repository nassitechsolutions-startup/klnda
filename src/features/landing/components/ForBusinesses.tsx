import { useTranslation } from 'react-i18next'
import { CountUp } from '../../../components/CountUp'
import { Icon, type IconName } from '../../../components/Icon'
import { Button } from '../../../components/ui/button'
import { useReveal } from '../../../hooks/useReveal'
import { useImmersiveMotion, useScrollProgress } from '@/hooks/useScrollProgress'
import { easeInOut, segment } from '@/lib/scrollProgress'
import type { ProPoint } from '../data'
import { FluidHeroBackground } from '@/components/FluidHeroBackground'
import type { DashboardAgendaRow, DashboardKpi } from '@/data/dashboardDemo'

export function ForBusinesses({
  points,
  kpis,
  agenda,
}: {
  points: ProPoint[]
  kpis: DashboardKpi[]
  agenda: DashboardAgendaRow[]
}) {
  const { t } = useTranslation()
  const textReveal = useReveal<HTMLDivElement>()
  // The dashboard assembles as it scrolls into view: it tilts up from lying back, then its figure
  // cards and agenda rows fly in one after another from depth. Still when motion is reduced.
  const immersive = useImmersiveMotion()
  const { ref: cardRef, progress } = useScrollProgress<HTMLDivElement>({ pinned: false, enabled: immersive })
  const tilt = 1 - easeInOut(segment(progress, 0, 0.7))
  const piece = (index: number, total: number) => {
    const local = easeInOut(segment(progress, 0.15 + (index / total) * 0.55, 0.35 + (index / total) * 0.55))
    return { opacity: local, transform: `translate3d(0, ${(1 - local) * 24}px, ${(1 - local) * 140}px)` }
  }

  return (
    <section className="mx-auto max-w-(--container-max) px-6 py-14 sm:py-22">
      <div className="relative overflow-hidden rounded-2xl">
        <FluidHeroBackground forceTheme="dark" />

        <div className="relative mx-auto grid max-w-[1200px] items-center gap-14 px-6 py-14 sm:py-18 lg:grid-cols-[.9fr_1.1fr]">
          <div ref={textReveal.ref} className={textReveal.className}>
            <p className="font-mono text-overline font-medium uppercase tracking-[.12em] text-rose-300">
              {t('landing.pro.overline')}
            </p>
            <h2 className="mt-3.5 max-w-[14ch] text-h1 font-display font-semibold leading-tight tracking-[-.035em] text-ink-on-dark">
              {t('landing.pro.title')}
            </h2>
            <p className="mt-4 max-w-[42ch] text-body-lg text-white/70">{t('landing.pro.body')}</p>

            <div className="mt-6.5 flex flex-col gap-3">
              {points.map((point) => (
                <div key={point.text} className="flex items-center gap-3 text-body text-white/90">
                  <span className="grid place-items-center text-rose-500">
                    <Icon name={point.icon as IconName} size={18} />
                  </span>
                  {point.text}
                </div>
              ))}
            </div>

            <Button asChild size="lg" className="mt-7 w-fit shadow-brand">
              <a href="/entreprises">{t('landing.pro.cta')}</a>
            </Button>
          </div>

          <div className="[perspective:1400px]">
          <div
            ref={cardRef}
            className="overflow-hidden rounded-xl border border-white/10 bg-white/4 shadow-2xl backdrop-blur-sm [transform-style:preserve-3d]"
            style={{ transform: `rotateX(${tilt * 28}deg) rotateZ(${tilt * -4}deg) scale(${0.9 + (1 - tilt) * 0.1})`, opacity: 0.25 + (1 - tilt) * 0.75 }}
          >
            <div className="flex items-center justify-between border-b border-white/8 px-4.5 py-3.5">
              <span className="font-mono text-caption text-white/60">klnda · {t('landing.demoExample')}</span>
              <span className="flex gap-1.5">
                <span className="size-2 rounded-pill bg-white/20" />
                <span className="size-2 rounded-pill bg-white/20" />
                <span className="size-2 rounded-pill bg-rose-500" />
              </span>
            </div>

            <div className="grid grid-cols-3 gap-3 p-5 [perspective:900px]">
              {kpis.map((kpi, i) => (
                <div key={kpi.label} className="rounded-md border border-white/10 bg-white/3 p-3.5" style={piece(i, kpis.length + agenda.length)}>
                  <div className="font-mono text-[10px] uppercase tracking-[.1em] text-white/55">{kpi.label}</div>
                  <div className="mt-1.5 font-display text-h2 font-semibold tracking-[-.03em] text-ink-on-dark">
                    <CountUp target={kpi.target} prefix={kpi.prefix} suffix={kpi.suffix} />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-2 px-5 pb-5 [perspective:900px]">
              {agenda.map((row, i) => (
                <div
                  key={row.time}
                  className="flex items-center gap-3.5 rounded-md border border-white/9 bg-white/3 px-3.5 py-3 transition-colors hover:border-rose-500"
                  style={piece(kpis.length + i, kpis.length + agenda.length)}
                >
                  <span className="w-11 font-mono text-body-sm font-semibold text-ink-on-dark">{row.time}</span>
                  <span className="size-1.5 rounded-pill bg-rose-500" />
                  <span className="flex-1 text-body-sm text-ink-on-dark">{row.name}</span>
                  <span className="text-caption text-white/55">{row.service}</span>
                </div>
              ))}
            </div>
          </div>
          </div>
        </div>
      </div>
    </section>
  )
}
