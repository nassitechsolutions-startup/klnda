import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from '../../../components/Icon'
import { useReveal } from '../../../hooks/useReveal'
import type { ProPoint } from '../data'

interface DashboardKpi {
  label: string
  value: string
}

interface DashboardAgendaRow {
  time: string
  name: string
  service: string
}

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
  const cardReveal = useReveal<HTMLDivElement>()

  return (
    <section className="mx-auto max-w-(--container-max) px-6 py-22">
      <div className="relative overflow-hidden rounded-2xl bg-gradient-inverse">
        <div
          className="pointer-events-none absolute -top-40 right-[8%] h-[520px] w-[640px] rounded-full"
          style={{
            background: 'radial-gradient(closest-side, rgba(255,61,119,.36), transparent 72%)',
            animation: 'drift 20s ease-in-out infinite',
          }}
        />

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

            <a
              href="/entreprises"
              className="mt-7 inline-flex w-fit items-center gap-2 rounded-md bg-gradient-brand px-6 py-3.5 text-body font-semibold text-ink-on-brand shadow-brand transition-transform active:scale-[.97]"
            >
              {t('landing.pro.cta')}
            </a>
          </div>

          <div
            ref={cardReveal.ref}
            className={`${cardReveal.className} overflow-hidden rounded-xl border border-white/10 bg-white/4 shadow-2xl`}
          >
            <div className="flex items-center justify-between border-b border-white/8 px-4.5 py-3.5">
              <span className="font-mono text-caption text-white/60">klnda · dashboard</span>
              <span className="flex gap-1.5">
                <span className="size-2 rounded-pill bg-white/20" />
                <span className="size-2 rounded-pill bg-white/20" />
                <span className="size-2 rounded-pill bg-rose-500" />
              </span>
            </div>

            <div className="grid grid-cols-3 gap-3 p-5">
              {kpis.map((kpi) => (
                <div key={kpi.label} className="rounded-md border border-white/10 bg-white/3 p-3.5">
                  <div className="font-mono text-[10px] uppercase tracking-[.1em] text-white/55">{kpi.label}</div>
                  <div className="mt-1.5 font-display text-h2 font-semibold tracking-[-.03em] text-ink-on-dark">
                    {kpi.value}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-2 px-5 pb-5">
              {agenda.map((row) => (
                <div
                  key={row.time}
                  className="flex items-center gap-3.5 rounded-md border border-white/9 bg-white/3 px-3.5 py-3 transition-colors hover:border-rose-500"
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
    </section>
  )
}
