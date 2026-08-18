import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from '../../../components/Icon'
import { useCountUp } from '../../../hooks/useCountUp'
import { useReveal } from '../../../hooks/useReveal'
import { useTilt } from '../../../hooks/useTilt'
import { heroSelectedSlotIndex, heroSlots, type HeroStat } from '../data'

function HeroStatValue({ stat, progress }: { stat: HeroStat; progress: number }) {
  if (stat.value) return <>{stat.value}</>
  const current = Math.round((stat.target ?? 0) * progress)
  return (
    <>
      {current}
      {stat.suffix}
    </>
  )
}

export function Hero({ heroSlides, heroStats }: { heroSlides: { icon: string; image: string; label: string }[]; heroStats: HeroStat[] }) {
  const { t } = useTranslation()
  const words = t('landing.words', { returnObjects: true }) as string[]
  const textReveal = useReveal<HTMLDivElement>()
  const visualReveal = useReveal<HTMLDivElement>()
  const tilt = useTilt()
  const countProgress = useCountUp()

  return (
    <section className="relative overflow-hidden border-b border-border-subtle bg-surface-sunken py-16 sm:py-24">
      <div
        className="pointer-events-none absolute inset-0 opacity-50"
        style={{
          backgroundImage:
            'linear-gradient(var(--color-border-subtle) 1px, transparent 1px), linear-gradient(90deg, var(--color-border-subtle) 1px, transparent 1px)',
          backgroundSize: '72px 72px',
          maskImage: 'radial-gradient(closest-side at 50% 30%, #000, transparent)',
        }}
      />
      <div
        className="pointer-events-none absolute -top-[220px] left-1/2 h-[640px] w-[820px] rounded-full blur-[6px]"
        style={{
          background: 'radial-gradient(closest-side, rgba(255,61,119,.34), rgba(242,83,107,.12) 55%, transparent 75%)',
          animation: 'drift 18s ease-in-out infinite',
        }}
      />

      <div className="relative mx-auto grid max-w-(--container-max) items-center gap-14 px-6 lg:grid-cols-2">
        <div ref={textReveal.ref} className={textReveal.className}>
          <span className="inline-flex items-center gap-2 rounded-pill border border-border-subtle bg-surface-card px-3.5 py-1.5 font-mono text-caption text-ink-muted">
            <span
              className="size-1.5 rounded-pill bg-rose-500"
              style={{ animation: 'pulse-dot 2.4s ease-in-out infinite' }}
            />
            {t('landing.badge')}
          </span>

          <h1 className="mt-5 max-w-[15ch] text-display-lg font-display font-semibold text-ink-strong md:text-display-xl">
            {t('landing.h1a')}{' '}
            <span className="hero-word">
              <span className="hero-word-roll flex flex-col">
                {[...words, words[0]].map((word, i) => (
                  // eslint-disable-next-line react/no-array-index-key -- word list order is fixed content, not a reorderable collection
                  <span key={i} className="whitespace-nowrap bg-gradient-brand bg-clip-text text-transparent">
                    {word}
                  </span>
                ))}
              </span>
            </span>
            <span className="block">{t('landing.h1b')}</span>
          </h1>

          <p className="mt-5 max-w-[46ch] text-body-lg text-ink-muted">{t('landing.sub')}</p>

          <form
            className="mt-8 flex flex-col items-stretch gap-2 rounded-lg border border-border-subtle bg-surface-card p-2.5 shadow-lg sm:flex-row sm:items-center"
            onSubmit={(e) => e.preventDefault()}
          >
            <label className="flex flex-1 items-center gap-2 px-3 py-2">
              <Icon name="search" className="shrink-0 text-ink-subtle" />
              <input
                type="text"
                placeholder={t('landing.whatPlaceholder')}
                className="w-full bg-transparent text-body outline-none placeholder:text-ink-subtle"
              />
            </label>
            <div className="hidden h-7 w-px bg-border-subtle sm:block" />
            <label className="flex flex-1 items-center gap-2 px-3 py-2">
              <Icon name="map-pin" className="shrink-0 text-ink-subtle" />
              <input
                type="text"
                placeholder={t('landing.wherePlaceholder')}
                className="w-full bg-transparent text-body outline-none placeholder:text-ink-subtle"
              />
            </label>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-md bg-gradient-brand px-6 py-3 text-body font-semibold text-ink-on-brand shadow-brand transition-transform active:scale-[.96]"
            >
              {t('landing.search')}
            </button>
          </form>

          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <a
              href="/recherche"
              className="inline-flex items-center gap-2 rounded-md border border-border bg-surface-card px-5 py-2.5 text-body-sm font-semibold text-ink transition-colors hover:border-border-brand"
            >
              {t('landing.ctaClient')}
            </a>
            <a
              href="/entreprises"
              className="inline-flex items-center gap-2 rounded-md px-5 py-2.5 text-body-sm font-semibold text-ink-muted transition-colors hover:border-border-brand hover:text-ink"
            >
              {t('landing.ctaPro')}
              <Icon name="arrow-right" size={16} />
            </a>
          </div>

          <div className="mt-9 flex gap-9">
            {heroStats.map((stat) => (
              <div key={stat.label}>
                <div className="font-display text-h2 font-semibold tracking-[-.03em] text-ink-strong">
                  <HeroStatValue stat={stat} progress={countProgress} />
                </div>
                <div className="mt-0.5 font-mono text-caption uppercase tracking-[.08em] text-ink-muted">
                  {stat.label}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div
          ref={visualReveal.ref}
          className={`${visualReveal.className} tilt-scene relative`}
          onMouseMove={tilt.onMouseMove}
          onMouseLeave={tilt.onMouseLeave}
        >
          <div className="tilt-layer relative" style={{ transform: tilt.transform }}>
            <div className="relative h-[340px] overflow-hidden rounded-xl border border-border-subtle bg-surface-sunken shadow-xl sm:h-[420px] lg:h-[460px]">
              <img src={heroSlides[0]?.image} alt="" className="absolute inset-0 size-full object-cover" />
              {heroSlides.map((slide, i) => (
                <div
                  key={slide.label}
                  className="carousel-slide absolute inset-0 opacity-0"
                  style={i > 0 ? { animationDelay: `${i * 4}s` } : undefined}
                >
                  <img
                    src={slide.image}
                    alt=""
                    className="block size-full object-cover"
                    style={i === 0 ? { animation: 'ken-burns 26s ease-in-out infinite alternate' } : undefined}
                  />
                  <span
                    className="carousel-label absolute bottom-3.5 left-3.5 inline-flex items-center gap-2 rounded-pill border border-border-subtle bg-surface-page/80 px-3.5 py-1.5 font-sans text-body-sm font-semibold text-ink-strong backdrop-blur-md"
                    style={{ animationDelay: `${i * 4}s` }}
                  >
                    <span className="grid place-items-center text-rose-500">
                      <Icon name={slide.icon as IconName} size={16} />
                    </span>
                    {slide.label}
                  </span>
                </div>
              ))}
            </div>

            <div
              className="absolute -left-6 top-11 hidden w-[220px] rounded-lg border border-border-subtle bg-surface-card p-4 shadow-xl sm:block"
              style={{ transform: 'translateZ(70px)' }}
            >
              <div className="font-mono text-[10px] uppercase tracking-[.1em] text-ink-muted">
                {t('landing.slotsLabel')}
              </div>
              <div className="mt-3 grid grid-cols-3 gap-1.5">
                {heroSlots.map((time, i) => (
                  <div
                    key={time}
                    className={`rounded-pill border py-1.5 text-center font-sans text-caption font-semibold ${
                      i === heroSelectedSlotIndex
                        ? 'border-rose-500 bg-rose-500 text-ink-on-brand'
                        : 'border-border-subtle bg-transparent text-ink-strong'
                    }`}
                  >
                    {time}
                  </div>
                ))}
              </div>
            </div>

            <div
              className="absolute -right-6 bottom-9 hidden items-center gap-3 rounded-lg border border-border-subtle bg-surface-card p-3.5 shadow-xl sm:flex"
              style={{ transform: 'translateZ(110px)' }}
            >
              <div className="grid size-9 place-items-center rounded-md bg-surface-brand-soft text-rose-500">
                <Icon name="check" size={18} />
              </div>
              <div>
                <div className="text-body-sm font-semibold text-ink-strong">{t('landing.toastTitle')}</div>
                <div className="font-mono text-caption text-ink-muted">SMS · 14:32</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
