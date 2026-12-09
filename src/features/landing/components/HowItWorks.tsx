import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from '../../../components/Icon'
import { useImmersiveMotion, useScrollProgress } from '@/hooks/useScrollProgress'
import { easeInOut, segment, stepAt } from '@/lib/scrollProgress'
import type { Step } from '../data'
import { ScrollHint } from '@/components/ScrollHint'
import { orbitShape, type OrbitShape } from '../lib/orbit'

const stepAccent = ['#FF3D77', '#EA1358', '#F2536B']

function StepCard({ step, index }: { step: Step; index: number }) {
  return (
    <li className="flex flex-col gap-5 rounded-xl border-2 border-border bg-surface-card p-8 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-rose-300 hover:shadow-[0_20px_45px_-12px_rgba(255,61,119,0.4)]">
      <div className="flex items-center justify-between">
        <div className="grid size-12 place-items-center rounded-md text-white" style={{ background: stepAccent[index] }}>
          <Icon name={step.icon as IconName} size={22} />
        </div>
        <span className="font-mono text-body-sm text-ink-muted">{step.n}</span>
      </div>
      <h3 className="text-h3 font-display font-semibold tracking-[-.02em] text-ink-strong">{step.title}</h3>
      <p className="max-w-[32ch] text-body text-ink-muted">{step.body}</p>
    </li>
  )
}

/** The three steps as cards: the version shown when motion is reduced or data is saved. */
function StaticSteps({ steps }: { steps: Step[] }) {
  const { t } = useTranslation()
  return (
    <section id="comment" className="mx-auto max-w-(--container-max) scroll-mt-22 px-6 py-14 sm:py-22">
      <h2 className="max-w-[20ch] text-h1 font-display font-semibold tracking-[-.03em] text-ink-strong">{t('landing.how.title')}</h2>
      <ol className="mt-10 grid gap-5 md:grid-cols-3">
        {steps.map((step, i) => (
          <StepCard key={step.n} step={step} index={i} />
        ))}
      </ol>
    </section>
  )
}

/** Screen 1: a search typed in, results appearing. */
function SearchScreen({ local }: { local: number }) {
  const { t } = useTranslation()
  const what = t('landing.how.phone.what')
  const where = t('landing.how.phone.where')
  // Typing starts the moment the step does, so the screen is never blank; results then ease in.
  const typedWhat = what.slice(0, Math.max(1, Math.round(segment(local, 0, 0.2) * what.length)))
  const typedWhere = where.slice(0, Math.round(segment(local, 0.2, 0.38) * where.length))
  const resultsShown = local > 0.42
  const rows = t('landing.how.phone.results', { returnObjects: true }) as { title: string; place: string; slot: string }[]
  return (
    <div className="flex flex-col gap-2.5 p-3.5">
      <div className="flex items-center gap-2 rounded-lg border border-border-subtle bg-surface-card px-3 py-2.5 text-caption text-ink-strong">
        <Icon name="search" size={13} className="text-ink-muted" />
        <span>{typedWhat}</span>
        {local < 0.2 && <span className="h-3.5 w-px animate-pulse bg-rose-500" />}
      </div>
      <div className="flex items-center gap-2 rounded-lg border border-border-subtle bg-surface-card px-3 py-2.5 text-caption text-ink-strong">
        <Icon name="map-pin" size={13} className="text-ink-muted" />
        <span>{typedWhere}</span>
        {local >= 0.2 && local < 0.38 && <span className="h-3.5 w-px animate-pulse bg-rose-500" />}
      </div>
      <p className={`mt-1 font-mono text-[10px] uppercase tracking-widest text-ink-muted transition-opacity duration-500 ${resultsShown ? 'opacity-100' : 'opacity-0'}`}>
        {t('landing.how.phone.resultsTitle')}
      </p>
      {rows.map((row, i) => (
        <div
          key={row.title + row.place}
          className={`flex items-center justify-between rounded-lg border border-border-subtle bg-surface-card px-3 py-2.5 shadow-sm transition-all duration-500 ${resultsShown ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0'}`}
          style={{ transitionDelay: resultsShown ? `${i * 140}ms` : '0ms' }}
        >
          <span>
            <span className="block text-caption font-semibold text-ink-strong">{row.title}</span>
            <span className="block text-[10px] text-ink-muted">{row.place}</span>
          </span>
          <span className="rounded-pill bg-surface-brand-soft px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-600">{row.slot}</span>
        </div>
      ))}
    </div>
  )
}

/** Screen 2: a real free slot picked, then booked. */
function SlotScreen({ local }: { local: number }) {
  const { t } = useTranslation()
  const slots = ['09:00', '10:30', '12:00', '14:00', '15:30', '17:00']
  const picked = local > 0.25
  const pressed = local > 0.6
  return (
    <div className="flex flex-col gap-3 p-3.5">
      <p className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">{t('landing.how.phone.day')}</p>
      <div className="grid grid-cols-3 gap-1.5">
        {slots.map((slot) => {
          const selected = picked && slot === '14:00'
          return (
            <span
              key={slot}
              className={`rounded-pill border py-1.5 text-center font-mono text-[11px] font-semibold transition-all duration-300 ${
                selected ? 'scale-105 border-rose-500 bg-rose-500 text-white shadow-brand-sm' : 'border-border-subtle text-ink-strong'
              }`}
            >
              {slot}
            </span>
          )
        })}
      </div>
      <span
        className={`mt-2 rounded-lg py-2.5 text-center text-caption font-semibold text-white transition-all duration-200 ${pressed ? 'scale-95 bg-rose-600' : 'bg-gradient-brand'}`}
        style={{ opacity: picked ? 1 : 0.35 }}
      >
        {t('landing.how.phone.book')}
      </span>
    </div>
  )
}

/** Screen 3: the WhatsApp confirmation, then the reminder the day before. */
function ConfirmScreen({ local }: { local: number }) {
  const { t } = useTranslation()
  const notes = [
    { at: 0, label: t('landing.how.phone.confirmedLabel'), text: t('landing.how.phone.confirmed') },
    { at: 0.45, label: t('landing.how.phone.reminderLabel'), text: t('landing.how.phone.reminder') },
  ]
  return (
    <div className="flex flex-col gap-2.5 p-3.5">
      {notes.map((note) => {
        const shown = local >= note.at
        return (
          <div
            key={note.label}
            className={`rounded-xl border border-border-subtle bg-surface-card p-3 shadow-md transition-all duration-500 ease-out ${shown ? 'translate-y-0 scale-100 opacity-100' : '-translate-y-4 scale-95 opacity-0'}`}
            style={{ transitionDelay: shown && note.at === 0 ? '150ms' : '0ms' }}
          >
            <span className="flex items-center gap-1.5 text-[10px] font-semibold text-emerald-700">
              <Icon name="whatsapp" size={12} />
              WhatsApp · {note.label}
            </span>
            <p className="mt-1 text-caption text-ink-strong">{note.text}</p>
          </div>
        )
      })}
    </div>
  )
}

interface OrbitItem {
  label: string
  icon: IconName
  /** Highlighted, like the slot being booked. */
  strong?: boolean
}

/** The viewport's size, for the orbit's shape. */
function useViewportSize(): { width: number; height: number } {
  const read = () => (typeof window === 'undefined' ? { width: 1024, height: 800 } : { width: window.innerWidth, height: window.innerHeight })
  const [size, setSize] = useState(read)
  useEffect(() => {
    const onResize = () => setSize(read())
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return size
}

/**
 * What surrounds the phone for one step: its elements fly in from beyond the screen's edges,
 * circle the phone while the step plays, and fly off as it ends. Strong motion around the phone,
 * tied to the scroll, so the whole section moves and not only the screen inside the phone.
 */
function Orbit({ items, local, shape, accent }: { items: OrbitItem[]; local: number; shape: OrbitShape; accent: string }) {
  const enter = easeInOut(segment(local, 0, 0.28))
  const leave = easeInOut(segment(local, 0.82, 1))
  return (
    <>
      {items.map((item, i) => {
        const base = (360 / items.length) * i - 90
        // Each element turns a quarter of a circle while the step plays.
        const angle = ((base + local * 90) * Math.PI) / 180
        // From far beyond the edge, onto the ellipse, then off again.
        const reach = 2.2 - enter * 1.2 + leave * 1.4
        const x = Math.cos(angle) * shape.rx * reach
        const y = Math.sin(angle) * shape.ry * reach
        const visible = Math.min(enter, 1 - leave)
        // Fully faded out: not in the page at all, rather than an invisible node.
        if (visible <= 0) return null
        return (
          <span
            key={item.label}
            className={`absolute top-1/2 left-1/2 z-10 inline-flex items-center gap-1.5 rounded-pill border px-3 py-1.5 font-semibold whitespace-nowrap shadow-lg will-change-transform ${
              item.strong ? 'border-transparent text-white' : 'border-border-subtle bg-surface-card text-ink-strong'
            }`}
            style={{
              background: item.strong ? accent : undefined,
              fontSize: shape.small ? 10 : 13,
              padding: shape.small ? '4px 9px' : undefined,
              opacity: visible,
              transform: `translate(-50%, -50%) translate3d(${x}px, ${y}px, 0) scale(${0.55 + visible * 0.45}) rotate(${(1 - visible) * (i % 2 ? 18 : -18)}deg)`,
            }}
          >
            <Icon name={item.icon} size={shape.small ? 11 : 14} className={item.strong ? 'text-white' : 'text-rose-500'} />
            {item.label}
          </span>
        )
      })}
    </>
  )
}

/**
 * A phone that stays put while the page scrolls, its screen running through the real steps of a
 * booking: a search, a free slot picked, the WhatsApp confirmation, the reminder. Around it, the
 * whole section moves with the scroll: elements of each step orbit the phone, a glow grows and
 * turns behind it in the step's colour, the step's number slides behind in outline, and the phone
 * pivots in 3D. Drawn from the product's own screens rather than a video, so it stays light and
 * sharp; marked as a preview. Pinned below the site's header (64 px, 72 px from md). `progress`
 * is 0..1 through the section (exposed for tests).
 */
export function PhoneStory({ steps, progress }: { steps: Step[]; progress: number }) {
  const { t } = useTranslation()
  const count = steps.length
  const active = stepAt(progress, count)
  const local = segment(progress, active / count, (active + 1) / count)
  const screens = [SearchScreen, SlotScreen, ConfirmScreen]
  const viewport = useViewportSize()
  const shape = orbitShape(viewport.width, viewport.height)
  const accent = stepAccent[active] ?? stepAccent[0]!
  const orbits: OrbitItem[][] = [
    (t('landing.how.orbit.search', { returnObjects: true }) as string[]).map((label, i) => ({
      label,
      icon: (['search', 'map-pin', 'scissors', 'sparkles', 'hand', 'map-pin'] as IconName[])[i] ?? 'search',
    })),
    ['09:00', '10:30', '12:00', '14:00', '15:30', '17:00'].map((label) => ({ label, icon: 'clock' as IconName, strong: label === '14:00' })),
    (t('landing.how.orbit.confirm', { returnObjects: true }) as string[]).map((label, i) => ({
      label,
      icon: (['whatsapp', 'check', 'bell', 'bell', 'calendar-check'] as IconName[])[i] ?? 'check',
      strong: i === 0,
    })),
  ]
  // A swing at each change of step, rather than one slow turn over the whole section.
  const swing = Math.sin(local * Math.PI * 2) * 16
  const pulse = 1 + Math.sin(local * Math.PI) * 0.04

  return (
    <div className="sticky top-16 flex h-[calc(100dvh-4rem)] items-center overflow-hidden md:top-18 md:h-[calc(100dvh-4.5rem)]">
      <div className="relative mx-auto grid w-full max-w-(--container-max) items-center gap-6 px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-8">
        <div className="order-2 lg:order-1">
          <h2 className="hidden max-w-[20ch] text-h1 font-display font-semibold tracking-[-.03em] text-ink-strong lg:block">{t('landing.how.title')}</h2>
          <ol className="flex flex-col gap-3 lg:mt-8 lg:gap-5">
            {steps.map((step, i) => {
              const isActive = i === active
              return (
                <li
                  key={step.n}
                  aria-current={isActive ? 'step' : undefined}
                  className={`rounded-xl border-l-4 py-1 pl-4 transition-all duration-500 ${isActive ? 'border-rose-500 opacity-100' : 'hidden border-transparent opacity-35 lg:block'}`}
                >
                  <span className="font-mono text-caption text-rose-500">{step.n}</span>
                  <h3 className="text-h3 font-display font-semibold tracking-[-.02em] text-ink-strong">{step.title}</h3>
                  <p className="max-w-[36ch] text-body text-ink-muted">{step.body}</p>
                </li>
              )
            })}
          </ol>
          <div className="mt-4 flex items-center gap-4">
            <div className="h-1 w-40 overflow-hidden rounded-full bg-border-subtle lg:w-64" aria-hidden="true">
              <div className="h-full rounded-full bg-gradient-brand transition-[width] duration-150" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            <ScrollHint visible={progress < 0.05} tone="dark" />
          </div>
        </div>

        <div className="relative order-1 mx-auto lg:order-2" aria-hidden="true">
          {/* The step's glow, centred on the phone: grows, turns and takes the step's colour. */}
          <div
            className="pointer-events-none absolute top-1/2 left-1/2 size-[min(130vw,820px)] rounded-full opacity-60 blur-3xl transition-[background] duration-700"
            style={{
              background: `conic-gradient(from ${progress * 540}deg, ${accent}55, transparent 40%, ${accent}33, transparent 75%, ${accent}55)`,
              transform: `translate(-50%, -50%) scale(${0.7 + local * 0.5})`,
            }}
          />
          {/* The step's number, huge and in outline behind the phone, sliding as the page scrolls. */}
          <span
            className="pointer-events-none absolute top-1/2 left-1/2 font-display text-[min(78vw,460px)] leading-none font-bold text-transparent select-none"
            style={{
              WebkitTextStroke: `2px ${accent}`,
              opacity: 0.22 * Math.sin(local * Math.PI),
              transform: `translate(-50%, -50%) translateY(${(0.5 - local) * 140}px) scale(${0.85 + local * 0.3})`,
            }}
          >
            {steps[active]?.n}
          </span>
          <div
            className="relative h-[min(50dvh,540px)] w-[min(25dvh,264px)] overflow-hidden rounded-[2.4rem] border-[7px] border-ink-strong bg-surface-sunken shadow-[0_40px_90px_-30px_rgba(255,61,119,0.55)] will-change-transform"
            style={{ transform: `perspective(1200px) rotateY(${swing}deg) rotateX(${(0.5 - local) * 8}deg) scale(${pulse})` }}
          >
            <div className="flex items-center justify-between px-4 pt-3 pb-2 font-mono text-[9px] text-ink-muted">
              <span>klnda</span>
              <span className="rounded-pill bg-surface-card px-1.5 py-0.5">{t('landing.demoExample')}</span>
            </div>
            {screens.map((Screen, i) => (
              <div
                key={i}
                className="absolute inset-x-0 top-9 bottom-0 transition-all duration-500 ease-out"
                style={{ opacity: i === active ? 1 : 0, transform: `translateX(${(i - active) * 40}px)` }}
              >
                <Screen local={i === active ? local : i < active ? 1 : 0} />
              </div>
            ))}
          </div>
          {orbits.map((items, i) =>
            Math.abs(i - active) > 1 ? null : (
              <Orbit key={i} items={items} local={i === active ? local : i < active ? 1 : 0} shape={shape} accent={accent} />
            ),
          )}
        </div>
      </div>
    </div>
  )
}

export function HowItWorks({ steps }: { steps: Step[] }) {
  const immersive = useImmersiveMotion()
  const { ref, progress } = useScrollProgress<HTMLElement>({ pinned: true, enabled: immersive })

  if (!immersive) return <StaticSteps steps={steps} />

  return (
    // Tall enough for each step to stay on screen while it plays; the phone stays pinned inside.
    <section id="comment" ref={ref} className="relative scroll-mt-0" style={{ height: `${steps.length * 110 + 60}svh` }}>
      <PhoneStory steps={steps} progress={progress} />
    </section>
  )
}
