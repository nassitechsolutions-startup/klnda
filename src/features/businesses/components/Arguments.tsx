import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { ScrollHint } from '@/components/ScrollHint'
import { useReveal } from '@/hooks/useReveal'
import { useImmersiveMotion, useScrollProgress } from '@/hooks/useScrollProgress'
import { segment, stepAt } from '@/lib/scrollProgress'
import { type Argument } from '../data'
import { stackCard } from '../lib/argumentStack'

function ArgumentBody({ argument }: { argument: Argument }) {
  return (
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
  )
}

function ArgumentCard({ argument }: { argument: Argument }) {
  const reveal = useReveal<HTMLDivElement>()
  return (
    <div
      ref={reveal.ref}
      className={`${reveal.className} relative overflow-hidden rounded-2xl border border-border-subtle bg-surface-card p-7 shadow-sm transition-all duration-300 ease-out hover:-translate-y-1 hover:border-rose-300 hover:shadow-[0_28px_56px_-16px_rgba(255,61,119,0.4)]`}
    >
      <div className="absolute -top-10 -right-10 size-38 rounded-full bg-rose-500/10 blur-2xl" />
      <ArgumentBody argument={argument} />
    </div>
  )
}

/** The still version: three cards side by side, for reduced motion and data saving. */
function ArgumentGrid({ args }: { args: Argument[] }) {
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

/**
 * The three arguments as chapters of a pinned section: each card flies in from below, turning, and
 * lands on the stack while the ones underneath sink back, smaller and dimmer. Behind them the
 * chapter's icon turns, huge and faint, and its number slides past in outline. Pinned below the
 * site's header (64 px, 72 px from md). `progress` is 0..1 through the section (exposed for tests).
 */
export function ArgumentStory({ args, progress }: { args: Argument[]; progress: number }) {
  const { t } = useTranslation()
  const count = args.length
  const active = stepAt(progress, count)
  const local = segment(progress, active / count, (active + 1) / count)
  const current = args[active]

  return (
    <div className="sticky top-16 flex h-[calc(100dvh-4rem)] items-center overflow-hidden md:top-18 md:h-[calc(100dvh-4.5rem)]">
      {/* A soft brand glow drifting across the section as it scrolls. */}
      <div
        className="pointer-events-none absolute top-1/2 size-[min(140vw,900px)] -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(255,61,119,0.18),transparent_62%)]"
        style={{ left: `${-30 + progress * 70}%` }}
        aria-hidden="true"
      />
      {current && (
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          {/* The chapter's icon, huge, faint and turning. */}
          <span
            className="absolute top-1/2 right-[-12%] text-rose-500 opacity-[.07] lg:right-[2%]"
            style={{ transform: `translateY(-50%) rotate(${progress * 120 - 20}deg) scale(${0.9 + local * 0.25})` }}
          >
            <Icon name={current.icon} size={520} />
          </span>
          {/* The chapter's number in outline, sliding up as the chapter plays. */}
          <span
            className="absolute bottom-[-6%] left-[-2%] font-display text-[min(60vw,420px)] leading-none font-bold text-transparent select-none"
            style={{
              WebkitTextStroke: '2px rgb(255 61 119)',
              opacity: 0.16 * Math.sin(local * Math.PI),
              transform: `translateY(${(0.5 - local) * 120}px)`,
            }}
          >
            {String(active + 1).padStart(2, '0')}
          </span>
        </div>
      )}

      <div className="relative mx-auto grid w-full max-w-(--container-max) items-center gap-7 px-6 lg:grid-cols-[minmax(0,.9fr)_minmax(0,1.1fr)] lg:gap-14">
        <div>
          <p className="font-mono text-overline font-medium text-rose-500 uppercase">{t('businesses.argOverline')}</p>
          <h2 className="mt-3 max-w-[20ch] font-display text-h2 font-semibold tracking-tight text-ink-strong lg:text-h1">
            {t('businesses.argTitle')}
          </h2>
          {/* The chapters, the current one marked: a table of contents that follows the scroll. */}
          <ol className="mt-8 hidden flex-col gap-3 lg:flex">
            {args.map((argument, i) => (
              <li
                key={argument.title}
                aria-current={i === active ? 'step' : undefined}
                className={`flex items-center gap-3 border-l-4 py-1 pl-4 transition-all duration-500 ${
                  i === active ? 'border-rose-500 text-ink-strong' : 'border-transparent text-ink-muted opacity-50'
                }`}
              >
                <span className="font-mono text-caption text-rose-500">{String(i + 1).padStart(2, '0')}</span>
                <span className="font-display text-h3 font-semibold tracking-tight">{argument.title}</span>
              </li>
            ))}
          </ol>
          <div className="mt-5 flex items-center gap-4">
            <div className="h-1 w-40 overflow-hidden rounded-full bg-border-subtle lg:w-64" aria-hidden="true">
              <div className="h-full rounded-full bg-gradient-brand transition-[width] duration-150" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            <ScrollHint visible={progress < 0.05} tone="dark" />
          </div>
        </div>

        {/* Every card sits in the same grid cell, so the stack is as tall as its tallest card. */}
        <div className="grid [perspective:1400px]">
          {args.map((argument, i) => {
            const { arrival, depth } = stackCard(progress, i, count)
            const turn = i % 2 ? 10 : -10
            return (
              <div
                key={argument.title}
                className="relative overflow-hidden rounded-2xl border bg-surface-card p-7 [grid-area:1/1] will-change-transform"
                style={{
                  zIndex: i,
                  borderColor: depth < 0.5 ? 'rgb(255 61 119 / .45)' : undefined,
                  boxShadow: `0 ${30 - depth * 10}px ${70 - depth * 20}px -24px rgba(255,61,119,${0.45 - depth * 0.15})`,
                  opacity: arrival === 0 ? 0 : 1 - depth * 0.28,
                  transform: `translate3d(0, calc(${(1 - arrival) * 115}% - ${depth * 22}px), 0) rotateX(${(1 - arrival) * 24}deg) rotateZ(${(1 - arrival) * turn}deg) scale(${1 - depth * 0.07})`,
                  transformOrigin: 'center top',
                }}
              >
                <div className="absolute -top-10 -right-10 size-38 rounded-full bg-rose-500/10 blur-2xl" />
                <ArgumentBody argument={argument} />
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export function Arguments({ args }: { args: Argument[] }) {
  const immersive = useImmersiveMotion()
  const { ref, progress } = useScrollProgress<HTMLElement>({ pinned: true, enabled: immersive })

  if (!immersive) return <ArgumentGrid args={args} />

  return (
    // Tall enough for each argument to stay on screen while it plays; the stack stays pinned inside.
    <section ref={ref} className="relative" style={{ height: `${args.length * 100 + 60}svh` }}>
      <ArgumentStory args={args} progress={progress} />
    </section>
  )
}
